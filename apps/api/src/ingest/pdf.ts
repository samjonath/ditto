import { PDFDocument } from "pdf-lib";
import { badRequest } from "../lib/errors.js";

export type FileKind = "pdf" | "text";

const TEXT_EXT = /\.(txt|md|markdown)$/i;
/** Characters per synthetic "page" for plain-text uploads. */
export const TEXT_PAGE_CHARS = 4000;

/** Identifies the file by content (magic bytes), not by the client-sent MIME type. */
export function detectKind(bytes: Buffer, filename: string): FileKind {
  if (bytes.subarray(0, 5).toString("latin1") === "%PDF-") return "pdf";
  if (TEXT_EXT.test(filename)) {
    try {
      new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      return "text";
    } catch {
      throw badRequest("This text file isn't valid UTF-8.");
    }
  }
  throw badRequest("Unsupported file type. Upload a PDF, .txt or .md file.");
}

export async function loadPdf(bytes: Uint8Array): Promise<PDFDocument> {
  try {
    return await PDFDocument.load(bytes, { updateMetadata: false });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "";
    if (/encrypt/i.test(msg)) throw badRequest("Password-protected PDFs aren't supported.");
    throw badRequest("This PDF couldn't be read. It may be damaged.");
  }
}

export async function countPages(bytes: Buffer, kind: FileKind): Promise<number> {
  if (kind === "pdf") return (await loadPdf(bytes)).getPageCount();
  return splitTextPages(bytes.toString("utf8")).length;
}

/** Extracts pages [from, to] (1-based, inclusive) into a standalone PDF, base64-encoded. */
export async function extractPagesBase64(src: PDFDocument, from: number, to: number): Promise<string> {
  const out = await PDFDocument.create();
  const indices = Array.from({ length: to - from + 1 }, (_, i) => from - 1 + i);
  const pages = await out.copyPages(src, indices);
  for (const p of pages) out.addPage(p);
  const bytes = await out.save();
  return Buffer.from(bytes).toString("base64");
}

/** Splits plain text into synthetic pages at paragraph boundaries near TEXT_PAGE_CHARS. */
export function splitTextPages(text: string): string[] {
  const pages: string[] = [];
  let rest = text.replace(/\r\n/g, "\n");
  while (rest.length > TEXT_PAGE_CHARS) {
    let cut = rest.lastIndexOf("\n\n", TEXT_PAGE_CHARS);
    if (cut < TEXT_PAGE_CHARS / 2) cut = rest.lastIndexOf("\n", TEXT_PAGE_CHARS);
    if (cut < TEXT_PAGE_CHARS / 2) cut = TEXT_PAGE_CHARS;
    pages.push(rest.slice(0, cut));
    rest = rest.slice(cut).replace(/^\n+/, "");
  }
  if (rest.trim() || pages.length === 0) pages.push(rest);
  return pages;
}
