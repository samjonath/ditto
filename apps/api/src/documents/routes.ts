import { createHash } from "node:crypto";
import type { AssistantPayload, DocumentDTO, VersionDTO } from "@app/shared";
import { Router } from "express";
import multer from "multer";
import { z } from "zod";
import { uid } from "../auth/sessions.js";
import { config } from "../config.js";
import { q, q1, tx } from "../db/client.js";
import { HttpError, badRequest, notFound } from "../lib/errors.js";
import { assertCapacity, assertUploadQuota, assertUserSpend } from "../llm/usage.js";
import { MODELS } from "../llm/models.js";
import { countPages, detectKind } from "../ingest/pdf.js";

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: config.MAX_FILE_MB * 1024 * 1024, files: 1, fields: 5 },
});

const Uuid = z.string().uuid();

interface VersionRow {
  id: string;
  document_id: string;
  version_no: number;
  filename: string;
  mime: string;
  size_bytes: number;
  page_count: number | null;
  status: VersionDTO["status"];
  progress: number;
  error: string | null;
  summary: string | null;
  suggested_questions: string[];
  created_at: Date;
  ready_at: Date | null;
}

interface DocRow {
  id: string;
  title: string;
  current_version_id: string | null;
  created_at: Date;
  updated_at: Date;
}

const VERSION_COLS = `id, document_id, version_no, filename, mime, size_bytes, page_count, status, progress,
  error, summary, suggested_questions, created_at, ready_at`;

function versionDTO(v: VersionRow): VersionDTO {
  return {
    id: v.id,
    versionNo: v.version_no,
    filename: v.filename,
    mime: v.mime,
    sizeBytes: v.size_bytes,
    pageCount: v.page_count,
    status: v.status,
    progress: v.progress,
    error: v.error,
    createdAt: v.created_at.toISOString(),
    readyAt: v.ready_at?.toISOString() ?? null,
  };
}

function documentDTO(d: DocRow, versions: VersionRow[]): DocumentDTO {
  const current = versions.find((v) => v.id === d.current_version_id) ?? null;
  const pending =
    versions
      .filter((v) => v.id !== d.current_version_id && (!current || v.version_no > current.version_no))
      .sort((a, b) => b.version_no - a.version_no)[0] ?? null;
  return {
    id: d.id,
    title: d.title,
    createdAt: d.created_at.toISOString(),
    updatedAt: d.updated_at.toISOString(),
    current: current
      ? { ...versionDTO(current), summary: current.summary, suggestedQuestions: current.suggested_questions }
      : null,
    pending: pending ? versionDTO(pending) : null,
  };
}

async function listDocuments(userId: string, onlyId?: string): Promise<DocumentDTO[]> {
  const docs = await q<DocRow>(
    `SELECT id, title, current_version_id, created_at, updated_at FROM documents
     WHERE user_id = $1 AND ($2::uuid IS NULL OR id = $2) ORDER BY updated_at DESC`,
    [userId, onlyId ?? null],
  );
  if (docs.length === 0) return [];
  const versions = await q<VersionRow>(
    `SELECT ${VERSION_COLS} FROM document_versions WHERE user_id = $1 AND document_id = ANY($2::uuid[])`,
    [userId, docs.map((d) => d.id)],
  );
  return docs.map((d) =>
    documentDTO(
      d,
      versions.filter((v) => v.document_id === d.id),
    ),
  );
}

export const documentsRouter = Router();

documentsRouter.get("/", async (req, res) => {
  res.json({ documents: await listDocuments(uid(req)) });
});

documentsRouter.get("/:id", async (req, res) => {
  const [doc] = await listDocuments(uid(req), Uuid.parse(req.params.id));
  if (!doc) throw notFound("Document not found.");
  res.json({ document: doc });
});

/**
 * Upload a new document, or a new version of an existing one (field `documentId`).
 * Validation happens before anything is stored; processing is asynchronous.
 */
documentsRouter.post("/", upload.single("file"), async (req, res) => {
  const userId = uid(req);
  const file = req.file;
  if (!file) throw badRequest("Attach a file in the `file` field.");
  const documentId = req.body?.documentId ? Uuid.parse(req.body.documentId) : null;
  const filename = file.originalname.normalize("NFC").replace(/[\u0000-\u001f]/g, "").slice(0, 200) || "document";

  const kind = detectKind(file.buffer, filename);
  const pageCount = await countPages(file.buffer, kind);
  if (pageCount > config.MAX_PAGES) {
    throw badRequest(`This file has ${pageCount} pages; the limit is ${config.MAX_PAGES}.`);
  }
  await assertUploadQuota(userId, pageCount, documentId === null);
  await assertUserSpend(userId);
  await assertCapacity("voyage", MODELS.embed);
  await assertCapacity("anthropic");

  const sha256 = createHash("sha256").update(file.buffer).digest("hex");
  const mime = kind === "pdf" ? "application/pdf" : "text/plain";

  const docId = await tx(async (c) => {
    let id = documentId;
    let versionNo = 1;
    if (id) {
      const doc = await c.query<{ id: string; current_sha: string | null; max_no: number | null }>(
        `SELECT d.id,
                (SELECT sha256 FROM document_versions WHERE id = d.current_version_id) AS current_sha,
                (SELECT max(version_no) FROM document_versions WHERE document_id = d.id) AS max_no
         FROM documents d WHERE d.id = $1 AND d.user_id = $2 FOR UPDATE`,
        [id, userId],
      );
      const row = doc.rows[0];
      if (!row) throw notFound("Document not found.");
      if (row.current_sha === sha256) {
        throw new HttpError(409, "duplicate", "This file is identical to the current version.");
      }
      versionNo = (row.max_no ?? 0) + 1;
    } else {
      const title = filename.replace(/\.[^.]+$/, "") || filename;
      const ins = await c.query<{ id: string }>(
        "INSERT INTO documents (user_id, title) VALUES ($1, $2) RETURNING id",
        [userId, title],
      );
      id = ins.rows[0]!.id;
    }
    const v = await c.query<{ id: string }>(
      `INSERT INTO document_versions (document_id, user_id, version_no, filename, mime, size_bytes, sha256, page_count)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
      [id, userId, versionNo, filename, mime, file.size, sha256, pageCount],
    );
    const versionId = v.rows[0]!.id;
    await c.query("INSERT INTO version_files (version_id, user_id, bytes) VALUES ($1,$2,$3)", [
      versionId,
      userId,
      file.buffer,
    ]);
    await c.query("INSERT INTO jobs (user_id, version_id) VALUES ($1,$2)", [userId, versionId]);
    await c.query("UPDATE documents SET updated_at = now() WHERE id = $1", [id]);
    return id!;
  });

  const [doc] = await listDocuments(userId, docId);
  res.status(201).json({ document: doc });
});

documentsRouter.patch("/:id", async (req, res) => {
  const { title } = z.object({ title: z.string().trim().min(1).max(200) }).parse(req.body);
  const row = await q1<{ id: string }>(
    "UPDATE documents SET title = $3, updated_at = now() WHERE id = $1 AND user_id = $2 RETURNING id",
    [Uuid.parse(req.params.id), uid(req), title],
  );
  if (!row) throw notFound("Document not found.");
  const [doc] = await listDocuments(uid(req), row.id);
  res.json({ document: doc });
});

/** Original file bytes of a version (for the citation viewer). Owner only. */
documentsRouter.get("/:id/versions/:versionId/file", async (req, res) => {
  const row = await q1<{ bytes: Buffer; mime: string; filename: string }>(
    `SELECT f.bytes, v.mime, v.filename FROM version_files f
     JOIN document_versions v ON v.id = f.version_id
     WHERE f.version_id = $1 AND v.document_id = $2 AND f.user_id = $3`,
    [Uuid.parse(req.params.versionId), Uuid.parse(req.params.id), uid(req)],
  );
  if (!row) throw notFound("This version no longer exists.");
  res.setHeader("Content-Type", row.mime === "application/pdf" ? "application/pdf" : "text/plain; charset=utf-8");
  res.setHeader("Content-Disposition", `inline; filename="${encodeURIComponent(row.filename)}"`);
  res.setHeader("Cache-Control", "private, no-store");
  res.send(row.bytes);
});

/** Transcribed markdown of one page (used to show the cited passage in context). */
documentsRouter.get("/:id/versions/:versionId/pages/:page", async (req, res) => {
  const page = z.coerce.number().int().positive().parse(req.params.page);
  const row = await q1<{ markdown: string }>(
    `SELECT p.markdown FROM pages p JOIN document_versions v ON v.id = p.version_id
     WHERE p.version_id = $1 AND v.document_id = $2 AND p.user_id = $3 AND p.page_no = $4`,
    [Uuid.parse(req.params.versionId), Uuid.parse(req.params.id), uid(req), page],
  );
  if (!row) throw notFound("This page is no longer available.");
  res.setHeader("Cache-Control", "private, no-store");
  res.json({ page, markdown: row.markdown });
});

/**
 * Hard delete (Q6, D-010): the document, every version, file, page, chunk and embedding (by cascade),
 * in one transaction. Chat answers that cited it are kept (the user paid for them), but every verbatim
 * copy of the document's text inside them is removed: citation quotes are emptied and marked deleted,
 * and "closest passages" from it are dropped.
 */
documentsRouter.delete("/:id", async (req, res) => {
  const userId = uid(req);
  const id = Uuid.parse(req.params.id);
  const deleted = await tx(async (c) => {
    const doc = await c.query("SELECT id FROM documents WHERE id = $1 AND user_id = $2 FOR UPDATE", [id, userId]);
    if (doc.rowCount === 0) return false;
    const msgs = await c.query<{ id: string; payload: AssistantPayload }>(
      "SELECT id, payload FROM messages WHERE user_id = $1 AND $2 = ANY(document_ids) FOR UPDATE",
      [userId, id],
    );
    for (const m of msgs.rows) {
      await c.query(
        "UPDATE messages SET payload = $3, document_ids = array_remove(document_ids, $2::uuid) WHERE id = $1 AND user_id = $4",
        [m.id, id, detachDocument(m.payload, id), userId],
      );
    }
    await c.query("DELETE FROM documents WHERE id = $1 AND user_id = $2", [id, userId]);
    return true;
  });
  if (!deleted) throw notFound("Document not found.");
  res.status(204).end();
});

/** Removes a deleted document's text from an answer's payload, keeping the answer itself. */
export function detachDocument(payload: AssistantPayload, documentId: string): AssistantPayload {
  return {
    ...payload,
    ...(payload.citations && {
      citations: payload.citations.map((c) => (c.documentId === documentId ? { ...c, quote: "", deleted: true } : c)),
    }),
    ...(payload.closest && { closest: payload.closest.filter((p) => p.documentId !== documentId) }),
  };
}
