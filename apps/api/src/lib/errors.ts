import type { ErrorRequestHandler, RequestHandler } from "express";
import multer from "multer";
import { ZodError } from "zod";
import { config } from "../config.js";

/** An error whose message is safe to show to the user. */
export class HttpError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

export const notFound = (what = "Not found") => new HttpError(404, "not_found", what);
export const badRequest = (msg: string) => new HttpError(400, "bad_request", msg);
export const unauthorized = () => new HttpError(401, "unauthorized", "Please sign in.");
export const tooMany = (msg: string) => new HttpError(429, "quota_exceeded", msg);
export const atCapacity = () =>
  new HttpError(503, "at_capacity", "The service has reached its usage limit for now. Please try again later.");

export const notFoundHandler: RequestHandler = (_req, _res, next) => next(notFound());

export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: { code: err.code, message: err.message } });
    return;
  }
  if (err instanceof multer.MulterError) {
    const tooBig = err.code === "LIMIT_FILE_SIZE";
    res.status(tooBig ? 413 : 400).json({
      error: {
        code: tooBig ? "file_too_large" : "bad_upload",
        message: tooBig ? `This file is larger than ${config.MAX_FILE_MB} MB.` : "Upload one file in the `file` field.",
      },
    });
    return;
  }
  if (err instanceof ZodError) {
    const message = err.issues.map((i) => `${i.path.join(".") || "input"}: ${i.message}`).join("; ");
    res.status(400).json({ error: { code: "invalid_input", message } });
    return;
  }
  // Never log request bodies or document text (Q2). Message + stack only.
  console.error("[api] unhandled error:", err instanceof Error ? err.stack : String(err));
  res.status(500).json({ error: { code: "internal", message: "Something went wrong." } });
};
