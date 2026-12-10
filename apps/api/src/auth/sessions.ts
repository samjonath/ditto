import { createHash, randomBytes } from "node:crypto";
import { hash, verify } from "@node-rs/argon2";
import type { CookieOptions, RequestHandler } from "express";
import { config } from "../config.js";
import { q, q1 } from "../db/client.js";
import { unauthorized } from "../lib/errors.js";

export const SESSION_COOKIE = "sid";
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

// argon2id with library defaults (OWASP-compliant memory/time cost).
export const hashPassword = (password: string) => hash(password);
export const verifyPassword = (passwordHash: string, password: string) => verify(passwordHash, password);

/** Used to equalize login timing when the email does not exist. */
let dummyHash: Promise<string> | undefined;
export const getDummyHash = () => (dummyHash ??= hash("timing-equalizer-not-a-real-password"));

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

export function cookieOptions(): CookieOptions {
  return {
    httpOnly: true,
    secure: config.SESSION_COOKIE_SECURE,
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_TTL_MS,
  };
}

/** Creates a session and returns the raw token. Only its hash is stored. */
export async function createSession(userId: string): Promise<string> {
  const token = randomBytes(32).toString("base64url");
  await q(
    "INSERT INTO sessions (user_id, token_hash, expires_at) VALUES ($1, $2, $3)",
    [userId, sha256(token), new Date(Date.now() + SESSION_TTL_MS)],
  );
  return token;
}

export async function deleteSession(token: string): Promise<void> {
  await q("DELETE FROM sessions WHERE token_hash = $1", [sha256(token)]);
}

async function userForToken(token: string): Promise<{ id: string; email: string } | undefined> {
  return q1<{ id: string; email: string }>(
    `SELECT u.id, u.email FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = $1 AND s.expires_at > now()`,
    [sha256(token)],
  );
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: { id: string; email: string };
    }
  }
}

export const requireUser: RequestHandler = async (req, _res, next) => {
  const token: unknown = req.cookies?.[SESSION_COOKIE];
  if (typeof token !== "string" || token.length < 20) return next(unauthorized());
  const user = await userForToken(token);
  if (!user) return next(unauthorized());
  req.user = user;
  next();
};

/** The authenticated user's id. Every data-access call takes this explicitly (Q2). */
export function uid(req: { user?: { id: string } }): string {
  if (!req.user) throw unauthorized();
  return req.user.id;
}
