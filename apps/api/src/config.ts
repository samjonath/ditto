import { z } from "zod";

const bool = z
  .enum(["true", "false", "1", "0"])
  .transform((v) => v === "true" || v === "1");

const EnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().default(4000),
  DATABASE_URL: z.string().min(1),
  DATABASE_SSL: bool.default(false),
  ANTHROPIC_API_KEY: z.string().min(1),
  VOYAGE_API_KEY: z.string().min(1),

  /** Comma-separated list of browser origins allowed to call the API (Origin check / CSRF). */
  WEB_ORIGIN: z.string().default("http://localhost:3000"),
  SESSION_COOKIE_SECURE: bool.default(false),
  /** Number of reverse proxies in front of the API. Only used when ORIGIN_SECRET is unset (local). */
  TRUST_PROXY: z.coerce.number().int().min(0).default(0),
  /**
   * Shared with the web app's Vercel proxy, which sends it on every request (D-025). When set, the API
   * refuses requests without it and takes the visitor's IP from x-real-ip. Unset locally.
   */
  ORIGIN_SECRET: z.string().min(32).optional(),

  // Per-user quotas (D-006)
  MAX_FILE_MB: z.coerce.number().positive().default(20),
  MAX_PAGES: z.coerce.number().int().positive().default(300),
  MAX_DOCS_PER_USER: z.coerce.number().int().positive().default(25),
  USER_DAILY_PAGES: z.coerce.number().int().positive().default(600),
  USER_DAILY_QUESTIONS: z.coerce.number().int().positive().default(100),
  /** Off switch for new accounts, e.g. if the public demo is abused. Existing accounts still sign in. */
  SIGNUPS_ENABLED: bool.default(true),
  /** New accounts per client IP per 24h. Per-user quotas mean little if accounts are free to mint. */
  SIGNUPS_PER_IP_PER_DAY: z.coerce.number().int().positive().default(10),
  /** Uploads (new documents and new versions) per user per 10 minutes. Each one is held in memory. */
  UPLOADS_PER_10_MIN: z.coerce.number().int().positive().default(10),

  // Global kill switches (D-006). Voyage gives 200M free tokens per model; stop well before.
  VOYAGE_MONTHLY_TOKEN_CAP: z.coerce.number().int().positive().default(100_000_000),
  ANTHROPIC_MONTHLY_USD_CAP: z.coerce.number().positive().default(30),
  /** Spend across all users in the last 24h, so one abuser can't burn the month's cap in a day. */
  ANTHROPIC_DAILY_USD_CAP: z.coerce.number().positive().default(5),
  /**
   * Per-user Anthropic spend (D-024): a daily share of the global cap, plus an hourly cooldown
   * against bursts. Average answer ~$0.016, worst ~$0.085 (whole-document read).
   */
  USER_DAILY_USD_CAP: z.coerce.number().positive().default(1),
  USER_HOURLY_USD_CAP: z.coerce.number().positive().default(0.4),

  /** Minimum rerank relevance score for the best passage; below it we abstain (D-011). */
  RERANK_MIN_SCORE: z.coerce.number().min(0).max(1).default(0.35),
  /**
   * When the documents being searched hold at most this many tokens in total, the answer model reads
   * all of them instead of the top passages, so counting and overview questions work (D-018).
   */
  WHOLE_DOC_MAX_TOKENS: z.coerce.number().int().min(0).default(30_000),
  /** Run the ingestion worker inside this process. */
  RUN_WORKER: bool.default(true),
});

export type Config = z.infer<typeof EnvSchema>;

function load(): Config {
  const parsed = EnvSchema.safeParse(process.env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  ${i.path.join(".")}: ${i.message}`).join("\n");
    throw new Error(`Invalid environment configuration:\n${issues}`);
  }
  return parsed.data;
}

export const config = load();

export const allowedOrigins = config.WEB_ORIGIN.split(",")
  .map((s) => s.trim())
  .filter(Boolean);
