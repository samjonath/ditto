"use client";

import type { Citation } from "@app/shared";
import { useEffect, useMemo, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { ApiError, api } from "@/lib/api";
import { markQuote, remarkEvidence } from "@/lib/highlight";
import { untrustedMarkdown } from "@/lib/markdown";
import { sourceKey } from "@/lib/citations";
import { plainText } from "@/lib/plain";
import { IconArrowLeft, IconExternal, IconPanelRight } from "./icons";
import { SOURCE_DEFAULT, SOURCE_MIN } from "@/lib/layout";

type State = { kind: "loading" } | { kind: "ok"; markdown: string } | { kind: "gone"; message: string };

interface ShellProps {
  width: number;
  maxWidth: number;
  /** Docked beside the chat (wide screens) or floating over it. */
  docked: boolean;
  onWidthChange: (w: number) => void;
  onClose: () => void;
  children: React.ReactNode;
}

/** The resizable right-hand panel: holds either one source or the list of a chat's sources. */
export function SidePanel({ width, maxWidth, docked, onWidthChange, onClose, children }: ShellProps) {
  const [resizing, setResizing] = useState(false);
  const clamp = (w: number) => Math.round(Math.min(maxWidth, Math.max(SOURCE_MIN, w)));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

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
        aria-label="Sources"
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
          className="group absolute inset-y-0 -left-1.5 z-10 flex w-3 cursor-col-resize touch-none items-center justify-center max-sm:hidden pointer-coarse:-left-[22px] pointer-coarse:w-11"
        >
          <span
            className={`h-10 w-1 rounded-full transition-colors ${
              resizing ? "bg-cite" : "bg-rule group-hover:bg-cite/60 group-focus-visible:bg-cite"
            }`}
          />
        </div>
        {children}
      </aside>
    </>
  );
}

const iconBtn =
  "tap grid size-9 shrink-0 place-items-center rounded-lg border border-rule text-ink-soft hover:border-cite hover:text-ink";

function HideButton({ onClose }: { onClose: () => void }) {
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => ref.current?.focus(), []);
  return (
    <button ref={ref} onClick={onClose} aria-label="Hide source panel" title="Hide (Esc)" className={iconBtn}>
      <IconPanelRight open />
    </button>
  );
}

interface Props {
  citation: Citation;
  onClose: () => void;
  /** Back to the list of the chat's sources, when there is one. */
  onBack?: () => void;
}

/** Shows a cited passage highlighted on its source page, with a link to the original file. Keyed by citation. */
export function SourceView({ citation, onClose, onBack }: Props) {
  const [state, setState] = useState<State>(() =>
    citation.deleted
      ? {
          kind: "gone",
          message:
            "The document this answer cited has been deleted, along with its pages and the quoted passage. The answer is kept, but its source can no longer be shown.",
        }
      : { kind: "loading" },
  );
  const body = useRef<HTMLDivElement>(null);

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

  const marked = useMemo(
    () => (state.kind === "ok" ? markQuote(state.markdown, citation.quote) : null),
    [state, citation.quote],
  );

  useEffect(() => {
    if (marked?.found) body.current?.querySelector("mark.evidence")?.scrollIntoView({ block: "center" });
  }, [marked]);

  return (
    <>
      <header className="flex items-center gap-2 border-b border-rule py-2.5 pl-3 pr-3">
        {onBack ? (
          <button onClick={onBack} aria-label="All sources in this chat" title="All sources" className={iconBtn}>
            <IconArrowLeft />
          </button>
        ) : (
          <span className="w-2" />
        )}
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
            className={iconBtn}
          >
            <IconExternal />
          </a>
        )}
        <HideButton onClose={onClose} />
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
              <ReactMarkdown remarkPlugins={[remarkGfm, remarkEvidence]} components={untrustedMarkdown}>
                {marked.markdown}
              </ReactMarkdown>
            </div>
          </>
        )}
      </div>
    </>
  );
}

/** One entry per distinct passage cited anywhere in the chat. */
export function uniqueSources(citations: Citation[]): { citation: Citation; uses: number }[] {
  const seen = new Map<string, { citation: Citation; uses: number }>();
  for (const c of citations) {
    const k = sourceKey(c);
    const hit = seen.get(k);
    if (hit) hit.uses++;
    else seen.set(k, { citation: c, uses: 1 });
  }
  return [...seen.values()];
}

/** Every source cited in the current chat, grouped by document. Shown when no single source is selected. */
export function SourcesOverview({
  citations,
  colorOf,
  onOpen,
  onClose,
}: {
  citations: Citation[];
  colorOf: (id: string) => string;
  onOpen: (c: Citation) => void;
  onClose: () => void;
}) {
  const sources = uniqueSources(citations);
  const groups: { documentId: string; title: string; deleted: boolean; items: typeof sources }[] = [];
  for (const s of sources) {
    const g = groups.find((x) => x.documentId === s.citation.documentId);
    if (g) g.items.push(s);
    else
      groups.push({
        documentId: s.citation.documentId,
        title: s.citation.documentTitle,
        deleted: !!s.citation.deleted,
        items: [s],
      });
  }
  for (const g of groups) g.items.sort((a, b) => a.citation.page - b.citation.page);

  return (
    <>
      <header className="flex items-center gap-2 border-b border-rule py-2.5 pl-5 pr-3">
        <div className="min-w-0 flex-1">
          <p className="text-[0.95rem] font-semibold text-ink">Sources in this chat</p>
          <p className="text-[0.8rem] text-muted">
            {sources.length} {sources.length === 1 ? "passage" : "passages"} from {groups.length}{" "}
            {groups.length === 1 ? "document" : "documents"}
          </p>
        </div>
        <HideButton onClose={onClose} />
      </header>
      <div className="flex-1 space-y-5 overflow-y-auto px-3 py-4">
        {groups.map((g) => (
          <section key={g.documentId} aria-label={g.title}>
            <h3 className="mb-1.5 flex items-center gap-2 px-2 text-sm font-medium text-ink">
              <span className="size-2.5 shrink-0 rounded-full" style={{ background: colorOf(g.documentId) }} />
              <span className={`min-w-0 truncate ${g.deleted ? "text-danger line-through decoration-danger/50" : ""}`}>
                {g.title}
              </span>
              <span className="ml-auto shrink-0 text-xs font-normal tabular-nums text-muted">{g.items.length}</span>
            </h3>
            <ul className="space-y-0.5">
              {g.items.map(({ citation: c, uses }, i) => (
                <li key={i}>
                  <button
                    type="button"
                    onClick={() => onOpen(c)}
                    className="tap group/row flex w-full items-start gap-3 rounded-lg px-2 py-2 text-left transition-colors hover:bg-mist pointer-coarse:py-3"
                  >
                    <span
                      className={`mt-0.5 shrink-0 rounded-md px-1.5 py-0.5 text-[0.7rem] font-semibold tabular-nums ${
                        c.deleted ? "bg-danger/10 text-danger" : "bg-cite-soft text-cite"
                      }`}
                    >
                      p.{c.page}
                    </span>
                    <span className="min-w-0 flex-1">
                      {c.deleted ? (
                        <span className="text-sm text-danger">Source deleted</span>
                      ) : (
                        <span className="line-clamp-2 text-sm leading-snug text-ink-soft group-hover/row:text-ink">
                          {plainText(c.quote)}
                        </span>
                      )}
                      {uses > 1 && <span className="mt-0.5 block text-xs text-muted">Cited in {uses} places</span>}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </>
  );
}
