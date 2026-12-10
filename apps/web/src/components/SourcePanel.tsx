"use client";

import type { Citation } from "@app/shared";
import { useEffect, useMemo, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { ApiError, api } from "@/lib/api";
import { markQuote, remarkEvidence } from "@/lib/highlight";

type State =
  | { kind: "loading" }
  | { kind: "ok"; markdown: string }
  | { kind: "gone"; message: string };

/** Shows a cited passage highlighted on its source page, with a link to the original file. */
export function SourcePanel({ citation, onClose }: { citation: Citation; onClose: () => void }) {
  const [state, setState] = useState<State>({ kind: "loading" });
  const body = useRef<HTMLDivElement>(null);
  const closeBtn = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    let cancelled = false;
    setState({ kind: "loading" });
    api
      .page(citation.documentId, citation.versionId, citation.page)
      .then((r) => !cancelled && setState({ kind: "ok", markdown: r.markdown }))
      .catch((err) => {
        if (cancelled) return;
        setState({
          kind: "gone",
          message:
            err instanceof ApiError && err.status === 404
              ? "This source has since been replaced by a newer version or deleted, so the page is no longer available. The quote above is what the answer was based on."
              : "Couldn't load this page. Try again in a moment.",
        });
      });
    return () => {
      cancelled = true;
    };
  }, [citation]);

  useEffect(() => {
    closeBtn.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const marked = useMemo(
    () => (state.kind === "ok" ? markQuote(state.markdown, citation.quote) : null),
    [state, citation.quote],
  );

  useEffect(() => {
    if (marked?.found) body.current?.querySelector("mark.evidence")?.scrollIntoView({ block: "center" });
  }, [marked]);

  return (
    <>
      <div className="fixed inset-0 z-40 bg-ink/20 xl:hidden" onClick={onClose} aria-hidden />
      <aside
        className="panel-enter fixed inset-y-0 right-0 z-50 flex w-full max-w-[480px] flex-col border-l border-rule bg-paper shadow-[-8px_0_24px_-12px_rgba(27,36,48,0.25)] xl:static xl:z-auto xl:shadow-none"
        aria-label="Source"
      >
        <header className="flex items-start justify-between gap-3 border-b border-rule px-5 py-4">
          <div className="min-w-0">
            <p className="truncate font-medium text-ink" title={citation.documentTitle}>
              {citation.documentTitle}
            </p>
            <p className="text-sm text-muted">Page {citation.page}</p>
          </div>
          <button
            ref={closeBtn}
            onClick={onClose}
            className="shrink-0 rounded-md border border-rule px-2.5 py-1 text-sm text-ink-soft hover:bg-mist"
          >
            Close
          </button>
        </header>

        <div className="border-b border-rule bg-mist/60 px-5 py-4">
          <p className="text-xs font-medium text-muted">Quoted in the answer</p>
          <blockquote className="mt-1.5 border-l-2 border-mark pl-3 font-serif text-[0.98rem] leading-relaxed text-ink">
            {citation.quote}
          </blockquote>
        </div>

        <div ref={body} className="flex-1 overflow-y-auto px-5 py-5">
          {state.kind === "loading" && <p className="text-sm text-muted">Loading page {citation.page}…</p>}
          {state.kind === "gone" && <p className="text-sm leading-relaxed text-muted">{state.message}</p>}
          {state.kind === "ok" && marked && (
            <>
              <p className="mb-3 text-xs text-muted">
                {marked.found
                  ? `Page ${citation.page} as read from the file, with the quoted passage highlighted.`
                  : `Page ${citation.page} as read from the file. The exact passage couldn't be located on this page; compare with the original.`}
              </p>
              <div className="prose-answer text-[0.95rem]">
                <ReactMarkdown remarkPlugins={[remarkGfm, remarkEvidence]}>{marked.markdown}</ReactMarkdown>
              </div>
            </>
          )}
        </div>

        {state.kind !== "gone" && (
          <footer className="border-t border-rule px-5 py-3">
            <a
              href={api.fileUrl(citation.documentId, citation.versionId, citation.page)}
              target="_blank"
              rel="noopener"
              className="text-sm text-cite underline underline-offset-2"
            >
              Open the original file at page {citation.page}
            </a>
          </footer>
        )}
      </aside>
    </>
  );
}
