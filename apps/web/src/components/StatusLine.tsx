"use client";

import type { DocumentDTO, VersionStatus } from "@app/shared";
import { useEffect, useState } from "react";

const STAGE: Record<VersionStatus, string> = {
  queued: "Waiting to start",
  parsing: "Reading pages",
  embedding: "Indexing",
  summarizing: "Writing summary",
  ready: "Ready",
  failed: "Failed",
};

/** Share of the overall bar each stage covers. Reading pages (LLM transcription) is most of the time. */
const RANGE: Partial<Record<VersionStatus, [number, number]>> = {
  queued: [0, 4],
  parsing: [4, 72],
  embedding: [72, 90],
  summarizing: [90, 99],
};

/**
 * Overall progress that moves continuously. The server reports progress per stage and per batch, so a
 * short document can sit on one step for a while. Between reports the bar eases toward the end of the
 * current stage (never past it), and jumps forward when a real report arrives.
 */
function useSmoothProgress(status: VersionStatus, stageProgress: number): number {
  const range = RANGE[status] ?? [0, 100];
  const target = range[0] + ((range[1] - range[0]) * stageProgress) / 100;
  const ceiling = range[1] - 0.5;
  const [shown, setShown] = useState(target);

  useEffect(() => {
    const t = setInterval(() => {
      setShown((s) => {
        const base = Math.max(s, target);
        return base + Math.max(0, ceiling - base) * 0.03;
      });
    }, 200);
    return () => clearInterval(t);
  }, [target, ceiling]);

  return Math.min(Math.max(shown, target), 99);
}

export function ProgressBar({ value, className = "" }: { value: number; className?: string }) {
  return (
    <span
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(value)}
      className={`relative block h-1.5 overflow-hidden rounded-full bg-rule ${className}`}
    >
      <span
        className="absolute inset-y-0 left-0 rounded-full bg-cite transition-[width] duration-200 ease-linear"
        style={{ width: `${Math.max(3, value)}%` }}
      />
    </span>
  );
}

function Processing({ doc, compact }: { doc: DocumentDTO; compact: boolean }) {
  const p = doc.pending!;
  const value = useSmoothProgress(p.status, p.progress);
  const label = `${doc.current ? `Version ${p.versionNo}: ` : ""}${STAGE[p.status]}`;
  return (
    <span className={`mt-1.5 block ${compact ? "" : "max-w-[360px]"}`}>
      <ProgressBar value={value} />
      <span className="mt-1 flex justify-between gap-2 text-xs text-muted">
        <span>{label}</span>
        <span className="tabular-nums">{Math.round(value)}%</span>
      </span>
    </span>
  );
}

/** Processing state for a document; shows the newer pending version if there is one. */
export function StatusLine({ doc, compact = false }: { doc: DocumentDTO; compact?: boolean }) {
  const p = doc.pending;
  if (p && p.status !== "failed") return <Processing key={p.id} doc={doc} compact={compact} />; // key: restart per version
  if (p?.status === "failed") {
    return (
      <span className="mt-0.5 block text-xs text-danger">
        {doc.current ? `Version ${p.versionNo} failed; still using version ${doc.current.versionNo}` : "Couldn't process this file"}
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
