/**
 * A stable colour per document, so the same document is recognisable in the scope picker, its pills,
 * the sidebar and the per-question badges. All pass 4.5:1 with white text. Red is left out on purpose:
 * it means "deleted" elsewhere in the UI.
 */
const PALETTE = ["#1C6B58", "#9A4F1C", "#4A51A8", "#5F6B1E", "#8E2C6E", "#1F6F99"];
/** For documents that no longer exist (a question that searched a since-deleted document). */
export const DELETED_COLOR = "#8A9792";

function hash(id: string): number {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return h;
}

/**
 * Colours for a user's documents. Each document starts from its hashed slot and, oldest first, moves to
 * the next free one, so up to six documents never share a colour and a new upload never recolours
 * the others.
 */
export function docColors(documents: { id: string; createdAt: string }[]): (id: string) => string {
  const byAge = [...documents].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const taken = new Set<number>();
  const colors = new Map<string, string>();
  for (const d of byAge) {
    let slot = hash(d.id) % PALETTE.length;
    if (taken.size < PALETTE.length) while (taken.has(slot)) slot = (slot + 1) % PALETTE.length;
    taken.add(slot);
    colors.set(d.id, PALETTE[slot]!);
  }
  return (id) => colors.get(id) ?? DELETED_COLOR;
}

export function docInitial(title: string | null | undefined): string {
  const m = title?.match(/[\p{L}\p{N}]/u);
  return m ? m[0].toUpperCase() : "?";
}
