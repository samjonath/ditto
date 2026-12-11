# ditto

Chat with your own documents. Sign up, upload PDFs or text files, and ask questions. Every answer cites the exact passage it relies on, and when the documents don't contain the answer, it says so.

**Live:** https://ditto-nu-eight.vercel.app (any email works; the free API host can take up to a minute to wake up)

**Demo video:** https://drive.google.com/file/d/1dn9HqrIwH49gBUTJWIct2WD6KtseYQV4/view?usp=sharing

## How to run it

```bash
cp .env.example .env          # add ANTHROPIC_API_KEY and VOYAGE_API_KEY
docker compose up --build     # Postgres + API (:4000) + web (:3000)
```

Open http://localhost:3000. Tests: `pnpm install`, `docker compose up -d db`, then `pnpm --filter api test`.

Stack: TypeScript, Next.js 16 + Tailwind 4, Express, Postgres with pgvector. Models: Claude Sonnet 5.5 (answers), Claude Haiku 5.5 (reading PDFs, summaries), Voyage `voyage-4` (embeddings) and `rerank-3`.

## How it works

1. **Upload.** The file type is checked by its content. A new upload of an existing document becomes its next version.
2. **Ingestion** runs as a background job that resumes after a restart:
   1. Haiku reads PDF pages in batches, text layer and page images together, and writes Markdown, keeping tables as tables.
   2. The Markdown is split into chunks of ~450 tokens that follow the headings and never cut a table in half.
   3. The chunks are embedded with `voyage-4`.
   4. Haiku writes a summary and suggested questions.
   5. The new version goes live in one transaction, which deletes the old version.
3. **Retrieval.**
   - Vector search and Postgres full-text search, merged with reciprocal rank fusion, then `rerank-3` keeps the best 8.
   - If the best passage scores below 0.35, the app answers "not found" and shows the closest passages, without calling Sonnet.
   - If the documents searched total under 30k tokens, Sonnet reads them in full, so counting and overview questions work.
4. **Answer.** Sonnet gets the passages as `search_result` blocks with citations enabled, so every quote is verbatim document text, mapped back to its document and page. The answer streams over SSE.

Follow-up questions are rewritten into standalone ones before searching, and the rewrite is shown ("Searched for …").

## Decisions and trade-offs

| Decision | Why | Trade-off |
|---|---|---|
| Abstain before calling the model when retrieval is weak | "A wrong answer is worse than no answer." It also saves cost. | Some answerable questions get refused. The threshold favours precision. |
| Citations from the API (`search_result` blocks), not parsed from the text | Quotes are guaranteed to be verbatim. | Ties answering to Anthropic's citation format. |
| Haiku transcribes PDFs instead of a PDF text library | Handles tables, multi-column and scanned pages. About $0.001 a page. | It could misread a number. The source panel shows the page as transcribed, next to a link to the original. |
| Small documents are read in full | "How many…" and "what's in this?" can't be answered from 8 passages. | Costs more per question for those documents. |
| One Postgres holds everything: users, files, chunks, vectors | Deleting is one transaction, with no orphaned files elsewhere, and only one thing to run. | Files in the database don't scale; object storage would replace it later. |
| Exact vector search over the user's own chunks, no ANN index | An ANN index filters by user after the search and can return nothing for small users. | Slower beyond tens of thousands of chunks per user. |
| A new version deletes the old one | An old version can never leak into an answer. | No version history. |
| Deleting a document keeps past answers but blanks their quotes from it | The document's text is gone, but chat history still makes sense. | An answer's own wording can still paraphrase the deleted document. |
| Every query is scoped by `user_id` on the server | Documents are private. A test checks that one user can't reach another's documents, files, chunks or chats. | None worth noting. |
| Own email + password auth with server-side sessions | No third party holds user data, and sessions can be revoked. | No email verification or password reset. |
| Cost guardrails | The live URL has open sign-up on our API keys. The guardrails: a model allowlist, a usage ledger, monthly and daily spend caps, per-user hourly and daily spend limits, rate limits, and per-user quotas. | A heavy day can pause the service until the limits reset. |
| Document text is treated as untrusted | Prompts tell the model to ignore instructions inside documents. Links and images in rendered markdown show as plain text, and a strict CSP blocks requests to other sites, so injected content can't send data out. | None worth noting. |
| Deployed: Vercel (web) → Render (API, Postgres), with a shared secret on the proxy | The session cookie stays first-party, rate limits see the real visitor IP, and the API refuses direct calls. | Free tiers: the API sleeps when idle, and the free database expires after 30 days. |

## What I chose not to build

- **Email verification and password reset:** they need an email provider, and accounts work without them for review.
- **DOCX, XLSX and HTML uploads:** only PDF, TXT and MD are supported. Other formats can be saved as PDF first.
- **Version history and diffs:** old versions are deleted on purpose, so they can't leak.
- **Sharing documents between users:** everything is single-owner.
- **Showing the original PDF inside the app:** the source panel shows the transcribed page with the quote highlighted, and links to the original file.
- **Prompt and answer caching:** it would cut the cost of follow-up questions, but it wasn't needed to ship.

## AI setup

Built with Claude Code. [CLAUDE.md](CLAUDE.md) holds the project rules: the stack, the model allowlist, the product principles mapped to the brief's user quotes, user-scoped SQL, document text as untrusted, and the session routine. Each session starts from a status handoff note and ends by updating it, logging new decisions (the source of the tables above) and recording any place the AI was wrong. Those notes (`docs/`) stay private; what matters from them is in this README.

### One place the AI was wrong

A question about a test paper came back "not found". Claude explained it from the design without measuring: it said the question was half unanswerable, which pulled the relevance score under 0.35, and it proposed lowering the threshold. When asked to prove it, it measured. The same question with no chat history scored 0.527 and passed.

The real cause was the follow-up rewriter. The question came after one about a résumé, and Haiku rewrote "what subjects does *this* cover" as a question about the résumé, in 4 replays out of 4.

The fix:
- The rewriter is now told which documents are being searched and whether the selection changed.
- The rewritten query is shown with the answer.
- The threshold idea was dropped.

The lesson I applied from then on: measure the failing case before explaining it.
