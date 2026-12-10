/**
 * Highlights a quoted passage inside page markdown without ever rendering raw HTML
 * (document text is untrusted). We insert private-use marker characters around the
 * match, then a remark plugin turns marked text into <mark class="evidence"> elements,
 * even when the passage spans several table cells or paragraphs.
 */

const START = "";
const END = "";

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Returns markdown with START/END around the best match for `quote`, or the input unchanged. */
export function markQuote(markdown: string, quote: string): { markdown: string; found: boolean } {
  const tokens = quote
    .replace(/[|*_`#>]/g, " ")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 400);
  if (tokens.length === 0) return { markdown, found: false };
  const sep = "[\\s|*_`#>:-]*";
  const re = new RegExp(tokens.map(escape).join(sep), "i");
  const m = re.exec(markdown);
  if (!m) return { markdown, found: false };
  // Shrink to start/end on a word character so markers never break table or heading syntax.
  let start = m.index;
  let end = m.index + m[0].length;
  while (start < end && !/[\p{L}\p{N}]/u.test(markdown[start]!)) start++;
  while (end > start && !/[\p{L}\p{N}.,;:)%"'\]]/u.test(markdown[end - 1]!)) end--;
  return {
    markdown: markdown.slice(0, start) + START + markdown.slice(start, end) + END + markdown.slice(end),
    found: true,
  };
}

interface MdNode {
  type: string;
  value?: string;
  children?: MdNode[];
  data?: Record<string, unknown>;
}

/** remark plugin: converts START...END spans in text nodes into <mark class="evidence">. */
export function remarkEvidence() {
  return (tree: MdNode) => {
    let inside = false;
    const walk = (node: MdNode) => {
      if (!node.children) return;
      const out: MdNode[] = [];
      for (const child of node.children) {
        if (child.type === "text" && typeof child.value === "string") {
          const parts = child.value.split(/([])/);
          for (const part of parts) {
            if (part === START) inside = true;
            else if (part === END) inside = false;
            else if (part) {
              out.push(
                inside
                  ? {
                      type: "emphasis",
                      data: { hName: "mark", hProperties: { className: ["evidence"] } },
                      children: [{ type: "text", value: part }],
                    }
                  : { type: "text", value: part },
              );
            }
          }
        } else {
          walk(child);
          out.push(child);
        }
      }
      node.children = out;
    };
    walk(tree);
  };
}
