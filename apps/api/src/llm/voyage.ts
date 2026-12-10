import { config } from "../config.js";
import { atCapacity } from "../lib/errors.js";
import { EMBEDDING_DIM, MODELS, assertAllowedModel } from "./models.js";
import { assertCapacity, recordUsage } from "./usage.js";

const BASE = "https://api.voyageai.com/v1";
const MAX_ATTEMPTS = 3;

class VoyageError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

async function post<T>(path: string, body: Record<string, unknown>): Promise<T> {
  assertAllowedModel(String(body.model));
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(`${BASE}${path}`, {
      method: "POST",
      headers: { authorization: `Bearer ${config.VOYAGE_API_KEY}`, "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(60_000),
    });
    if (res.ok) return (await res.json()) as T;
    const detail = (await res.text()).slice(0, 300);
    // Bounded retries for transient errors only (D-006: no runaway loops).
    const transient = res.status === 429 || res.status >= 500;
    if (transient && attempt < MAX_ATTEMPTS) {
      await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt + Math.random() * 500));
      continue;
    }
    if (res.status === 429) throw atCapacity();
    throw new VoyageError(res.status, `Voyage ${path} failed (${res.status}): ${detail}`);
  }
}

interface EmbedResponse {
  data: { embedding: number[]; index: number }[];
  usage: { total_tokens: number };
}

/** Embeds texts with voyage-4 (1024 dims). Inputs are sent in order and returned in order. */
export async function embed(
  texts: string[],
  inputType: "document" | "query",
  userId: string | null,
): Promise<number[][]> {
  if (texts.length === 0) return [];
  await assertCapacity("voyage", MODELS.embed);
  const res = await post<EmbedResponse>("/embeddings", {
    model: MODELS.embed,
    input: texts,
    input_type: inputType,
    output_dimension: EMBEDDING_DIM,
  });
  await recordUsage({
    userId,
    vendor: "voyage",
    model: MODELS.embed,
    kind: inputType === "query" ? "embed_query" : "embed_document",
    inputTokens: res.usage.total_tokens,
  });
  const out = new Array<number[]>(texts.length);
  for (const d of res.data) out[d.index] = d.embedding;
  return out;
}

interface RerankResponse {
  data: { index: number; relevance_score: number }[];
  usage: { total_tokens: number };
}

/** Reranks documents for a query with rerank-3. Returns indices sorted by relevance. */
export async function rerank(
  query: string,
  documents: string[],
  topK: number,
  userId: string,
): Promise<{ index: number; score: number }[]> {
  if (documents.length === 0) return [];
  await assertCapacity("voyage", MODELS.rerank);
  const res = await post<RerankResponse>("/rerank", {
    model: MODELS.rerank,
    query,
    documents,
    top_k: topK,
  });
  await recordUsage({
    userId,
    vendor: "voyage",
    model: MODELS.rerank,
    kind: "rerank",
    inputTokens: res.usage.total_tokens,
  });
  return res.data.map((d) => ({ index: d.index, score: d.relevance_score }));
}
