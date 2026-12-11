import { timingSafeEqual } from "node:crypto";
import { isIP } from "node:net";
import type { Request, RequestHandler } from "express";
import { ipKeyGenerator } from "express-rate-limit";
import { config } from "../config.js";
import { HttpError } from "./errors.js";

/**
 * Deployed, the browser reaches the API only through the web app's Vercel proxy (D-025). Render sits
 * behind Cloudflare and its own load balancers, so req.ip is a rotating proxy address, and anyone can
 * call the Render URL directly with a forged X-Forwarded-For. Vercel adds a secret header to every
 * proxied request and puts the visitor's address in x-real-ip, so when ORIGIN_SECRET is set:
 *   - requests without the secret are refused (except the health check, for Render and the pinger);
 *   - per-IP rate limits use x-real-ip.
 * Locally (docker compose, pnpm dev) ORIGIN_SECRET is unset and req.ip is used as before.
 */
const SECRET_HEADER = "x-origin-secret";

function hasSecret(req: Request): boolean {
  const expected = config.ORIGIN_SECRET;
  const given = req.headers[SECRET_HEADER];
  if (!expected || typeof given !== "string") return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export const requireOrigin: RequestHandler = (req, _res, next) => {
  if (!config.ORIGIN_SECRET || req.path === "/api/health" || hasSecret(req)) return next();
  next(new HttpError(403, "direct_access", "Use the web app to access this service."));
};

/** The visitor's IP: Vercel's x-real-ip when the request came through the proxy, else req.ip. */
export function clientIp(req: Request): string {
  if (config.ORIGIN_SECRET && hasSecret(req)) {
    const real = req.headers["x-real-ip"];
    if (typeof real === "string" && isIP(real.trim())) return real.trim();
  }
  return req.ip ?? "unknown";
}

/** Rate-limit key for per-IP limits (IPv6 addresses are grouped by /56, as the library recommends). */
export const ipKey = (req: Request): string => ipKeyGenerator(clientIp(req));
