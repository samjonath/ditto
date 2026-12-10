import { describe, expect, it } from "vitest";
import { TARGET_TOKENS, chunkPages, estimateTokens } from "../src/ingest/chunk.js";
import { splitByMarkers } from "../src/ingest/transcribe.js";
import { splitTextPages } from "../src/ingest/pdf.js";

const para = (n: number, word = "lorem") => Array.from({ length: n }, () => word).join(" ") + ".";

describe("chunkPages", () => {
  it("tracks the heading path and page range", () => {
    const chunks = chunkPages([
      { pageNo: 1, markdown: `# Lease Agreement\n\n## Rent\n\n${para(40)}` },
      { pageNo: 2, markdown: `${para(40)}\n\n## Termination\n\n${para(30, "notice")}` },
    ]);
    expect(chunks.length).toBeGreaterThan(0);
    const rent = chunks.find((c) => c.headingPath.includes("Rent"))!;
    expect(rent.headingPath).toBe("Lease Agreement › Rent");
    const term = chunks.find((c) => c.content.includes("notice"))!;
    expect(term.headingPath).toContain("Termination");
    expect(term.pageStart).toBe(2);
  });

  it("never splits a normal-sized table across chunks", () => {
    const rows = Array.from({ length: 20 }, (_, i) => `| item ${i} | ${i * 100} |`).join("\n");
    const table = `| Item | Amount |\n|---|---|\n${rows}`;
    const chunks = chunkPages([{ pageNo: 3, markdown: `${para(300)}\n\n${table}\n\n${para(50)}` }]);
    const withTable = chunks.filter((c) => c.content.includes("| Item | Amount |"));
    expect(withTable).toHaveLength(1);
    expect(withTable[0]!.content).toContain("| item 19 | 1900 |");
  });

  it("splits a huge table by rows and repeats the header in every piece", () => {
    const rows = Array.from({ length: 400 }, (_, i) => `| row ${i} | value ${i} | more text here |`).join("\n");
    const table = `| Name | Value | Notes |\n|---|---|---|\n${rows}`;
    const chunks = chunkPages([{ pageNo: 1, markdown: table }]);
    expect(chunks.length).toBeGreaterThan(1);
    for (const c of chunks) {
      expect(c.content.startsWith("| Name | Value | Notes |\n|---|---|---|")).toBe(true);
      expect(c.tokenCount).toBeLessThanOrEqual(TARGET_TOKENS + 50);
    }
    const all = chunks.map((c) => c.content).join("\n");
    expect(all).toContain("| row 0 |");
    expect(all).toContain("| row 399 |");
  });

  it("keeps chunks near the target size and loses no text", () => {
    const md = Array.from({ length: 30 }, (_, i) => `Paragraph ${i}. ${para(60)}`).join("\n\n");
    const chunks = chunkPages([{ pageNo: 1, markdown: md }]);
    for (const c of chunks) expect(estimateTokens(c.content)).toBeLessThanOrEqual(TARGET_TOKENS + 100);
    for (let i = 0; i < 30; i++) expect(chunks.some((c) => c.content.includes(`Paragraph ${i}.`))).toBe(true);
  });

  it("does not end a chunk on a dangling heading", () => {
    const md = `${para(400)}\n\n## Next Section\n\n${para(40, "ipsum")}`;
    const chunks = chunkPages([{ pageNo: 1, markdown: md }]);
    for (const c of chunks) expect(c.content.trim().split("\n").at(-1)).not.toMatch(/^#+\s/);
  });
});

describe("splitByMarkers", () => {
  it("assigns text to the marked pages and fills missing pages", () => {
    const out = splitByMarkers("<<<PAGE 5>>>\nAlpha\n<<<PAGE 7>>>\nGamma", 5, 7);
    expect(out.get(5)).toBe("Alpha");
    expect(out.get(6)).toBe("");
    expect(out.get(7)).toBe("Gamma");
  });
  it("falls back to the first page when the model omits markers", () => {
    const out = splitByMarkers("Just text", 3, 4);
    expect(out.get(3)).toBe("Just text");
    expect(out.get(4)).toBe("");
  });
  it("ignores out-of-range page numbers", () => {
    const out = splitByMarkers("<<<PAGE 1>>>\nA\n<<<PAGE 99>>>\nInjected", 1, 1);
    expect(out.get(1)).toBe("A");
    expect(out.has(99)).toBe(false);
  });
});

describe("splitTextPages", () => {
  it("splits long text at paragraph boundaries and keeps everything", () => {
    const text = Array.from({ length: 50 }, (_, i) => `Para ${i} ${para(30)}`).join("\n\n");
    const pages = splitTextPages(text);
    expect(pages.length).toBeGreaterThan(1);
    for (let i = 0; i < 50; i++) expect(pages.join("\n\n")).toContain(`Para ${i} `);
  });
});
