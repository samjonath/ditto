import Anthropic from "@anthropic-ai/sdk";
import { config } from "../config.js";
import { atCapacity } from "../lib/errors.js";
import { assertAllowedModel } from "./models.js";
import { assertCapacity, recordUsage } from "./usage.js";

export const anthropic = new Anthropic({
  apiKey: config.ANTHROPIC_API_KEY,
  maxRetries: 2, // SDK retries transient errors; we add no loop of our own (D-006)
  timeout: 5 * 60 * 1000,
});

/** Checks the allowlist and the monthly dollar cap before any Claude call. */
export async function preflight(model: string): Promise<void> {
  assertAllowedModel(model);
  await assertCapacity("anthropic");
}

export async function recordClaudeUsage(
  userId: string | null,
  model: string,
  kind: string,
  usage: { input_tokens: number; output_tokens: number; cache_read_input_tokens?: number | null; cache_creation_input_tokens?: number | null },
): Promise<void> {
  const input =
    usage.input_tokens + (usage.cache_read_input_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0);
  await recordUsage({ userId, vendor: "anthropic", model, kind, inputTokens: input, outputTokens: usage.output_tokens });
}

/** Maps vendor rate-limit errors to a user-safe "at capacity" error (never retried by us). */
export function mapClaudeError(err: unknown): unknown {
  if (err instanceof Anthropic.RateLimitError) return atCapacity();
  return err;
}

export { Anthropic };
