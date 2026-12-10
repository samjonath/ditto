import type { DocumentDTO, VersionStatus } from "@app/shared";

const STAGE: Record<VersionStatus, string> = {
  queued: "Waiting to start",
  parsing: "Reading pages",
  embedding: "Indexing",
  summarizing: "Writing summary",
  ready: "Ready",
  failed: "Failed",
};

/** One-line processing state for a document; shows the newer pending version if there is one. */
export function StatusLine({ doc, compact = false }: { doc: DocumentDTO; compact?: boolean }) {
  const p = doc.pending;
  if (p && p.status !== "failed") {
    const label = `${doc.current ? `Version ${p.versionNo}: ` : ""}${STAGE[p.status]}`;
    return (
      <span className="mt-1 flex items-center gap-2 text-xs text-muted">
        <span className="relative h-1 w-16 overflow-hidden rounded-full bg-rule" aria-hidden>
          <span
            className="absolute inset-y-0 left-0 rounded-full bg-cite transition-[width] duration-500"
            style={{ width: `${Math.max(6, p.progress)}%` }}
          />
        </span>
        <span>
          {label}
          {p.status === "parsing" || p.status === "embedding" ? ` ${p.progress}%` : ""}
        </span>
      </span>
    );
  }
  if (p?.status === "failed") {
    return (
      <span className="mt-0.5 block text-xs text-danger">
        {doc.current ? `Version ${p.versionNo} failed; still using version ${doc.current.versionNo}` : "Failed"}
      </span>
    );
  }
  if (!doc.current) return null;
  if (compact) {
    return (
      <span className="mt-0.5 block text-xs text-muted">
        {doc.current.pageCount ?? "?"} {doc.current.pageCount === 1 ? "page" : "pages"}
        {doc.current.versionNo > 1 ? `, version ${doc.current.versionNo}` : ""}
      </span>
    );
  }
  return <span className="text-sm text-muted">Ready</span>;
}
