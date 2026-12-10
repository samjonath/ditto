import type { AssistantPayload, Citation } from "@app/shared";

/**
 * Identifies a cited passage across answers (same version, page and quote), as a short
 * attribute-safe string: used to dedupe the Sources panel and to find a source's markers in the chat.
 */
export function sourceKey(c: Citation): string {
  const raw = c.deleted ? `${c.documentId}|${c.page}|deleted` : `${c.versionId}|${c.page}|${c.quote}`;
  let h = 5381;
  for (let i = 0; i < raw.length; i++) h = ((h * 33) ^ raw.charCodeAt(i)) >>> 0;
  return `s${h.toString(36)}${raw.length.toString(36)}`;
}

/** Scrolls the chat to the first marker citing this source and pulses every marker for it. */
export function revealInChat(c: Citation) {
  const key = sourceKey(c);
  const marks = [...document.querySelectorAll<HTMLElement>(`[data-source="${key}"]`)];
  const first = marks.find((m) => m.dataset.inline === "true") ?? marks[0];
  if (!first) return;
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  first.scrollIntoView({ block: "center", behavior: reduce ? "auto" : "smooth" });
  for (const m of marks) {
    m.classList.remove("cite-flash");
    void m.offsetWidth; // restart the animation
    m.classList.add("cite-flash");
  }
}

const CITE = /(\d+)/g;
const link = (i: number) => `[${i + 1}](#cite-${i})`;

/**
 * Rebuilds the answer as markdown with citation links placed right after the text they support.
 * Claude splits text at every citation, which can land mid-table-row; there the row's citations
 * are deduped and moved into its last cell so each cell doesn't get its own marker.
 */
export function withCitationLinks(payload: AssistantPayload): string {
  const marked = (payload.segments ?? [])
    .map((s) => {
      if (!s.cites.length) return s.text;
      const marks = s.cites.map((i) => `${i}`).join("");
      return s.text.replace(/(\s*)$/, `${marks}$1`);
    })
    .join("");
  return marked
    .split("\n")
    .map((line) => {
      const ids = [...new Set([...line.matchAll(CITE)].map((m) => Number(m[1])))];
      if (!ids.length) return line;
      const isRow = /^\s*\|.*\|\s*$/.test(line.replace(CITE, ""));
      if (!isRow) return line.replace(CITE, (_, i: string) => link(Number(i)));
      return line.replace(CITE, "").replace(/\s*\|\s*$/, ` ${ids.map(link).join("")} |`);
    })
    .join("\n");
}
