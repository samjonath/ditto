import { config } from "../config.js";
import { q, toVector } from "../db/client.js";
import { contextualText } from "../ingest/chunk.js";
import { embed, rerank } from "../llm/voyage.js";

export interface RetrievedChunk {
  id: string;
  documentId: string;
  versionId: string;
  documentTitle: string;
  pageStart: number;
  pageEnd: number;
  headingPath: string;
  content: string;
  score: number;
}

const CANDIDATES = 30;
const FINAL = 8;
const RRF_K = 60;

/**
 * Hybrid retrieval, always scoped to one user and to each document's CURRENT version (Q2, Q3):
 *   1. vector search (voyage-4 query embedding, exact cosine over the user's chunks)
 *   2. full-text search (Postgres tsvector, OR of query terms) - catches exact names/numbers
 *   3. reciprocal rank fusion of both lists
 *   4. rerank-3 over the fused candidates
 */
export async function retrieve(
  userId: string,
  question: string,
  documentIds: string[] | null,
): Promise<RetrievedChunk[]> {
  const [queryVec] = await embed([question], "query", userId);
  const rows = await q<{
    id: string;
    document_id: string;
    version_id: string;
    title: string;
    page_start: number;
    page_end: number;
    heading_path: string;
    content: string;
  }>(
    `WITH scope AS (
       SELECT current_version_id AS vid FROM documents
       WHERE user_id = $1 AND current_version_id IS NOT NULL
         AND ($4::uuid[] IS NULL OR id = ANY($4::uuid[]))
     ),
     vec AS (
       SELECT c.id, row_number() OVER (ORDER BY c.embedding <=> $2::vector) AS r
       FROM chunks c
       WHERE c.user_id = $1 AND c.version_id IN (SELECT vid FROM scope) AND c.embedding IS NOT NULL
       ORDER BY c.embedding <=> $2::vector
       LIMIT ${CANDIDATES}
     ),
     tsq AS (
       SELECT to_tsquery('english', replace(plainto_tsquery('english', $3)::text, '&', '|')) AS query
     ),
     fts AS (
       SELECT c.id, row_number() OVER (ORDER BY ts_rank_cd(c.tsv, tsq.query) DESC) AS r
       FROM chunks c, tsq
       WHERE c.user_id = $1 AND c.version_id IN (SELECT vid FROM scope) AND c.tsv @@ tsq.query
       ORDER BY ts_rank_cd(c.tsv, tsq.query) DESC
       LIMIT ${CANDIDATES}
     ),
     fused AS (
       SELECT id, sum(1.0 / (${RRF_K} + r)) AS rrf
       FROM (SELECT id, r FROM vec UNION ALL SELECT id, r FROM fts) u
       GROUP BY id ORDER BY rrf DESC LIMIT ${CANDIDATES}
     )
     SELECT c.id, c.document_id, c.version_id, d.title, c.page_start, c.page_end, c.heading_path, c.content
     FROM fused f
     JOIN chunks c ON c.id = f.id AND c.user_id = $1
     JOIN documents d ON d.id = c.document_id AND d.user_id = $1
     ORDER BY f.rrf DESC`,
    [userId, toVector(queryVec!), question, documentIds],
  );
  if (rows.length === 0) return [];

  const ranked = await rerank(
    question,
    rows.map((r) => contextualText(r.title, r.heading_path, r.content)),
    FINAL,
    userId,
  );
  // Sorted by rerank relevance, best first.
  return ranked.map(({ index, score }) => {
    const r = rows[index]!;
    return {
      id: r.id,
      documentId: r.document_id,
      versionId: r.version_id,
      documentTitle: r.title,
      pageStart: r.page_start,
      pageEnd: r.page_end,
      headingPath: r.heading_path,
      content: r.content,
      score,
    };
  });
}

/**
 * Abstain decision (D-011). Returns the passages to answer from, or null when even the
 * best passage is below the threshold, so we say "not found" instead of guessing.
 */
export function selectPassages(ranked: RetrievedChunk[]): RetrievedChunk[] | null {
  const best = ranked[0]?.score ?? 0;
  if (best < config.RERANK_MIN_SCORE) return null;
  // Keep strong passages only; weak ones add noise and invite unsupported answers.
  const floor = Math.max(config.RERANK_MIN_SCORE * 0.6, best * 0.4);
  return ranked.filter((r) => r.score >= floor);
}
