/**
 * Structure-aware chunking of page markdown (ARCHITECTURE.md › Ingestion step 3).
 * - Splits on blank lines into blocks; consecutive table lines form one block.
 * - Tracks the heading path ("Title › Section › Subsection") for context.
 * - Never splits a table across chunks unless the table alone is too large, in which
 *   case it is split by rows with the header repeated in every piece.
 * - Starts a new chunk at level-1/2 headings so chunks stay on one topic.
 */

export interface PageInput {
  pageNo: number;
  markdown: string;
}

export interface Chunk {
  ord: number;
  pageStart: number;
  pageEnd: number;
  headingPath: string;
  content: string;
  tokenCount: number;
}

export const TARGET_TOKENS = 450;
const MAX_TABLE_TOKENS = 900;
const MIN_FLUSH_TOKENS = 80;

export const estimateTokens = (s: string) => Math.ceil(s.length / 4);

interface Block {
  page: number;
  text: string;
  kind: "heading" | "table" | "text";
  level?: number;
}

const HEADING = /^(#{1,6})\s+(.*)$/;
const isTableLine = (l: string) => l.trimStart().startsWith("|");

function toBlocks(pages: PageInput[]): Block[] {
  const blocks: Block[] = [];
  for (const { pageNo, markdown } of pages) {
    const lines = markdown.replace(/\r\n/g, "\n").split("\n");
    let buf: string[] = [];
    let bufKind: "table" | "text" = "text";
    const flush = () => {
      const text = buf.join("\n").trim();
      if (text) blocks.push({ page: pageNo, text, kind: bufKind });
      buf = [];
    };
    for (const line of lines) {
      const h = HEADING.exec(line.trim());
      if (h) {
        flush();
        blocks.push({ page: pageNo, text: line.trim(), kind: "heading", level: h[1]!.length });
        continue;
      }
      if (line.trim() === "") {
        flush();
        bufKind = "text";
        continue;
      }
      const lineKind = isTableLine(line) ? "table" : "text";
      if (buf.length && lineKind !== bufKind) flush();
      bufKind = lineKind;
      buf.push(line);
    }
    flush();
  }
  return blocks;
}

/** Splits an oversized markdown table into row groups, repeating header + separator. */
function splitTable(text: string): string[] {
  const rows = text.split("\n");
  const hasSep = rows.length > 1 && /^\s*\|?\s*:?-{3,}/.test(rows[1]!);
  const header = hasSep ? rows.slice(0, 2) : rows.slice(0, 1);
  const body = rows.slice(header.length);
  const pieces: string[] = [];
  let cur: string[] = [];
  for (const row of body) {
    if (estimateTokens([...header, ...cur, row].join("\n")) > TARGET_TOKENS && cur.length) {
      pieces.push([...header, ...cur].join("\n"));
      cur = [];
    }
    cur.push(row);
  }
  if (cur.length) pieces.push([...header, ...cur].join("\n"));
  return pieces;
}

/** Splits an oversized text block at sentence boundaries. */
function splitText(text: string): string[] {
  const sentences = text.match(/[^.!?\n]+[.!?]*\s*|\n/g) ?? [text];
  const out: string[] = [];
  let cur = "";
  for (const s of sentences) {
    if (estimateTokens(cur + s) > TARGET_TOKENS && cur.trim()) {
      out.push(cur.trim());
      cur = "";
    }
    cur += s;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

export function chunkPages(pages: PageInput[]): Chunk[] {
  const chunks: Chunk[] = [];
  const headings: string[] = []; // index = level - 1
  let parts: { page: number; text: string }[] = [];
  // Heading path in effect at the chunk's first content (non-heading) block.
  let pathAtStart = "";
  let pathSet = false;

  const headingPath = () =>
    headings
      .filter(Boolean)
      .map((h) => h.replace(/^#+\s*/, ""))
      .join(" › ");

  const size = () => estimateTokens(parts.map((p) => p.text).join("\n\n"));
  const isHeading = (t: string) => /^#{1,6}\s/.test(t);

  const emit = (ps: { page: number; text: string }[]) => {
    if (ps.every((p) => isHeading(p.text))) return; // headings alone carry no content
    const content = ps.map((p) => p.text).join("\n\n").trim();
    if (!content) return;
    chunks.push({
      ord: chunks.length,
      pageStart: Math.min(...ps.map((p) => p.page)),
      pageEnd: Math.max(...ps.map((p) => p.page)),
      headingPath: pathSet ? pathAtStart : headingPath(),
      content,
      tokenCount: estimateTokens(content),
    });
  };

  const flush = () => {
    // Never end a chunk on a heading: carry it into the next chunk with its content.
    const carry = parts.length > 1 && isHeading(parts.at(-1)!.text) ? [parts.pop()!] : [];
    emit(parts);
    parts = carry;
    pathSet = false;
  };

  const add = (page: number, text: string) => {
    if (!pathSet && !isHeading(text)) {
      pathAtStart = headingPath();
      pathSet = true;
    }
    parts.push({ page, text });
  };

  for (const b of toBlocks(pages)) {
    if (b.kind === "heading") {
      if ((b.level ?? 9) <= 2 && size() >= MIN_FLUSH_TOKENS) flush();
      headings.length = Math.max(0, (b.level ?? 1) - 1);
      headings[(b.level ?? 1) - 1] = b.text;
      add(b.page, b.text);
      continue;
    }
    const t = estimateTokens(b.text);
    const pieces =
      b.kind === "table"
        ? t > MAX_TABLE_TOKENS
          ? splitTable(b.text)
          : [b.text]
        : t > TARGET_TOKENS
          ? splitText(b.text)
          : [b.text];
    for (const piece of pieces) {
      if (parts.length && size() + estimateTokens(piece) > TARGET_TOKENS) flush();
      add(b.page, piece);
    }
  }
  emit(parts);
  return chunks;
}

/** Text that gets embedded and reranked: document title and section path give context. */
export function contextualText(documentTitle: string, headingPath: string, content: string): string {
  const path = headingPath ? `${documentTitle} › ${headingPath}` : documentTitle;
  return `${path}\n\n${content}`;
}
