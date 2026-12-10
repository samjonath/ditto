/**
 * DB-backed ingestion worker (D-004: Render Free can restart at any time).
 * Every stage is resumable and idempotent:
 *   parsing    -> pages already in `pages` are skipped
 *   chunking   -> done once, in one transaction
 *   embedding  -> only chunks WHERE embedding IS NULL are embedded (never re-embeds, D-006)
 *   summarizing-> skipped if a summary exists
 *   activate   -> one transaction swaps current_version_id and deletes the old version (D-009)
 */
import { q, q1, toVector, tx } from "../db/client.js";
import { HttpError } from "../lib/errors.js";
import { embed } from "../llm/voyage.js";
import { chunkPages, contextualText } from "./chunk.js";
import { extractPagesBase64, loadPdf, splitTextPages } from "./pdf.js";
import { summarize, summaryInput } from "./summarize.js";
import { TruncatedError, transcribePdfBatch } from "./transcribe.js";

const BATCH_PAGES = 8;
const EMBED_BATCH = 64;
const LOCK_MS = 10 * 60 * 1000;
const MAX_ATTEMPTS = 3;
const POLL_MS = 2000;

interface JobRow {
  id: string;
  user_id: string;
  version_id: string;
  attempts: number;
}

interface VersionRow {
  id: string;
  document_id: string;
  user_id: string;
  version_no: number;
  mime: string;
  page_count: number;
  status: string;
  summary: string | null;
  title: string;
}

class VersionGone extends Error {}

async function claimJob(): Promise<JobRow | undefined> {
  return q1<JobRow>(
    `UPDATE jobs SET status = 'running', attempts = attempts + 1,
            locked_until = now() + ($1 || ' milliseconds')::interval
     WHERE id = (
       SELECT id FROM jobs
       WHERE (status = 'pending' AND next_run_at <= now())
          OR (status = 'running' AND locked_until < now())
       ORDER BY created_at
       FOR UPDATE SKIP LOCKED
       LIMIT 1)
     RETURNING id, user_id, version_id, attempts`,
    [String(LOCK_MS)],
  );
}

async function heartbeat(jobId: string): Promise<void> {
  await q("UPDATE jobs SET locked_until = now() + ($2 || ' milliseconds')::interval WHERE id = $1", [
    jobId,
    String(LOCK_MS),
  ]);
}

async function setStatus(versionId: string, status: string, progress: number): Promise<void> {
  await q("UPDATE document_versions SET status = $2, progress = $3 WHERE id = $1", [versionId, status, progress]);
}

async function loadVersion(versionId: string): Promise<VersionRow> {
  const v = await q1<VersionRow>(
    `SELECT v.id, v.document_id, v.user_id, v.version_no, v.mime, v.page_count, v.status, v.summary, d.title
     FROM document_versions v JOIN documents d ON d.id = v.document_id WHERE v.id = $1`,
    [versionId],
  );
  if (!v) throw new VersionGone();
  return v;
}

// ---------- stages ----------

async function parse(job: JobRow, v: VersionRow): Promise<void> {
  const done = await q<{ page_no: number }>("SELECT page_no FROM pages WHERE version_id = $1", [v.id]);
  const have = new Set(done.map((r) => r.page_no));
  if (have.size >= v.page_count) return;
  await setStatus(v.id, "parsing", Math.round((have.size / v.page_count) * 100));

  const file = await q1<{ bytes: Buffer }>("SELECT bytes FROM version_files WHERE version_id = $1", [v.id]);
  if (!file) throw new VersionGone();

  if (v.mime !== "application/pdf") {
    const pages = splitTextPages(file.bytes.toString("utf8"));
    await tx(async (c) => {
      for (const [i, md] of pages.entries()) {
        await c.query(
          "INSERT INTO pages (version_id, user_id, page_no, markdown) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING",
          [v.id, v.user_id, i + 1, md],
        );
      }
    });
    return;
  }

  const pdf = await loadPdf(file.bytes);
  for (let start = 1; start <= v.page_count; start += BATCH_PAGES) {
    const end = Math.min(v.page_count, start + BATCH_PAGES - 1);
    let missing = false;
    for (let p = start; p <= end; p++) if (!have.has(p)) missing = true;
    if (!missing) continue;
    await transcribeRange(job, v, pdf, start, end);
    for (let p = start; p <= end; p++) have.add(p);
    await setStatus(v.id, "parsing", Math.round((have.size / v.page_count) * 100));
    await heartbeat(job.id);
  }
}

/** Transcribes [start, end]; if the output is truncated, halves the range and retries. */
async function transcribeRange(
  job: JobRow,
  v: VersionRow,
  pdf: Awaited<ReturnType<typeof loadPdf>>,
  start: number,
  end: number,
): Promise<void> {
  const b64 = await extractPagesBase64(pdf, start, end);
  let pages: Map<number, string>;
  try {
    pages = await transcribePdfBatch(b64, start, end, job.user_id);
  } catch (err) {
    if (err instanceof TruncatedError && end > start) {
      const mid = Math.floor((start + end) / 2);
      await transcribeRange(job, v, pdf, start, mid);
      await transcribeRange(job, v, pdf, mid + 1, end);
      return;
    }
    throw err;
  }
  await tx(async (c) => {
    for (const [pageNo, md] of pages) {
      await c.query(
        "INSERT INTO pages (version_id, user_id, page_no, markdown) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING",
        [v.id, v.user_id, pageNo, md],
      );
    }
  });
}

async function chunk(v: VersionRow): Promise<void> {
  const existing = await q1<{ n: string }>("SELECT count(*) AS n FROM chunks WHERE version_id = $1", [v.id]);
  if (Number(existing?.n) > 0) return;
  const pages = await q<{ page_no: number; markdown: string }>(
    "SELECT page_no, markdown FROM pages WHERE version_id = $1 ORDER BY page_no",
    [v.id],
  );
  const chunks = chunkPages(pages.map((p) => ({ pageNo: p.page_no, markdown: p.markdown })));
  if (chunks.length === 0) throw new HttpError(422, "empty", "No readable text was found in this file.");
  await tx(async (c) => {
    for (const ch of chunks) {
      await c.query(
        `INSERT INTO chunks (user_id, document_id, version_id, ord, page_start, page_end, heading_path, content, token_count)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT (version_id, ord) DO NOTHING`,
        [v.user_id, v.document_id, v.id, ch.ord, ch.pageStart, ch.pageEnd, ch.headingPath, ch.content, ch.tokenCount],
      );
    }
  });
}

async function embedChunks(job: JobRow, v: VersionRow): Promise<void> {
  const total = Number(
    (await q1<{ n: string }>("SELECT count(*) AS n FROM chunks WHERE version_id = $1", [v.id]))?.n ?? 0,
  );
  for (;;) {
    const batch = await q<{ id: string; heading_path: string; content: string }>(
      "SELECT id, heading_path, content FROM chunks WHERE version_id = $1 AND embedding IS NULL ORDER BY ord LIMIT $2",
      [v.id, EMBED_BATCH],
    );
    if (batch.length === 0) return;
    const remaining = Number(
      (await q1<{ n: string }>(
        "SELECT count(*) AS n FROM chunks WHERE version_id = $1 AND embedding IS NULL",
        [v.id],
      ))?.n ?? 0,
    );
    await setStatus(v.id, "embedding", Math.round(((total - remaining) / Math.max(1, total)) * 100));
    const vectors = await embed(
      batch.map((c) => contextualText(v.title, c.heading_path, c.content)),
      "document",
      v.user_id,
    );
    await tx(async (c) => {
      for (const [i, ch] of batch.entries()) {
        await c.query("UPDATE chunks SET embedding = $2 WHERE id = $1", [ch.id, toVector(vectors[i]!)]);
      }
    });
    await heartbeat(job.id);
  }
}

async function addSummary(v: VersionRow): Promise<void> {
  if (v.summary) return;
  await setStatus(v.id, "summarizing", 0);
  const pages = await q<{ page_no: number; markdown: string }>(
    "SELECT page_no, markdown FROM pages WHERE version_id = $1 ORDER BY page_no",
    [v.id],
  );
  const { summary, questions } = await summarize(
    v.title,
    summaryInput(pages.map((p) => ({ pageNo: p.page_no, markdown: p.markdown }))),
    v.user_id,
  );
  await q("UPDATE document_versions SET summary = $2, suggested_questions = $3 WHERE id = $1", [
    v.id,
    summary,
    JSON.stringify(questions),
  ]);
}

/** D-009: atomically make this version current and delete the previous one entirely. */
async function activate(v: VersionRow): Promise<void> {
  await tx(async (c) => {
    const doc = await c.query<{ current_version_id: string | null; current_no: number | null }>(
      `SELECT d.current_version_id, cv.version_no AS current_no
       FROM documents d LEFT JOIN document_versions cv ON cv.id = d.current_version_id
       WHERE d.id = $1 FOR UPDATE OF d`,
      [v.document_id],
    );
    const row = doc.rows[0];
    if (!row) throw new VersionGone();
    if (row.current_no !== null && row.current_no > v.version_no) {
      // A newer version already went live; this one is stale.
      await c.query("DELETE FROM document_versions WHERE id = $1", [v.id]);
      return;
    }
    await c.query(
      "UPDATE document_versions SET status = 'ready', progress = 100, ready_at = now(), error = NULL WHERE id = $1",
      [v.id],
    );
    await c.query("UPDATE documents SET current_version_id = $2, updated_at = now() WHERE id = $1", [
      v.document_id,
      v.id,
    ]);
    if (row.current_version_id && row.current_version_id !== v.id) {
      // Cascades to the old file, pages, chunks and embeddings.
      await c.query("DELETE FROM document_versions WHERE id = $1", [row.current_version_id]);
    }
  });
}

// ---------- loop ----------

async function runJob(job: JobRow): Promise<void> {
  try {
    let v = await loadVersion(job.version_id);
    await parse(job, v);
    await chunk(v);
    await embedChunks(job, v);
    v = await loadVersion(job.version_id);
    await addSummary(v);
    await activate(v);
    await q("UPDATE jobs SET status = 'done', locked_until = NULL WHERE id = $1", [job.id]);
  } catch (err) {
    if (err instanceof VersionGone) {
      // Deleted while processing (user deleted the document): nothing left to do.
      await q("DELETE FROM jobs WHERE id = $1", [job.id]);
      return;
    }
    const userFacing = err instanceof HttpError;
    const message = userFacing ? err.message : "Processing failed. Please try uploading again.";
    console.error(`[worker] job ${job.id} attempt ${job.attempts} failed:`, err instanceof Error ? err.message : err);
    const retry = !userFacing && job.attempts < MAX_ATTEMPTS;
    if (retry) {
      await q(
        `UPDATE jobs SET status = 'pending', locked_until = NULL, last_error = $2,
                next_run_at = now() + ($3 || ' seconds')::interval WHERE id = $1`,
        [job.id, err instanceof Error ? err.message.slice(0, 500) : "error", String(30 * job.attempts ** 2)],
      );
    } else {
      await q("UPDATE jobs SET status = 'failed', locked_until = NULL, last_error = $2 WHERE id = $1", [
        job.id,
        err instanceof Error ? err.message.slice(0, 500) : "error",
      ]);
      await q("UPDATE document_versions SET status = 'failed', error = $2 WHERE id = $1", [job.version_id, message]);
    }
  }
}

/** Claims and runs one job. Returns false when the queue is empty. Used by the loop and by tests. */
export async function processNextJob(): Promise<boolean> {
  const job = await claimJob();
  if (!job) return false;
  await runJob(job);
  return true;
}

let stopping = false;

export function startWorker(): () => void {
  const loop = async () => {
    while (!stopping) {
      try {
        if (await processNextJob()) continue;
      } catch (err) {
        console.error("[worker] loop error:", err instanceof Error ? err.message : err);
      }
      await new Promise((r) => setTimeout(r, POLL_MS));
    }
  };
  void loop();
  return () => {
    stopping = true;
  };
}
