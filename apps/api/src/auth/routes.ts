import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { config } from "../config.js";
import { q, q1 } from "../db/client.js";
import { HttpError } from "../lib/errors.js";
import { ipKey } from "../lib/origin.js";
import {
  SESSION_COOKIE,
  cookieOptions,
  createSession,
  deleteSession,
  getDummyHash,
  hashPassword,
  requireUser,
  uid,
  verifyPassword,
} from "./sessions.js";

const Credentials = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  password: z.string().min(10, "must be at least 10 characters").max(200),
});

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  keyGenerator: ipKey,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { error: { code: "rate_limited", message: "Too many attempts. Try again in a few minutes." } },
});

/**
 * Accounts per IP per day. Without it, per-user quotas can be dodged by signing up again (D-023).
 * The limit is read per request so tests can change it.
 */
const signupLimiter = rateLimit({
  windowMs: 24 * 60 * 60 * 1000,
  limit: () => config.SIGNUPS_PER_IP_PER_DAY,
  keyGenerator: ipKey,
  skipFailedRequests: true, // a taken email or a short password doesn't use up the allowance
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { error: { code: "rate_limited", message: "Too many new accounts from this network today. Try again tomorrow." } },
});

export const authRouter = Router();

/** Read per request so the switch can be flipped in tests. */
function requireSignupsOpen(_req: unknown, _res: unknown, next: () => void) {
  if (!config.SIGNUPS_ENABLED) throw new HttpError(403, "signups_closed", "New sign-ups are paused right now.");
  next();
}

authRouter.post("/signup", requireSignupsOpen, authLimiter, signupLimiter, async (req, res) => {
  const { email, password } = Credentials.parse(req.body);
  const passwordHash = await hashPassword(password);
  const user = await q1<{ id: string }>(
    "INSERT INTO users (email, password_hash) VALUES ($1, $2) ON CONFLICT (email) DO NOTHING RETURNING id",
    [email, passwordHash],
  );
  if (!user) throw new HttpError(409, "email_taken", "An account with this email already exists.");
  const token = await createSession(user.id);
  res.cookie(SESSION_COOKIE, token, cookieOptions());
  res.status(201).json({ user: { id: user.id, email } });
});

authRouter.post("/login", authLimiter, async (req, res) => {
  const { email, password } = Credentials.extend({ password: z.string().min(1).max(200) }).parse(req.body);
  const user = await q1<{ id: string; password_hash: string }>(
    "SELECT id, password_hash FROM users WHERE email = $1",
    [email],
  );
  // Same work whether or not the email exists, and the same generic error.
  const ok = await verifyPassword(user?.password_hash ?? (await getDummyHash()), password);
  if (!user || !ok) throw new HttpError(401, "invalid_credentials", "Email or password is incorrect.");
  const token = await createSession(user.id);
  res.cookie(SESSION_COOKIE, token, cookieOptions());
  res.json({ user: { id: user.id, email } });
});

authRouter.post("/logout", async (req, res) => {
  const token: unknown = req.cookies?.[SESSION_COOKIE];
  if (typeof token === "string") await deleteSession(token);
  res.clearCookie(SESSION_COOKIE, { ...cookieOptions(), maxAge: undefined });
  res.status(204).end();
});

authRouter.get("/me", requireUser, (req, res) => {
  res.json({ user: req.user });
});

/** Deletes the account and, by cascade, every document, chunk, file, chat and session (Q6). */
authRouter.delete("/account", requireUser, async (req, res) => {
  await q("DELETE FROM users WHERE id = $1", [uid(req)]);
  res.clearCookie(SESSION_COOKIE, { ...cookieOptions(), maxAge: undefined });
  res.status(204).end();
});
