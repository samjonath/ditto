"use client";

import type { DocumentDTO } from "@app/shared";
import { useEffect, useId, useRef, useState } from "react";
import { IconChevronDown, IconSearch, IconX } from "./icons";

interface Props {
  /** Documents that can be searched (processed). */
  documents: DocumentDTO[];
  /** Selected document ids; empty means all documents. */
  value: string[];
  /** Receives an updater, so quick successive toggles never act on a stale selection. */
  onChange: (update: (ids: string[]) => string[]) => void;
  /** Colour for a document id, shared with the sidebar and the question badges. */
  colorOf: (id: string) => string;
}

type Option = { kind: "all" } | { kind: "doc"; doc: DocumentDTO };

/** Multi-select for which documents a question searches, with the selection shown as removable pills. */
export function ScopePicker({ documents, value, onChange, colorOf }: Props) {
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState("");
  const [active, setActive] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const filterInput = useRef<HTMLInputElement>(null);
  const listId = useId();

  const selected = new Set(value);
  const selectedDocs = value.map((id) => documents.find((d) => d.id === id)).filter((d): d is DocumentDTO => !!d);
  const query = filter.trim().toLowerCase();
  const options: Option[] = [
    ...(query ? [] : [{ kind: "all" } as const]),
    ...documents.filter((d) => d.title.toLowerCase().includes(query)).map((doc) => ({ kind: "doc", doc }) as const),
  ];
  const showFilter = documents.length > 5;

  // Close on outside click.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open]);

  // Focus the filter (or the list) when opening.
  useEffect(() => {
    if (open) (showFilter ? filterInput.current : root.current?.querySelector<HTMLElement>("[role=listbox]"))?.focus();
  }, [open, showFilter]);

  const toggle = (id: string) => onChange((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));
  const choose = (o: Option | undefined) => {
    if (!o) return;
    if (o.kind === "all") onChange(() => []);
    else toggle(o.doc.id);
  };
  const close = () => {
    setOpen(false);
    setFilter("");
    trigger.current?.focus();
  };

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === "ArrowDown") setActive((a) => Math.min(options.length - 1, a + 1));
    else if (e.key === "ArrowUp") setActive((a) => Math.max(0, a - 1));
    else if (e.key === "Enter" || (e.key === " " && e.target !== filterInput.current)) choose(options[active]);
    else if (e.key === "Escape") close();
    else if (e.key === "Tab") setOpen(false);
    else return;
    e.preventDefault();
  }

  const label =
    value.length === 0 ? "All documents" : `${value.length} ${value.length === 1 ? "document" : "documents"}`;

  return (
    <div ref={root} className="pointer-events-auto relative flex flex-wrap items-center gap-1.5">
      <button
        ref={trigger}
        type="button"
        onClick={() => {
          setActive(0);
          setOpen((o) => !o);
        }}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        className={`tap inline-flex h-8 items-center gap-1.5 rounded-full border bg-paper/80 pl-3 pr-2.5 text-[0.8rem] backdrop-blur-sm outline-none transition-[color,border-color,box-shadow] focus-visible:shadow-[0_0_0_3px_rgba(28,107,88,0.18)] ${
          open ? "border-cite text-ink" : "border-rule/80 text-ink-soft hover:border-cite"
        }`}
      >
        <IconSearch className="size-3.5 text-muted" />
        <span className="text-muted">Search in</span>
        <span className="font-medium text-ink">{label}</span>
        <IconChevronDown
          className={`size-3.5 text-muted transition-transform duration-200 ${open ? "rotate-180" : ""}`}
        />
      </button>

      {selectedDocs.map((d) => (
        <span
          key={d.id}
          className="chip-in inline-flex h-8 max-w-[220px] items-center gap-1.5 rounded-full pointer-coarse:h-11 pointer-coarse:pr-0 border border-rule/80 bg-paper/80 pl-2.5 pr-1 text-[0.8rem] text-ink backdrop-blur-sm"
        >
          <span className="size-2 shrink-0 rounded-full" style={{ background: colorOf(d.id) }} aria-hidden />
          <span className="truncate">{d.title}</span>
          <button
            type="button"
            onClick={() => toggle(d.id)}
            aria-label={`Stop searching ${d.title}`}
            className="tap grid size-6 shrink-0 place-items-center rounded-full text-muted transition-colors hover:bg-mist hover:text-ink"
          >
            <IconX className="size-3" />
          </button>
        </span>
      ))}

      {open && (
        <div
          className="pop-in absolute bottom-full left-0 z-30 mb-2 w-[min(340px,calc(100vw-2rem))] overflow-hidden rounded-xl border border-rule bg-paper shadow-[0_16px_40px_-16px_rgba(20,43,37,0.35)]"
          onKeyDown={onKeyDown}
        >
          {showFilter && (
            <div className="border-b border-rule p-2">
              <input
                ref={filterInput}
                value={filter}
                onChange={(e) => {
                  setFilter(e.target.value);
                  setActive(0);
                }}
                placeholder="Find a document"
                aria-label="Find a document"
                aria-controls={listId}
                className="tap h-9 w-full rounded-lg bg-mist/70 px-3 text-sm pointer-coarse:text-base placeholder:text-muted outline-none focus-visible:outline-none focus:bg-mist"
              />
            </div>
          )}
          <div
            id={listId}
            role="listbox"
            aria-multiselectable="true"
            aria-label="Documents to search"
            aria-activedescendant={`${listId}-${active}`}
            tabIndex={-1}
            className="max-h-[280px] overflow-y-auto p-1.5 outline-none focus-visible:outline-none"
          >
            {options.length === 0 && <p className="px-3 py-4 text-sm text-muted">No documents match.</p>}
            {options.map((o, i) => {
              const isAll = o.kind === "all";
              const checked = isAll ? value.length === 0 : selected.has(o.doc.id);
              return (
                <div key={isAll ? "all" : o.doc.id}>
                  <div
                    id={`${listId}-${i}`}
                    role="option"
                    aria-selected={checked}
                    onMouseEnter={() => setActive(i)}
                    onClick={() => choose(o)}
                    className={`flex cursor-pointer items-center gap-3 rounded-lg px-2.5 py-2 text-sm transition-colors pointer-coarse:py-3 ${
                      active === i ? "bg-mist" : ""
                    }`}
                  >
                    <Check checked={checked} round={isAll} />
                    {isAll ? (
                      <span className="flex-1 font-medium text-ink">All documents</span>
                    ) : (
                      <>
                        <span
                          className="size-2 shrink-0 rounded-full"
                          style={{ background: colorOf(o.doc.id) }}
                          aria-hidden
                        />
                        <span className="min-w-0 flex-1 truncate text-ink">{o.doc.title}</span>
                        <span className="shrink-0 text-xs tabular-nums text-muted">
                          {o.doc.current?.pageCount ?? "?"} p
                        </span>
                      </>
                    )}
                  </div>
                  {isAll && documents.length > 0 && <div className="mx-2.5 my-1 h-px bg-rule" />}
                </div>
              );
            })}
          </div>
          <div className="flex items-center justify-between gap-2 border-t border-rule bg-mist/50 px-3 py-2">
            <span className="text-xs text-muted">
              {value.length === 0
                ? `Searching all ${documents.length}`
                : `${value.length} of ${documents.length} selected`}
            </span>
            <div className="flex gap-1">
              {value.length > 0 && (
                <button
                  type="button"
                  onClick={() => onChange(() => [])}
                  className="tap h-7 rounded-md px-2.5 text-xs text-muted hover:bg-paper hover:text-ink"
                >
                  Clear
                </button>
              )}
              <button
                type="button"
                onClick={close}
                className="tap h-7 rounded-md bg-cite px-3 text-xs font-medium text-white hover:bg-cite-strong"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function Check({ checked, round }: { checked: boolean; round: boolean }) {
  return (
    <span
      aria-hidden
      className={`grid size-[18px] shrink-0 place-items-center border transition-colors duration-150 ${
        round ? "rounded-full" : "rounded-[5px]"
      } ${checked ? "border-cite bg-cite text-white" : "border-rule bg-paper"}`}
    >
      <svg
        viewBox="0 0 16 16"
        className={`size-3 transition-[opacity,transform] duration-150 ${checked ? "scale-100 opacity-100" : "scale-50 opacity-0"}`}
        fill="none"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="m3.5 8.5 3 3 6-7" />
      </svg>
    </span>
  );
}
