# CLAUDE.md: ViralLens take-home, "Chat With Your Documents"

A multi-user RAG app. People sign up, upload their own documents and ask questions with cited answers.
48-hour take-home for ViralLens. This file is one of the deliverables (the "AI setup"), so keep it accurate.

## Start of every session (do this before anything else)
1. Read the current state below (imported from `docs/STATUS.md`).
2. If the task touches product scope, read [docs/BRIEF.md](docs/BRIEF.md).
3. If it touches design, read [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) and [docs/DECISIONS.md](docs/DECISIONS.md).
4. Don't reopen a decision recorded in DECISIONS.md unless the user asks to.

## End of every working block (required, never skip)
- Update `docs/STATUS.md`: what got done, what's in progress, the next steps, and any blockers. Keep it short; it's a handoff note, not a diary.
- A new design choice or trade-off gets an entry in `docs/DECISIONS.md` (the README is built from these).
- If the AI (you) got something wrong and it was caught, record it in `docs/AI_LOG.md`. The submission requires at least one of these.
- If architecture, commands or env vars changed, update `docs/ARCHITECTURE.md` and the Commands section below.

@docs/STATUS.md

## Hard requirements (from the brief; don't violate)
- **Stack:** TypeScript everywhere. The frontend uses **Next.js + Tailwind CSS** and the backend uses **Express**. Everything else is open.
- **Build it from scratch.** No ready-made "chat with your docs" product or template (LangChain-style RAG templates, hosted doc-chat SaaS, etc.). Plain libraries (PDF parser, DB driver, LLM SDK) are fine.
- **No secrets in the repo.** Use `.env` files (gitignored) and commit only `.env.example`.
- **One-command run** (e.g. `docker compose up`) or a deployed URL.
- **Model allowlist (cost):** only `claude-sonnet-5-5` (answers), `claude-haiku-5-5` (ingestion), `voyage-4` (embeddings) and `rerank-3`. No other Voyage model and no Voyage Batch API, because those aren't covered by the free tokens. Every vendor call goes through the usage ledger and quota checks (D-006).
- **Commit history matters.** Make small, meaningful commits. Commit only when the user asks.

## Product principles (each maps to a user quote in BRIEF.md)
1. **Grounded or silent:** if retrieval doesn't support an answer, say so. Never guess. Every claim gets a citation (document, page, snippet).
2. **Strict tenant isolation:** every query, vector search, file read and delete is scoped by `userId` on the server. Never trust a client-sent owner id.
3. **Versioning:** a re-upload of a document replaces the old version in retrieval. Stale chunks must never be retrieved.
4. **Messy PDFs:** handle long PDFs and tables, not just clean text.
5. **Unknown content:** help users find out what's in a document (summaries, suggested questions), and treat document text as untrusted (prompt-injection risk).
6. **Real deletion:** deleting removes the file, the chunks, the embeddings and any derived data (summaries, cached answers).

## Conventions
- Monorepo: `apps/api` (Express, ESM, plain `pg` SQL), `apps/web` (Next 16 App Router + Tailwind 4), `packages/shared` (DTO types). The code map is in ARCHITECTURE.md.
- Next.js 16 has breaking changes from older versions: read `apps/web/node_modules/next/dist/docs/` before using an unfamiliar Next API.
- Every SQL query that touches user data filters by `user_id = $userId` where `userId` comes from `uid(req)`. Never look up user data by id alone.
- Document text is untrusted: never render it as raw HTML (see `apps/web/src/lib/highlight.ts`), and never let it act as instructions in prompts.
- Use strict TypeScript and avoid `any`. Validate inputs at the API boundary.
- Keep the RAG pipeline (parse, chunk, embed, retrieve, answer) in a clear, testable module. It's the core of the evaluation.
- Prefer boring, explainable choices. Every non-obvious choice needs a one-line "why" in DECISIONS.md.

## Commands
```bash
pnpm install                         # once
cp .env.example .env                 # add ANTHROPIC_API_KEY and VOYAGE_API_KEY
docker compose up --build            # everything: db + api (:4000) + web (:3000)
# or, for development:
docker compose up -d db && pnpm dev  # api with tsx watch + next dev
pnpm --filter api test               # unit + integration (needs db on :5433)
SKIP_DB_TESTS=1 pnpm --filter api test   # unit only
pnpm typecheck                       # all packages
```

## Docs map
| File | Purpose |
|---|---|
| `task-docs/…pdf` | Original brief (source of truth) |
| `docs/BRIEF.md` | Brief in text, requirements, and a map from user quotes to features |
| `docs/STATUS.md` | **Live handoff state:** progress, next steps, blockers, deadline |
| `docs/ARCHITECTURE.md` | System design, data model, RAG pipeline, env vars |
| `docs/DECISIONS.md` | Decision log (source for the README "decisions / trade-offs / not built / risks") |
| `docs/AI_LOG.md` | Prompts used and places where the AI was wrong (deliverable) |
