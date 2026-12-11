import cookieParser from "cookie-parser";
import express, { type RequestHandler } from "express";
import { rateLimit } from "express-rate-limit";
import helmet from "helmet";
import { authRouter } from "./auth/routes.js";
import { requireUser } from "./auth/sessions.js";
import { chatsRouter } from "./chat/routes.js";
import { allowedOrigins, config } from "./config.js";
import { q } from "./db/client.js";
import { documentsRouter } from "./documents/routes.js";
import { HttpError, errorHandler, notFoundHandler } from "./lib/errors.js";
import { ipKey, requireOrigin } from "./lib/origin.js";

/**
 * CSRF defence in depth: the session cookie is SameSite=Lax, and state-changing requests
 * that carry an Origin header must come from the web app's origin.
 */
const checkOrigin: RequestHandler = (req, _res, next) => {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return next();
  const origin = req.headers.origin;
  if (origin && !allowedOrigins.includes(origin)) {
    return next(new HttpError(403, "bad_origin", "Request origin not allowed."));
  }
  next();
};

export function createApp() {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", config.TRUST_PROXY);
  app.use(helmet());
  app.use(cookieParser());
  // Before anything else: direct calls that bypass the web app's proxy are refused (D-025).
  app.use(requireOrigin);
  // Every response is per-user data. Vercel caches external rewrites that allow it, so forbid it by default.
  app.use("/api", (_req, res, next) => {
    res.setHeader("Cache-Control", "no-store");
    next();
  });
  app.use(express.json({ limit: "100kb" }));
  app.use(
    "/api",
    rateLimit({ windowMs: 60_000, limit: 300, keyGenerator: ipKey, standardHeaders: "draft-8", legacyHeaders: false }),
  );
  app.use("/api", checkOrigin);

  app.get("/api/health", async (_req, res) => {
    await q("SELECT 1");
    res.json({ ok: true });
  });

  const askLimiter = rateLimit({
    windowMs: 60_000,
    limit: 10,
    keyGenerator: (req) => req.user?.id ?? "anon",
    message: { error: { code: "rate_limited", message: "You're asking questions too quickly. Wait a moment." } },
  });

  // Uploads are buffered in memory (up to MAX_FILE_MB each), so a burst could exhaust a small box.
  const uploadLimiter = rateLimit({
    windowMs: 10 * 60_000,
    limit: () => config.UPLOADS_PER_10_MIN,
    keyGenerator: (req) => req.user?.id ?? "anon",
    message: { error: { code: "rate_limited", message: "You're uploading too quickly. Wait a few minutes." } },
  });

  app.use("/api/auth", authRouter);
  app.post("/api/documents", requireUser, uploadLimiter);
  app.use("/api/documents", requireUser, documentsRouter);
  app.post("/api/chats/:id/messages", requireUser, askLimiter);
  app.use("/api/chats", requireUser, chatsRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
