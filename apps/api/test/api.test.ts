/**
 * Integration tests against a real Postgres (pgvector). Vendor APIs are mocked so the
 * tests are free, deterministic and offline. They cover the brief's hard requirements:
 * isolation (Q2), versioning (Q3), deletion (Q6) and abstaining (Q1).
 */
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

// ---- vendor mocks -------------------------------------------------------------------
vi.mock("../src/llm/voyage.js", () => {
  const vec = (text: string) => {
    const v = new Array(1024).fill(0);
    for (const w of text.toLowerCase().match(/[a-z0-9]+/g) ?? []) {
      let h = 0;
      for (const ch of w) h = (h * 31 + ch.charCodeAt(0)) % 1024;
      v[h] += 1;
    }
    v[0] += 0.001; // never a zero vector
    return v;
  };
  return {
    embed: async (texts: string[]) => texts.map(vec),
    // Relevant = shares a 5+ letter word with the query.
    rerank: async (query: string, docs: string[], topK: number) => {
      const words = new Set(query.toLowerCase().match(/[a-z]{5,}/g) ?? []);
      return docs
        .map((d, index) => ({
          index,
          score: (d.toLowerCase().match(/[a-z]{5,}/g) ?? []).some((w) => words.has(w)) ? 0.9 : 0.05,
        }))
        .sort((a, b) => b.score - a.score)
        .slice(0, topK);
    },
  };
});

vi.mock("../src/ingest/summarize.js", async (orig) => ({
  ...(await orig<typeof import("../src/ingest/summarize.js")>()),
  summarize: async () => ({ summary: "A test document.", questions: ["What is the rent?"] }),
}));

vi.mock("../src/chat/answer.js", async (orig) => ({
  ...(await orig<typeof import("../src/chat/answer.js")>()),
  standaloneQuestion: vi.fn(async (_h: unknown, q: string) => q),
  // Answers from the most relevant passage it was given.
  answer: vi.fn(async (opts: { passages: { documentId: string; versionId: string; documentTitle: string; pageStart: number; content: string; score: number }[] }) => {
    const p = [...opts.passages].sort((a, b) => b.score - a.score)[0]!;
    return {
      text: `Answer from: ${p.content}`,
      segments: [{ text: `Answer from: ${p.content}`, cites: [0] }],
      citations: [{ n: 1, documentId: p.documentId, versionId: p.versionId, documentTitle: p.documentTitle, page: p.pageStart, quote: p.content }],
      refused: false,
    };
  }),
}));

// ---- imports after mocks -------------------------------------------------------------
const { migrate } = await import("../src/db/migrate.js");
const { pool, q } = await import("../src/db/client.js");
const { createApp } = await import("../src/app.js");
const { processNextJob } = await import("../src/ingest/worker.js");
const answerModule = await import("../src/chat/answer.js");
const { config } = await import("../src/config.js");

const app = createApp();

async function signup(email: string) {
  const agent = request.agent(app);
  await agent.post("/api/auth/signup").send({ email, password: "correct horse battery" }).expect(201);
  return agent;
}

async function drainJobs() {
  while (await processNextJob()) {}
}

/** Parses an SSE response body into events. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Ev = { type: string; message?: any };
function events(text: string): Ev[] {
  return text
    .split("\n\n")
    .filter((b) => b.startsWith("data: "))
    .map((b) => JSON.parse(b.slice(6)));
}

async function askQ(agent: ReturnType<typeof request.agent>, content: string, documentIds?: string[]) {
  const chat = await agent.post("/api/chats").expect(201);
  const res = await agent.post(`/api/chats/${chat.body.chat.id}/messages`).send({ content, documentIds });
  return { res, chatId: chat.body.chat.id as string, events: res.status === 200 ? events(res.text) : [] };
}

beforeAll(async () => {
  await migrate();
});
afterAll(async () => {
  await pool.end();
});

describe("auth", () => {
  it("signs up, reads /me, rejects wrong passwords generically, logs out", async () => {
    const agent = await signup("auth@example.com");
    const me = await agent.get("/api/auth/me").expect(200);
    expect(me.body.user.email).toBe("auth@example.com");

    const bad = await request(app).post("/api/auth/login").send({ email: "auth@example.com", password: "wrong" });
    const unknown = await request(app).post("/api/auth/login").send({ email: "nobody@example.com", password: "wrong" });
    expect(bad.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(bad.body.error.message).toBe(unknown.body.error.message);

    await agent.post("/api/auth/logout").expect(204);
    await agent.get("/api/auth/me").expect(401);
  });

  it("rejects state-changing requests from foreign origins", async () => {
    const agent = await signup("origin@example.com");
    await agent.post("/api/chats").set("Origin", "https://evil.example").expect(403);
  });

  it("stores only a hash of the session token", async () => {
    const agent = await signup("hash@example.com");
    const cookie = (await agent.get("/api/auth/me")).request.cookies as unknown as string;
    const rows = await q<{ token_hash: string }>("SELECT token_hash FROM sessions");
    for (const r of rows) expect(String(cookie)).not.toContain(r.token_hash);
  });
});

describe("documents, isolation, versioning and deletion", () => {
  let alice: ReturnType<typeof request.agent>;
  let bob: ReturnType<typeof request.agent>;
  let docId: string;
  let v1Id: string;

  beforeAll(async () => {
    alice = await signup("alice@example.com");
    bob = await signup("bob@example.com");
  });

  it("ingests an uploaded document asynchronously", async () => {
    const up = await alice
      .post("/api/documents")
      .attach("file", Buffer.from("# Lease\n\n## Rent\n\nThe monthly rent is 1200 dollars, payable on the first day."), "lease.txt")
      .expect(201);
    docId = up.body.document.id;
    expect(up.body.document.current).toBeNull();
    expect(up.body.document.pending.status).toBe("queued");

    await drainJobs();
    const doc = (await alice.get(`/api/documents/${docId}`).expect(200)).body.document;
    expect(doc.current.status).toBe("ready");
    expect(doc.current.summary).toBe("A test document.");
    v1Id = doc.current.id;
    const chunks = await q("SELECT id FROM chunks WHERE version_id = $1 AND embedding IS NOT NULL", [v1Id]);
    expect(chunks.length).toBeGreaterThan(0);
  });

  it("rejects files that aren't PDF/txt/md, judged by content", async () => {
    const res = await alice.post("/api/documents").attach("file", Buffer.from("MZ\x90\x00binary"), "evil.exe");
    expect(res.status).toBe(400);
    const fake = await alice.post("/api/documents").attach("file", Buffer.from("not a pdf"), "fake.pdf");
    expect(fake.status).toBe(400);
  });

  it("never exposes one user's documents, files, chunks or chats to another (Q2)", async () => {
    await bob.get(`/api/documents/${docId}`).expect(404);
    await bob.get(`/api/documents/${docId}/versions/${v1Id}/file`).expect(404);
    await bob.get(`/api/documents/${docId}/versions/${v1Id}/pages/1`).expect(404);
    await bob.patch(`/api/documents/${docId}`).send({ title: "hijack" }).expect(404);
    await bob.delete(`/api/documents/${docId}`).expect(404);
    await bob
      .post("/api/documents")
      .field("documentId", docId)
      .attach("file", Buffer.from("overwrite attempt"), "x.txt")
      .expect(404);
    expect((await bob.get("/api/documents").expect(200)).body.documents).toEqual([]);

    // Bob can't scope a question to Alice's document...
    const scoped = await askQ(bob, "What is the monthly rent?", [docId]);
    expect(scoped.res.status).toBe(404);
    // ...and an unscoped question searches only Bob's (empty) library.
    const own = await askQ(bob, "What is the monthly rent?");
    const done = own.events.find((e) => e.type === "done") as { message: { payload: { status: string }; content: string } };
    expect(done.message.payload.status).toBe("not_found");
    expect(done.message.content).not.toContain("1200");

    // Alice's chat is invisible to Bob.
    const aliceChat = await alice.post("/api/chats").expect(201);
    await bob.get(`/api/chats/${aliceChat.body.chat.id}`).expect(404);
    await bob.post(`/api/chats/${aliceChat.body.chat.id}/messages`).send({ content: "hi" }).expect(404);
  });

  it("answers with citations from the user's own document", async () => {
    const { events: ev } = await askQ(alice, "What is the monthly rent?");
    const done = ev.find((e) => e.type === "done") as { message: { payload: { status: string; citations: { page: number }[] }; content: string } };
    expect(done.message.payload.status).toBe("answered");
    expect(done.message.content).toContain("1200");
    expect(done.message.payload.citations[0]!.page).toBe(1);
  });

  it("records which documents each question searched", async () => {
    const all = await askQ(alice, "What is the monthly rent?");
    const allUser = all.events.find((e) => e.type === "user_message")!;
    expect(allUser.message.payload.scope).toEqual({ all: true, documentIds: [docId] });

    const one = await askQ(alice, "What is the monthly rent?", [docId]);
    const oneUser = one.events.find((e) => e.type === "user_message")!;
    expect(oneUser.message.payload.scope).toEqual({ all: false, documentIds: [docId] });
  });

  it("abstains when nothing relevant is found (Q1)", async () => {
    const { events: ev } = await askQ(alice, "Who won the football world cup?");
    const done = ev.find((e) => e.type === "done")!;
    expect(done.message.payload.status).toBe("not_found");
  });

  it("a new version replaces the old one completely (Q3)", async () => {
    await alice
      .post("/api/documents")
      .field("documentId", docId)
      .attach("file", Buffer.from("# Lease\n\n## Rent\n\nThe monthly rent is 1200 dollars, payable on the first day."), "lease.txt")
      .expect(409); // identical to current version

    await alice
      .post("/api/documents")
      .field("documentId", docId)
      .attach("file", Buffer.from("# Lease v2\n\n## Rent\n\nThe monthly rent is 1500 dollars from March."), "lease.txt")
      .expect(201);

    // Before processing finishes, answers still come from v1.
    let doc = (await alice.get(`/api/documents/${docId}`)).body.document;
    expect(doc.current.id).toBe(v1Id);
    expect(doc.pending.versionNo).toBe(2);

    await drainJobs();
    doc = (await alice.get(`/api/documents/${docId}`)).body.document;
    expect(doc.current.versionNo).toBe(2);
    expect(doc.pending).toBeNull();

    // The old version and everything derived from it is gone.
    expect(await q("SELECT 1 FROM document_versions WHERE id = $1", [v1Id])).toHaveLength(0);
    expect(await q("SELECT 1 FROM chunks WHERE version_id = $1", [v1Id])).toHaveLength(0);
    expect(await q("SELECT 1 FROM pages WHERE version_id = $1", [v1Id])).toHaveLength(0);
    expect(await q("SELECT 1 FROM version_files WHERE version_id = $1", [v1Id])).toHaveLength(0);

    const { events: ev } = await askQ(alice, "What is the monthly rent?");
    const done = ev.find((e) => e.type === "done")!;
    expect(done.message.content).toContain("1500");
    expect(done.message.content).not.toContain("1200");
  });

  it("deleting a document removes its data but keeps answers, minus every quote from it (Q6, D-010)", async () => {
    const { chatId } = await askQ(alice, "What is the monthly rent?");
    const before = (await alice.get(`/api/chats/${chatId}`).expect(200)).body;
    const answerBefore = before.messages.find((m: { role: string }) => m.role === "assistant");
    expect(answerBefore.payload.citations[0].quote).not.toBe("");

    await alice.delete(`/api/documents/${docId}`).expect(204);

    expect(await q("SELECT 1 FROM documents WHERE id = $1", [docId])).toHaveLength(0);
    expect(await q("SELECT 1 FROM chunks WHERE document_id = $1", [docId])).toHaveLength(0);
    expect(await q("SELECT 1 FROM document_versions WHERE document_id = $1", [docId])).toHaveLength(0);
    expect(await q("SELECT 1 FROM version_files f WHERE NOT EXISTS (SELECT 1 FROM document_versions v WHERE v.id = f.version_id)")).toHaveLength(0);

    // The answer the user paid for stays; its citations say the source is gone and carry no document text.
    const chat = (await alice.get(`/api/chats/${chatId}`).expect(200)).body;
    const assistant = chat.messages.find((m: { role: string }) => m.role === "assistant");
    expect(assistant.payload.status).toBe("answered");
    expect(assistant.content).toBe(answerBefore.content);
    for (const c of assistant.payload.citations) {
      expect(c.deleted).toBe(true);
      expect(c.quote).toBe("");
    }
    expect(await q("SELECT 1 FROM messages WHERE $1 = ANY(document_ids)", [docId])).toHaveLength(0);
    // No verbatim document text survives in stored citations or closest passages.
    const copies = await q(
      `SELECT 1 FROM messages WHERE (coalesce(payload->'citations', '[]') || coalesce(payload->'closest', '[]'))::text LIKE '%1500 dollars%'`,
    );
    expect(copies).toHaveLength(0);
  });

  it("deleting the account removes all of the user's data", async () => {
    const carol = await signup("carol@example.com");
    await carol.post("/api/documents").attach("file", Buffer.from("Carol's notes about rent."), "carol.txt").expect(201);
    await drainJobs();
    const me = (await carol.get("/api/auth/me")).body.user.id;
    await carol.delete("/api/auth/account").expect(204);
    for (const table of ["documents", "document_versions", "chunks", "pages", "version_files", "chats", "messages", "sessions"]) {
      expect(await q(`SELECT 1 FROM ${table} WHERE user_id = $1`, [me])).toHaveLength(0);
    }
  });
});

describe("small documents and follow-ups (D-018)", () => {
  let carol: ReturnType<typeof request.agent>;
  let leaseId: string;
  let handbookId: string;

  beforeAll(async () => {
    carol = await signup("carol@example.com");
    const lease = await carol
      .post("/api/documents")
      .attach("file", Buffer.from("# Lease\n\n## Rent\n\nThe monthly rent is 1200 dollars."), "lease.md")
      .expect(201);
    const handbook = await carol
      .post("/api/documents")
      .attach("file", Buffer.from("# Handbook\n\n## Leave\n\nEmployees receive twenty vacation days."), "handbook.md")
      .expect(201);
    leaseId = lease.body.document.id;
    handbookId = handbook.body.document.id;
    await drainJobs();
  });

  const lastAnswerCall = () => vi.mocked(answerModule.answer).mock.lastCall![0];

  it("reads small documents whole, in reading order, after the relevance gate", async () => {
    const { events: evs } = await askQ(carol, "What is the monthly rent?");
    const done = evs.find((e) => e.type === "done")!;
    expect(done.message.payload.status).toBe("answered");
    expect(done.message.payload.readWhole).toBe(true);
    const call = lastAnswerCall();
    expect(call.complete).toBe(true);
    expect(call.passages.map((p) => p.documentId)).toEqual([leaseId, handbookId]);

    // Unrelated questions still abstain instead of sending everything to the model.
    const { events: none } = await askQ(carol, "Who painted the ceiling?");
    expect(none.find((e) => e.type === "done")!.message.payload.status).toBe("not_found");
  });

  it("uses only the top passages when the documents are larger than the limit", async () => {
    const before = config.WHOLE_DOC_MAX_TOKENS;
    config.WHOLE_DOC_MAX_TOKENS = 0;
    try {
      const { events: evs } = await askQ(carol, "What is the monthly rent?");
      expect(evs.find((e) => e.type === "done")!.message.payload.readWhole).toBeUndefined();
      const call = lastAnswerCall();
      expect(call.complete).toBe(false);
      expect(call.passages.map((p) => p.documentId)).toEqual([leaseId]);
    } finally {
      config.WHOLE_DOC_MAX_TOKENS = before;
    }
  });

  it("tells the rewriter which documents a follow-up searches, and keeps the rewrite", async () => {
    const chat = await carol.post("/api/chats").expect(201);
    const url = `/api/chats/${chat.body.chat.id}/messages`;
    await carol.post(url).send({ content: "What is the monthly rent?", documentIds: [leaseId] }).expect(200);

    const rewrite = vi.mocked(answerModule.standaloneQuestion);
    rewrite.mockImplementationOnce(async () => "How many vacation days do employees receive in the Handbook?");
    const res = await carol.post(url).send({ content: "how many days does this give?", documentIds: [handbookId] });
    const scopeArg = rewrite.mock.lastCall![3];
    expect(scopeArg).toEqual({ titles: ["handbook"], changed: true });
    const done = events(res.text).find((e) => e.type === "done")!;
    expect(done.message.payload.searchedFor).toBe("How many vacation days do employees receive in the Handbook?");

    // Same documents again: not a change; an unchanged question stores no rewrite.
    const again = await carol.post(url).send({ content: "And the carry-over?", documentIds: [handbookId] });
    expect(rewrite.mock.lastCall![3]).toEqual({ titles: ["handbook"], changed: false });
    expect(events(again.text).find((e) => e.type === "done")!.message.payload.searchedFor).toBeUndefined();
  });
});

describe("abuse and cost limits (D-023)", () => {
  it("stops answering once all users together pass the daily spend cap", async () => {
    const erin = await signup("erin@example.com");
    const [row] = await q<{ id: string }>(
      `INSERT INTO usage_events (vendor, model, kind, input_tokens, cost_usd)
       VALUES ('anthropic', 'claude-sonnet-5-5', 'answer', 1, $1) RETURNING id`,
      [config.ANTHROPIC_DAILY_USD_CAP],
    );
    try {
      const { res } = await askQ(erin, "What is the monthly rent?");
      expect(res.status).toBe(503);
      expect(res.body.error.code).toBe("at_capacity");
      // Spend older than 24h no longer counts toward the daily cap.
      await q("UPDATE usage_events SET created_at = now() - interval '25 hours' WHERE id = $1", [row!.id]);
      expect((await askQ(erin, "What is the monthly rent?")).res.status).toBe(200);
    } finally {
      await q("DELETE FROM usage_events WHERE id = $1", [row!.id]);
    }
  });

  it("limits new accounts per IP, counting only accounts actually created", async () => {
    const before = config.SIGNUPS_PER_IP_PER_DAY;
    config.SIGNUPS_PER_IP_PER_DAY = 1; // this IP has already created several accounts in this run
    try {
      const res = await request(app).post("/api/auth/signup").send({ email: "frank@example.com", password: "correct horse battery" });
      expect(res.status).toBe(429);
      expect(res.body.error.code).toBe("rate_limited");
    } finally {
      config.SIGNUPS_PER_IP_PER_DAY = before;
    }
  });

  it("refuses new accounts when sign-ups are switched off, and still lets existing users sign in", async () => {
    config.SIGNUPS_ENABLED = false;
    try {
      const res = await request(app).post("/api/auth/signup").send({ email: "grace@example.com", password: "correct horse battery" });
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe("signups_closed");
      const login = await request(app).post("/api/auth/login").send({ email: "alice@example.com", password: "correct horse battery" });
      expect(login.status).toBe(200);
    } finally {
      config.SIGNUPS_ENABLED = true;
    }
  });

  it("limits uploads per user", async () => {
    const gina = await signup("gina@example.com");
    const before = config.UPLOADS_PER_10_MIN;
    config.UPLOADS_PER_10_MIN = 1;
    try {
      await gina.post("/api/documents").attach("file", Buffer.from("First note."), "one.txt").expect(201);
      const second = await gina.post("/api/documents").attach("file", Buffer.from("Second note."), "two.txt");
      expect(second.status).toBe(429);
      expect(second.body.error.code).toBe("rate_limited");
    } finally {
      config.UPLOADS_PER_10_MIN = before;
    }
  });

  it("answers an oversized upload with 413 and a readable message", async () => {
    const hana = await signup("hana@example.com");
    const big = Buffer.alloc(config.MAX_FILE_MB * 1024 * 1024 + 1, "a");
    const res = await hana.post("/api/documents").attach("file", big, "big.txt");
    expect(res.status).toBe(413);
    expect(res.body.error.code).toBe("file_too_large");
    expect(res.body.error.message).toContain(`${config.MAX_FILE_MB} MB`);
  });
});

describe("per-user spend cooldown (D-024)", () => {
  it("pauses one user at the hourly cap, then the daily cap, and says when they can continue", async () => {
    const ivan = await signup("ivan@example.com");
    const [user] = await q<{ id: string }>("SELECT id FROM users WHERE email = 'ivan@example.com'");
    const spend = (usd: number, ago: string) =>
      q(
        `INSERT INTO usage_events (user_id, vendor, model, kind, input_tokens, cost_usd, created_at)
         VALUES ($1, 'anthropic', 'claude-sonnet-5-5', 'answer', 1, $2, now() - $3::interval)`,
        [user!.id, usd, ago],
      );

    // Hourly: spent the hourly cap 10 minutes ago -> free again in about 50 minutes.
    await spend(config.USER_HOURLY_USD_CAP, "10 minutes");
    let res = (await askQ(ivan, "What is the monthly rent?")).res;
    expect(res.status).toBe(429);
    expect(res.body.error.code).toBe("cooldown");
    expect(res.body.error.message).toMatch(/in about (49|50) minutes/);
    // Uploads are paused too (they spend on transcription and summaries).
    const up = await ivan.post("/api/documents").attach("file", Buffer.from("A note."), "note.txt");
    expect(up.status).toBe(429);

    // An hour later the hourly window is clear and the user can ask again.
    await q("UPDATE usage_events SET created_at = created_at - interval '1 hour' WHERE user_id = $1", [user!.id]);
    expect((await askQ(ivan, "What is the monthly rent?")).res.status).toBe(200);

    // Daily: the rest of the daily cap spent 3h ago is the oldest spend; once it ages out (in 21h)
    // the day's total drops back under the cap.
    await spend(config.USER_DAILY_USD_CAP - config.USER_HOURLY_USD_CAP, "3 hours");
    res = (await askQ(ivan, "What is the monthly rent?")).res;
    expect(res.status).toBe(429);
    expect(res.body.error.message).toMatch(/in about 21 hours/);

    // Other users are unaffected.
    const judy = await signup("judy@example.com");
    expect((await askQ(judy, "What is the monthly rent?")).res.status).toBe(200);
  });
});

describe("deployed behind the web app's proxy (D-025)", () => {
  const SECRET = "s".repeat(40);
  // As on the live deploy: Vercel puts the visitor first in X-Forwarded-For, the proxies after it append
  // their own (rotating) addresses, and something rewrites x-real-ip.
  const proxied = (ip: string, hops = "10.0.0.1") => ({
    "x-origin-secret": SECRET,
    "x-forwarded-for": `${ip}, ${hops}`,
    "x-real-ip": hops.split(",")[0]!,
  });
  const pk = (res: request.Response) => /pk=:([^:]+):/.exec(String(res.headers["ratelimit-policy"]))?.[1];

  it("refuses direct calls, allows the health check, and keys rate limits by the visitor's IP", async () => {
    config.ORIGIN_SECRET = SECRET;
    try {
      // Direct (no secret, or a wrong one): refused before any route or limiter runs.
      expect((await request(app).get("/api/auth/me")).status).toBe(403);
      const wrong = await request(app).get("/api/auth/me").set("x-origin-secret", "x".repeat(40));
      expect(wrong.body.error.code).toBe("direct_access");
      // Render's health check and the keep-alive pinger call directly.
      await request(app).get("/api/health").expect(200);

      // Through the proxy: the limiter key follows the visitor, whatever the proxy hops after Vercel are.
      const a1 = await request(app).get("/api/auth/me").set(proxied("203.0.113.7", "10.0.0.1"));
      const a2 = await request(app).get("/api/auth/me").set(proxied("203.0.113.7", "10.0.0.2, 172.16.0.9"));
      const b = await request(app).get("/api/auth/me").set(proxied("198.51.100.9", "10.0.0.1"));
      expect(a1.status).toBe(401); // reached the route
      expect(pk(a1)).toBe(pk(a2));
      expect(pk(a1)).not.toBe(pk(b));
      // Without the secret, the same headers are not trusted (and the request is refused anyway).
      const noSecret = await request(app).get("/api/auth/me").set("x-forwarded-for", "203.0.113.7");
      expect(noSecret.status).toBe(403);
    } finally {
      config.ORIGIN_SECRET = undefined;
    }
  });

  it("marks API responses as not cacheable", async () => {
    const res = await request(app).get("/api/health");
    expect(res.headers["cache-control"]).toBe("no-store");
  });
});
