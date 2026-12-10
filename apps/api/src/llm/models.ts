/**
 * Model allowlist (D-005, D-006). Every vendor call must use one of these constants.
 *
 * Voyage free tokens (200M each) cover ONLY the voyage-4 family and rerank-3.
 * Older Voyage models (voyage-3.5, rerank-2.5, ...) and the Voyage Batch API are
 * billed from the first token - never add them here.
 */
export const MODELS = {
  answer: "claude-sonnet-5-5",
  ingest: "claude-haiku-5-5",
  embed: "voyage-4",
  rerank: "rerank-3",
} as const;

export type ModelId = (typeof MODELS)[keyof typeof MODELS];

const ALLOWED = new Set<string>(Object.values(MODELS));

export function assertAllowedModel(model: string): asserts model is ModelId {
  if (!ALLOWED.has(model)) {
    throw new Error(`Model "${model}" is not on the allowlist (see src/llm/models.ts)`);
  }
}

/** USD per 1M tokens, for the usage ledger. Haiku 5.5 is $0.50/$2.50 above 100K-token prompts. */
export const PRICING: Record<string, { input: number; output: number; longInput?: number; longOutput?: number }> = {
  "claude-sonnet-5-5": { input: 2, output: 10 },
  "claude-haiku-5-5": { input: 0.1, output: 0.5, longInput: 0.5, longOutput: 2.5 },
  // Voyage: priced, but we stay inside the free tier. Tracked in tokens, not dollars.
  "voyage-4": { input: 0.06, output: 0 },
  "rerank-3": { input: 0.05, output: 0 },
};

export const EMBEDDING_DIM = 1024;
