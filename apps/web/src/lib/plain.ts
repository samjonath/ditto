/**
 * Turns a markdown snippet (a cited quote or a passage) into readable plain text for previews:
 * no "###", "**", backticks or table pipes. Table rows become "cell · cell · cell".
 * Output is plain text and is rendered as text, never as HTML.
 */
export function plainText(md: string, { keepLines = false }: { keepLines?: boolean } = {}): string {
  const lines = md
    .replace(/\|\|/g, "|\n|") // older quotes glued table rows together
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l && !(/^[\s|:-]+$/.test(l) && l.includes("--"))) // table separator rows
    .map((l) => {
      if (/^\|.*\|$/.test(l)) {
        l = l
          .slice(1, -1)
          .split("|")
          .map((c) => c.trim())
          .filter(Boolean)
          .join(" · ");
      }
      return l
        .replace(/^#{1,6}\s+/, "")
        .replace(/^>\s?/, "")
        .replace(/^[-*+]\s+/, "")
        .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
        .replace(/\*\*|__|`/g, "")
        .replace(/(^|[\s(])[*_]([^*_\s][^*_]*?)[*_](?=[\s).,;:!?]|$)/g, "$1$2")
        .replace(/^\[Figure: (.*)\]$/, "Figure: $1");
    })
    .filter(Boolean);
  return lines.join(keepLines ? "\n" : " ");
}
