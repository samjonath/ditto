import { config } from "../config.js";
import { q, q1 } from "../db/client.js";
import { atCapacity, tooMany } from "../lib/errors.js";
import { PRICING } from "./models.js";

type Vendor = "anthropic" | "voyage";

export interface UsageRecord {
  userId: string | null;
  vendor: Vendor;
  model: string;
  kind: string;
  inputTokens: number;
  outputTokens?: number;
}

function costUsd(model: string, input: number, output: number): number {
  const p = PRICING[model];
  if (!p) return 0;
  const long = input > 100_000 && p.longInput !== undefined;
  const inRate = long ? p.longInput! : p.input;
  const outRate = long ? (p.longOutput ?? p.output) : p.output;
  return (input * inRate + output * outRate) / 1_000_000;
}

export async function recordUsage(r: UsageRecord): Promise<void> {
  const out = r.outputTokens ?? 0;
  await q(
    `INSERT INTO usage_events (user_id, vendor, model, kind, input_tokens, output_tokens, cost_usd)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [r.userId, r.vendor, r.model, r.kind, r.inputTokens, out, costUsd(r.model, r.inputTokens, out)],
  );
}

/**
 * Global kill switch (D-006). Throws "at capacity" once this calendar month's usage
 * passes the configured cap. Voyage is capped in tokens per model (free tier is per model),
 * Anthropic in dollars.
 */
export async function assertCapacity(vendor: Vendor, model?: string): Promise<void> {
  if (vendor === "voyage") {
    const row = await q1<{ tokens: string }>(
      `SELECT COALESCE(SUM(input_tokens), 0) AS tokens FROM usage_events
       WHERE vendor = 'voyage' AND model = $1 AND created_at >= date_trunc('month', now())`,
      [model],
    );
    if (Number(row?.tokens ?? 0) >= config.VOYAGE_MONTHLY_TOKEN_CAP) throw atCapacity();
  } else {
    // Month = this calendar month; day = the last 24h, which on the 1st reaches into last month.
    const row = await q1<{ month: string; day: string }>(
      `SELECT COALESCE(SUM(cost_usd) FILTER (WHERE created_at >= date_trunc('month', now())), 0) AS month,
              COALESCE(SUM(cost_usd) FILTER (WHERE created_at > now() - interval '1 day'), 0) AS day
       FROM usage_events
       WHERE vendor = 'anthropic' AND created_at >= least(date_trunc('month', now()), now() - interval '1 day')`,
    );
    if (Number(row?.month ?? 0) >= config.ANTHROPIC_MONTHLY_USD_CAP) throw atCapacity();
    if (Number(row?.day ?? 0) >= config.ANTHROPIC_DAILY_USD_CAP) throw atCapacity();
  }
}

/** Per-user daily question quota. */
export async function assertQuestionQuota(userId: string): Promise<void> {
  const row = await q1<{ n: string }>(
    `SELECT count(*) AS n FROM messages
     WHERE user_id = $1 AND role = 'user' AND created_at > now() - interval '1 day'`,
    [userId],
  );
  if (Number(row?.n ?? 0) >= config.USER_DAILY_QUESTIONS) {
    throw tooMany(`Daily question limit reached (${config.USER_DAILY_QUESTIONS}). Try again tomorrow.`);
  }
}

/** Per-user upload quotas: document count and pages ingested in the last 24h. */
export async function assertUploadQuota(userId: string, newPages: number, isNewDocument: boolean): Promise<void> {
  if (isNewDocument) {
    const docs = await q1<{ n: string }>("SELECT count(*) AS n FROM documents WHERE user_id = $1", [userId]);
    if (Number(docs?.n ?? 0) >= config.MAX_DOCS_PER_USER) {
      throw tooMany(`You can keep up to ${config.MAX_DOCS_PER_USER} documents. Delete one to upload another.`);
    }
  }
  const pages = await q<{ n: string }>(
    `SELECT COALESCE(SUM(page_count), 0) AS n FROM document_versions
     WHERE user_id = $1 AND created_at > now() - interval '1 day'`,
    [userId],
  );
  if (Number(pages[0]?.n ?? 0) + newPages > config.USER_DAILY_PAGES) {
    throw tooMany(`Daily page limit reached (${config.USER_DAILY_PAGES} pages). Try again tomorrow.`);
  }
}
