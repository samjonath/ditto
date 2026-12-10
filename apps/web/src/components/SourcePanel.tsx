"use client";

import type { Citation } from "@app/shared";
import { useEffect, useMemo, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { ApiError, api } from "@/lib/api";
import { markQuote, remarkEvidence } from "@/lib/highlight";
import { plainText } from "@/lib/plain";
import { IconExternal, IconPanelRight } from "./icons";
import { SOURCE_DEFAULT, SOURCE_MIN } from "@/lib/layout";

type State =
  | { kind: "loading" }
  | { kind: "ok"; markdown: string }
  | { kind: "gone"; message: string };

interface Props {
  citation: Citation;
  width: number;
  maxWidth: number;
  /** Docked beside the chat (wide screens) or floating over it. */
  docked: boolean;
  onWidthChange: (w: number) => void;
  onClose: () => void;
}

/** Shows a cited passage highlighted on its source page, with a link to the original file. */
export function SourcePanel({ citation, width, maxWidth, docked, onWidthChange, onClose }: Props) {
  const [state, setState] = useState<State>(() =>
    citation.deleted
      ? {
          kind: "gone",
          message:
            "The document this answer cited has been deleted, along with its pages and the quoted passage. The answer is kept, but its source can no longer be shown.",
        }
      : { kind: "loading" },
  );
  const [resizing, setResizing] = useState(false);
  const body = useRef<HTMLDivElement>(null);
  const closeBtn = useRef<HTMLButtonElement>(null);
  const clamp = (w: number) => Math.round(Math.min(maxWidth, Math.max(SOURCE_MIN, w)));

  useEffect(() => {
    if (citation.deleted) return;
    let cancelled = false; // the panel is keyed by citation, so state starts as "loading" for each one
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

  function startResize(e: React.PointerEvent) {
    e.preventDefault();
    const startX = e.clientX;
    const startW = width;
    setResizing(true);
    const move = (ev: PointerEvent) => onWidthChange(clamp(startW + (startX - ev.clientX)));
    const up = () => {
      setResizing(false);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }

  return (
    <>
      {!docked && <div className="fixed inset-0 z-40 bg-ink/20" onClick={onClose} aria-hidden />}
      <aside
        style={{ width }}
        className={`panel-enter flex max-w-full shrink-0 flex-col border-l border-rule bg-paper ${
          docked ? "relative" : "fixed inset-y-0 right-0 z-50 shadow-[-8px_0_24px_-12px_rgba(20,43,37,0.3)]"
        } ${resizing ? "select-none" : ""}`}
        aria-label="Source"
      >
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize source panel"
          aria-valuemin={SOURCE_MIN}
          aria-valuemax={maxWidth}
          aria-valuenow={width}
          tabIndex={0}
          title="Drag to resize. Double-click to reset."
          onPointerDown={startResize}
          onDoubleClick={() => onWidthChange(clamp(SOURCE_DEFAULT))}
          onKeyDown={(e) => {
            if (e.key === "ArrowLeft") onWidthChange(clamp(width + 32));
            else if (e.key === "ArrowRight") onWidthChange(clamp(width - 32));
            else return;
            e.preventDefault();
          }}
          className="group absolute inset-y-0 -left-1.5 z-10 flex w-3 cursor-col-resize items-center justify-center"
        >
          <span
            className={`h-10 w-1 rounded-full transition-colors ${
              resizing ? "bg-cite" : "bg-rule group-hover:bg-cite/60 group-focus-visible:bg-cite"
            }`}
          />
        </div>

        <header className="flex items-center gap-2 border-b border-rule py-2.5 pl-5 pr-3">
          <div className="min-w-0 flex-1">
            <p className="truncate text-[0.95rem] font-semibold text-ink" title={citation.documentTitle}>
              {citation.documentTitle}
            </p>
            <p className="text-[0.8rem] text-muted">
              Page {citation.page}
              {citation.deleted && (
                <span className="ml-2 inline-flex items-center rounded-full bg-danger/10 px-2 py-px text-[0.72rem] font-medium text-danger">
                  Source deleted
                </span>
              )}
            </p>
          </div>
          {state.kind !== "gone" && (
            <a
              href={api.fileUrl(citation.documentId, citation.versionId, citation.page)}
              target="_blank"
              rel="noopener"
              aria-label={`Open the original file at page ${citation.page}`}
              title="Open the original file"
              className="grid size-9 place-items-center rounded-lg border border-rule text-ink-soft hover:border-cite hover:text-ink"
            >
              <IconExternal />
            </a>
          )}
          <button
            ref={closeBtn}
            onClick={onClose}
            aria-label="Hide source panel"
            title="Hide (Esc)"
            className="grid size-9 place-items-center rounded-lg border border-rule text-ink-soft hover:border-cite hover:text-ink"
          >
            <IconPanelRight open />
          </button>
        </header>

        {!citation.deleted && (
          <div className="border-b border-rule bg-mist/60 px-5 py-4">
            <p className="text-xs font-medium text-muted">Quoted in the answer</p>
            <blockquote className="mt-1.5 whitespace-pre-line border-l-[3px] border-mark pl-3 font-serif text-[1rem] leading-relaxed text-ink">
              {plainText(citation.quote, { keepLines: true })}
            </blockquote>
          </div>
        )}

        <div ref={body} className="flex-1 overflow-y-auto px-5 py-5">
          {state.kind === "loading" && (
            <div className="space-y-2.5" aria-label={`Loading page ${citation.page}`}>
              {[92, 100, 78, 96, 64].map((w, i) => (
                <div key={i} className="h-3 animate-pulse rounded bg-mist" style={{ width: `${w}%` }} />
              ))}
            </div>
          )}
          {state.kind === "gone" && (
            <div
              className={`rounded-xl border px-4 py-3.5 text-sm leading-relaxed ${
                citation.deleted ? "border-danger/30 bg-danger/5 text-ink-soft" : "border-rule text-muted"
              }`}
            >
              {citation.deleted && <p className="mb-1 font-medium text-danger">Source deleted</p>}
              {state.message}
            </div>
          )}
          {state.kind === "ok" && marked && (
            <>
              <p className="mb-3 text-xs text-muted">
                {marked.found
                  ? `Page ${citation.page} as read from the file, with the quoted passage highlighted.`
                  : `Page ${citation.page} as read from the file. The exact passage couldn't be located on this page; compare with the original.`}
              </p>
              <div className="prose-answer text-[0.97rem]">
                <ReactMarkdown remarkPlugins={[remarkGfm, remarkEvidence]}>{marked.markdown}</ReactMarkdown>
              </div>
            </>
          )}
        </div>
      </aside>
    </>
  );
}
