import type { AssistantPayload, ChatDTO, ChatStreamEvent, MessageDTO, Passage, QuestionScope, UserPayload } from "@app/shared";
import { Router, type Response } from "express";
import { z } from "zod";
import { uid } from "../auth/sessions.js";
import { q, q1 } from "../db/client.js";
import { HttpError, notFound } from "../lib/errors.js";
import { assertCapacity, assertQuestionQuota, assertUserSpend } from "../llm/usage.js";
import { MODELS } from "../llm/models.js";
import { answer, standaloneQuestion, type HistoryTurn } from "./answer.js";
import { retrieve, selectPassages, type RetrievedChunk } from "./retrieve.js";

const Uuid = z.string().uuid();

interface ChatRow {
  id: string;
  title: string;
  created_at: Date;
  updated_at: Date;
}
interface MessageRow {
  id: string;
  role: "user" | "assistant";
  content: string;
  payload: AssistantPayload | UserPayload;
  created_at: Date;
}

const chatDTO = (c: ChatRow): ChatDTO => ({
  id: c.id,
  title: c.title,
  createdAt: c.created_at.toISOString(),
  updatedAt: c.updated_at.toISOString(),
});
const messageDTO = (m: MessageRow): MessageDTO => ({
  id: m.id,
  role: m.role,
  content: m.content,
  payload: m.payload,
  createdAt: m.created_at.toISOString(),
});

async function ownChat(userId: string, chatId: string): Promise<ChatRow> {
  const chat = await q1<ChatRow>(
    "SELECT id, title, created_at, updated_at FROM chats WHERE id = $1 AND user_id = $2",
    [chatId, userId],
  );
  if (!chat) throw notFound("Chat not found.");
  return chat;
}

export const chatsRouter = Router();

chatsRouter.get("/", async (req, res) => {
  const rows = await q<ChatRow>(
    "SELECT id, title, created_at, updated_at FROM chats WHERE user_id = $1 ORDER BY updated_at DESC LIMIT 100",
    [uid(req)],
  );
  res.json({ chats: rows.map(chatDTO) });
});

chatsRouter.post("/", async (req, res) => {
  const row = await q1<ChatRow>(
    "INSERT INTO chats (user_id) VALUES ($1) RETURNING id, title, created_at, updated_at",
    [uid(req)],
  );
  res.status(201).json({ chat: chatDTO(row!) });
});

chatsRouter.get("/:id", async (req, res) => {
  const userId = uid(req);
  const chat = await ownChat(userId, Uuid.parse(req.params.id));
  const messages = await q<MessageRow>(
    `SELECT id, role, content, payload, created_at FROM messages
     WHERE chat_id = $1 AND user_id = $2 ORDER BY created_at, role DESC`,
    [chat.id, userId],
  );
  res.json({ chat: chatDTO(chat), messages: messages.map(messageDTO) });
});

chatsRouter.delete("/:id", async (req, res) => {
  const row = await q1("DELETE FROM chats WHERE id = $1 AND user_id = $2 RETURNING id", [
    Uuid.parse(req.params.id),
    uid(req),
  ]);
  if (!row) throw notFound("Chat not found.");
  res.status(204).end();
});

const AskBody = z.object({
  content: z.string().trim().min(1).max(2000),
  /** Restrict the search to these documents; omit to search all of the user's documents. */
  documentIds: z.array(Uuid).max(50).optional(),
});

function sse(res: Response) {
  res.status(200);
  res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("X-Accel-Buffering", "no");
  res.flushHeaders();
  return (e: ChatStreamEvent) => {
    res.write(`data: ${JSON.stringify(e)}\n\n`);
  };
}

const toPassage = (c: RetrievedChunk): Passage => ({
  documentId: c.documentId,
  versionId: c.versionId,
  documentTitle: c.documentTitle,
  pageStart: c.pageStart,
  pageEnd: c.pageEnd,
  text: c.content.length > 700 ? `${c.content.slice(0, 700)}…` : c.content,
  score: Math.round(c.score * 1000) / 1000,
});

/** Ask a question. Streams progress, answer text and the final cited message over SSE. */
chatsRouter.post("/:id/messages", async (req, res) => {
  const userId = uid(req);
  const chat = await ownChat(userId, Uuid.parse(req.params.id));
  const { content, documentIds } = AskBody.parse(req.body);

  // All checks happen before the stream opens, so failures are normal JSON errors.
  await assertQuestionQuota(userId);
  await assertUserSpend(userId);
  await assertCapacity("anthropic");
  await assertCapacity("voyage", MODELS.embed);
  await assertCapacity("voyage", MODELS.rerank);
  if (documentIds?.length) {
    const owned = await q1<{ n: string }>(
      "SELECT count(*) AS n FROM documents WHERE user_id = $1 AND id = ANY($2::uuid[])",
      [userId, documentIds],
    );
    if (Number(owned?.n) !== new Set(documentIds).size) throw notFound("Document not found.");
  }

  const history = (
    await q<{ role: "user" | "assistant"; content: string; redacted: boolean }>(
      `SELECT role, content, redacted FROM messages WHERE chat_id = $1 AND user_id = $2
       ORDER BY created_at DESC, role ASC LIMIT 8`,
      [chat.id, userId],
    )
  )
    .reverse()
    .filter((m) => !m.redacted)
    .map<HistoryTurn>((m) => ({ role: m.role, content: m.content }));

  // Record which documents this question searches, so the UI can show it next to the question.
  const narrowed = documentIds?.length ? documentIds : null;
  const searchable = await q<{ id: string; title: string }>(
    `SELECT id, title FROM documents WHERE user_id = $1 AND current_version_id IS NOT NULL
     AND ($2::uuid[] IS NULL OR id = ANY($2::uuid[])) ORDER BY created_at`,
    [userId, narrowed],
  );
  const scope: QuestionScope = { all: !narrowed, documentIds: searchable.map((r) => r.id) };
  // Did the user switch documents since the previous question? Then "this" means the new ones.
  const previous = await q1<{ scope: QuestionScope | null }>(
    `SELECT payload->'scope' AS scope FROM messages WHERE chat_id = $1 AND user_id = $2 AND role = 'user'
     ORDER BY created_at DESC LIMIT 1`,
    [chat.id, userId],
  );
  const scopeChanged = !!previous?.scope && !sameScope(previous.scope, scope);

  const userMsg = await q1<MessageRow>(
    `INSERT INTO messages (chat_id, user_id, role, content, payload) VALUES ($1,$2,'user',$3,$4)
     RETURNING id, role, content, payload, created_at`,
    [chat.id, userId, content, JSON.stringify({ scope } satisfies UserPayload)],
  );
  if (chat.title === "New chat") {
    await q("UPDATE chats SET title = $2 WHERE id = $1", [chat.id, content.slice(0, 80)]);
  }

  const abort = new AbortController();
  res.on("close", () => {
    if (!res.writableFinished) abort.abort();
  });
  const send = sse(res);
  send({ type: "user_message", message: messageDTO(userMsg!) });

  const save = async (text: string, payload: AssistantPayload, docIds: string[]) => {
    const row = await q1<MessageRow>(
      `INSERT INTO messages (chat_id, user_id, role, content, payload, document_ids)
       VALUES ($1,$2,'assistant',$3,$4,$5::uuid[]) RETURNING id, role, content, payload, created_at`,
      [chat.id, userId, text, JSON.stringify(payload), [...new Set(docIds)]],
    );
    await q("UPDATE chats SET updated_at = now() WHERE id = $1", [chat.id]);
    return messageDTO(row!);
  };

  try {
    if (searchable.length === 0) {
      const msg = await save(
        "You don't have any processed documents to search yet. Upload a document and wait until it shows as ready.",
        { status: "not_found", closest: [] },
        [],
      );
      send({ type: "done", message: msg });
      return res.end();
    }

    if (history.length) send({ type: "stage", stage: "rewriting" });
    const standalone = await standaloneQuestion(history, content, userId, {
      titles: searchable.map((r) => r.title),
      changed: scopeChanged,
    });
    // Shown with the answer, so a wrong reading of a follow-up is visible instead of silent.
    const searchedFor = standalone !== content ? { searchedFor: standalone } : {};
    send({ type: "stage", stage: "searching" });
    const retrieval = await retrieve(userId, standalone, narrowed);
    const { ranked } = retrieval;
    const passages = selectPassages(retrieval);
    // Scores only, never text: used to tune RERANK_MIN_SCORE on real questions.
    console.info(
      `[ask] top=${ranked.slice(0, 5).map((r) => r.score.toFixed(3)).join(",")} kept=${passages?.length ?? 0}` +
        ` whole=${!!retrieval.whole} rewritten=${standalone !== content} scopeChanged=${scopeChanged}`,
    );

    if (!passages) {
      // D-011: abstain instead of guessing. Show what we did find.
      const closest = ranked.slice(0, 3);
      const msg = await save(
        "I couldn't find this in your documents.",
        { status: "not_found", closest: closest.map(toPassage), ...searchedFor },
        closest.map((c) => c.documentId),
      );
      send({ type: "done", message: msg });
      return res.end();
    }

    send({ type: "stage", stage: "answering" });
    const result = await answer({
      userId,
      history,
      question: content,
      standalone,
      passages,
      complete: !!retrieval.whole,
      onDelta: (text) => send({ type: "delta", text }),
      signal: abort.signal,
    });
    const msg = await save(
      result.text,
      {
        status: result.refused ? "error" : "answered",
        segments: result.segments,
        citations: result.citations,
        ...searchedFor,
        ...(retrieval.whole && { readWhole: true }),
      },
      passages.map((p) => p.documentId), // every document the answer could derive from (D-010)
    );
    send({ type: "done", message: msg });
    res.end();
  } catch (err) {
    if (abort.signal.aborted) return;
    const known = err instanceof HttpError;
    if (!known) console.error("[chat] answer failed:", err instanceof Error ? err.message : err);
    send({
      type: "error",
      code: known ? err.code : "internal",
      message: known ? err.message : "Something went wrong while answering. Please try again.",
    });
    res.end();
  }
});

function sameScope(a: QuestionScope, b: QuestionScope): boolean {
  if (a.all !== b.all) return false;
  if (a.all) return true; // "all documents" both times, even if a document was added in between
  const ids = new Set(a.documentIds);
  return ids.size === new Set(b.documentIds).size && b.documentIds.every((id) => ids.has(id));
}
