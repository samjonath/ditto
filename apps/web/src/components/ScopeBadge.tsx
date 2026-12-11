"use client";

import type { DocumentDTO, QuestionScope } from "@app/shared";
import { useState } from "react";
import { docColors, docInitial } from "@/lib/docColor";

const MAX_DOTS = 3;

/** Small stacked circles next to a question showing which documents it searched; names on hover/focus. */
export function ScopeBadge({ scope, documents }: { scope?: QuestionScope; documents: DocumentDTO[] }) {
  const [below, setBelow] = useState(false);
  if (!scope || scope.documentIds.length === 0) return null;
  const docColor = docColors(documents);
  const items = scope.documentIds.map((id) => ({ id, title: documents.find((d) => d.id === id)?.title ?? null }));
  const extra = items.length - MAX_DOTS;
  const heading = scope.all
    ? `Searched all documents (${items.length})`
    : `Searched ${items.length} ${items.length === 1 ? "document" : "documents"}`;
  const names = items.map((it) => it.title ?? "a deleted document").join(", ");

  return (
    <span
      className="group relative inline-flex shrink-0"
      // Open below when there isn't room above inside the scrolling chat (e.g. the first question).
      onPointerEnter={(e) => setBelow(!roomAbove(e.currentTarget))}
      onFocus={(e) => setBelow(!roomAbove(e.currentTarget))}
    >
      <button
        type="button"
        aria-label={`${heading}: ${names}`}
        className="tap flex items-center justify-center rounded-full p-0.5 transition-transform duration-150 hover:scale-105"
      >
        {items.slice(0, MAX_DOTS).map((it, i) => (
          <span
            key={it.id}
            className={`grid size-6 place-items-center rounded-full text-[0.65rem] font-semibold text-white ring-2 ring-mist ${
              i > 0 ? "-ml-2" : ""
            } ${it.title ? "" : "opacity-50"}`}
            style={{ background: docColor(it.id), zIndex: MAX_DOTS - i }}
          >
            {docInitial(it.title)}
          </span>
        ))}
        {extra > 0 && (
          <span className="-ml-2 grid size-6 place-items-center rounded-full bg-paper text-[0.62rem] font-semibold text-ink-soft ring-2 ring-mist">
            +{extra}
          </span>
        )}
      </button>

      <span
        role="tooltip"
        className={`pointer-events-none absolute right-0 z-20 w-max max-w-[280px] ${
          below ? "top-full mt-2 origin-top-right -translate-y-1" : "bottom-full mb-2 origin-bottom-right translate-y-1"
        } scale-95 rounded-lg bg-ink px-3 py-2.5 text-left text-xs text-white opacity-0 shadow-[0_10px_30px_-10px_rgba(20,43,37,0.5)] transition-[opacity,transform,translate,scale] duration-150 group-hover:translate-y-0 group-hover:scale-100 group-hover:opacity-100 group-focus-within:translate-y-0 group-focus-within:scale-100 group-focus-within:opacity-100`}
      >
        <span className="mb-1.5 block font-medium text-white/70">{heading}</span>
        <span className="flex flex-col gap-1">
          {items.map((it) => (
            <span key={it.id} className="flex items-center gap-2">
              <span className="size-2 shrink-0 rounded-full" style={{ background: docColor(it.id) }} />
              <span className={`truncate ${it.title ? "" : "italic text-white/60"}`}>
                {it.title ?? "Deleted document"}
              </span>
            </span>
          ))}
        </span>
      </span>
    </span>
  );
}

function roomAbove(el: HTMLElement): boolean {
  const tip = el.querySelector<HTMLElement>("[role=tooltip]");
  const scroller = el.closest<HTMLElement>(".overflow-y-auto");
  const top = scroller ? scroller.getBoundingClientRect().top : 0;
  return el.getBoundingClientRect().top - (tip?.offsetHeight ?? 80) - 12 > top;
}
