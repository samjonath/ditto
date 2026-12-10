import type { AssistantPayload } from "@app/shared";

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
