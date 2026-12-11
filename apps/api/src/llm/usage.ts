import { config } from "../config.js";
import { q, q1 } from "../db/client.js";
import { HttpError, atCapacity, tooMany } from "../lib/errors.js";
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

/**
 * Per-user spend cooldown (D-024). Counts the user's Anthropic spend over the last hour and day; when
 * either is at its cap, refuses with the time the window frees up (when enough of the oldest spend
 * ages out). Keeps one user from using up the global daily cap that everyone shares.
 */
export async function assertUserSpend(userId: string): Promise<void> {
  const windows = [
    { interval: "1 hour", cap: config.USER_HOURLY_USD_CAP },
    { interval: "1 day", cap: config.USER_DAILY_USD_CAP },
  ];
  let freeAt: Date | null = null;
  for (const w of windows) {
    const row = await q1<{ total: string; free_at: Date | null }>(
      `WITH ev AS (
         SELECT created_at, cost_usd FROM usage_events
         WHERE user_id = $1 AND vendor = 'anthropic' AND created_at > now() - $2::interval
       ),
       run AS (
         SELECT created_at, sum(cost_usd) OVER (ORDER BY created_at ROWS UNBOUNDED PRECEDING) AS upto FROM ev
       )
       SELECT (SELECT coalesce(sum(cost_usd), 0) FROM ev) AS total,
              (SELECT min(created_at) FROM run WHERE (SELECT sum(cost_usd) FROM ev) - upto < $3) + $2::interval AS free_at`,
      [userId, w.interval, w.cap],
    );
    if (Number(row?.total ?? 0) >= w.cap && row?.free_at && (!freeAt || row.free_at > freeAt)) freeAt = row.free_at;
  }
  if (freeAt) {
    throw new HttpError(
      429,
      "cooldown",
      `You've reached your usage limit for now. You can continue ${untilText(freeAt)}.`,
    );
  }
}

function untilText(at: Date): string {
  const min = Math.max(1, Math.ceil((at.getTime() - Date.now()) / 60_000));
  if (min < 60) return `in about ${min} minute${min === 1 ? "" : "s"}`;
  const h = Math.round(min / 60);
  return `in about ${h} hour${h === 1 ? "" : "s"}`;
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
