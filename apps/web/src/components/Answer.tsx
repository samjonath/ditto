"use client";

import type { AssistantPayload, Citation, MessageDTO, Passage } from "@app/shared";
import { useRef, useState } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { sourceKey, withCitationLinks } from "@/lib/citations";
import { docColors } from "@/lib/docColor";
import { untrustedMarkdown } from "@/lib/markdown";
import { plainText } from "@/lib/plain";
import { FadeRow } from "./FadeRow";
import { IconChevronDown, IconFile, IconSearch } from "./icons";
import { useWorkspace } from "./Workspace";

function citationComponents(citations: Citation[], open: (c: Citation) => void, active: string | null): Components {
  return {
    ...untrustedMarkdown,
    a({ href, children }) {
      const m = href?.match(/^#cite-(\d+)$/);
      const c = m ? citations[Number(m[1])] : undefined;
      if (c) {
        return (
          <button
            type="button"
            onClick={() => open(c)}
            data-source={sourceKey(c)}
            data-inline="true"
            aria-current={sourceKey(c) === active ? "true" : undefined}
            title={c.deleted ? `Source deleted: ${c.documentTitle}` : `${c.documentTitle}, page ${c.page}`}
            aria-label={
              c.deleted ? `Citation ${c.n}, source deleted` : `Citation ${c.n}: ${c.documentTitle}, page ${c.page}`
            }
            className={`tap-hit mx-[1px] inline-flex h-[1.2rem] min-w-[1.2rem] -translate-y-[0.3em] items-center justify-center rounded-[5px] px-1 font-sans text-[0.68rem] font-semibold leading-none ${
              c.deleted
                ? "bg-danger/10 text-danger line-through decoration-1 hover:bg-danger hover:text-white"
                : sourceKey(c) === active
                  ? "bg-cite text-white ring-2 ring-cite/30"
                  : "bg-cite-soft text-cite hover:bg-cite hover:text-white"
            }`}
          >
            {children}
          </button>
        );
      }
      // Links inside answers come from document text: never navigate the app.
      return <span className="underline decoration-dotted">{children}</span>;
    },
  };
}

/** Above this many sources the list starts collapsed to a per-document summary. */
const COLLAPSE_AFTER = 3;

function SourcesList({ citations }: { citations: Citation[] }) {
  const { openSource, documents, activeSource } = useWorkspace();
  // Until the reader toggles it, the default follows the count (citations arrive while the answer streams).
  const [toggled, setOpen] = useState<boolean | null>(null);
  const open = toggled ?? citations.length <= COLLAPSE_AFTER;
  const box = useRef<HTMLDivElement>(null);
  const toggle = () => {
    setOpen(!open);
    // Once expanded, bring the list into view (the composer overlays the bottom of the chat).
    if (!open) setTimeout(() => box.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }), 320);
  };
  if (!citations.length) return null;

  const colorOf = docColors(documents);
  const groups: { documentId: string; title: string; deleted: boolean; items: Citation[] }[] = [];
  for (const c of citations) {
    const g = groups.find((x) => x.documentId === c.documentId);
    if (g) g.items.push(c);
    else groups.push({ documentId: c.documentId, title: c.documentTitle, deleted: !!c.deleted, items: [c] });
  }
  const collapsible = citations.length > COLLAPSE_AFTER;
  const summary = `${citations.length} ${citations.length === 1 ? "source" : "sources"}${
    groups.length > 1 ? ` from ${groups.length} documents` : ""
  }`;

  return (
    <div ref={box} className="mt-5 scroll-mb-44 border-t border-rule pt-3">
      {collapsible && (
        <button
          type="button"
          onClick={toggle}
          aria-expanded={open}
          className="tap group flex w-full items-center gap-3 rounded-lg px-2 py-1.5 text-left text-sm transition-colors hover:bg-paper"
        >
          <span className="shrink-0 whitespace-nowrap font-medium text-ink">{summary}</span>
          {!open && (
            <FadeRow className="flex-1 gap-1.5">
              {groups.map((g) => (
                <span
                  key={g.documentId}
                  className="inline-flex max-w-[220px] shrink-0 items-center gap-1.5 rounded-full border border-rule bg-paper px-2 py-0.5 text-xs text-ink-soft"
                >
                  <span className="size-2 shrink-0 rounded-full" style={{ background: colorOf(g.documentId) }} />
                  <span className={`truncate ${g.deleted ? "line-through" : ""}`}>{g.title}</span>
                  <span className="tabular-nums text-muted">{g.items.length}</span>
                </span>
              ))}
            </FadeRow>
          )}
          <span className="ml-auto inline-flex shrink-0 items-center gap-1 self-center text-xs text-cite">
            {open ? "Hide" : "Show"}
            <IconChevronDown className={`size-3.5 transition-transform duration-200 ${open ? "rotate-180" : ""}`} />
          </span>
        </button>
      )}

      <div
        className={`grid transition-[grid-template-rows,opacity] duration-300 ease-out motion-reduce:transition-none ${
          open ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"
        }`}
        inert={!open}
      >
        <div className="min-h-0 overflow-hidden">
          <div className={`space-y-3 ${collapsible ? "pt-2" : ""}`}>
            {groups.map((g) => (
              <section key={g.documentId} aria-label={`Sources from ${g.title}`}>
                <h4 className="mb-1 flex items-center gap-2 px-2 text-[0.8rem] font-medium text-ink">
                  <span className="size-2 shrink-0 rounded-full" style={{ background: colorOf(g.documentId) }} />
                  <span className={`truncate ${g.deleted ? "text-danger line-through decoration-danger/50" : ""}`}>
                    {g.title}
                  </span>
                  {g.deleted && (
                    <span className="rounded-full bg-danger/10 px-2 py-px text-[0.7rem] font-medium text-danger">
                      Source deleted
                    </span>
                  )}
                </h4>
                <ol
                  className="space-y-0.5 border-l-2 pl-1.5 ml-[11px]"
                  style={{ borderColor: `${colorOf(g.documentId)}40` }}
                >
                  {g.items.map((c) => (
                    <li key={c.n}>
                      <button
                        type="button"
                        onClick={() => openSource(c)}
                        data-source={sourceKey(c)}
                        aria-current={sourceKey(c) === activeSource ? "true" : undefined}
                        aria-label={`Open source ${c.n}: ${c.documentTitle}, page ${c.page}`}
                        className={`group/row flex w-full items-start gap-2.5 rounded-lg px-2 py-1.5 text-left text-sm transition-colors hover:bg-paper pointer-coarse:py-2.5 ${
                          sourceKey(c) === activeSource ? "bg-paper ring-1 ring-cite/40" : ""
                        }`}
                      >
                        <span
                          className={`mt-px inline-flex h-[1.15rem] min-w-[1.15rem] shrink-0 items-center justify-center rounded-[5px] px-1 text-[0.68rem] font-semibold transition-colors ${
                            c.deleted
                              ? "bg-danger/10 text-danger group-hover/row:bg-danger group-hover/row:text-white"
                              : "bg-cite-soft text-cite group-hover/row:bg-cite group-hover/row:text-white"
                          }`}
                        >
                          {c.n}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="text-xs text-muted">Page {c.page}</span>
                          {!c.deleted && (
                            <span className="block truncate text-ink-soft group-hover/row:text-ink">
                              &ldquo;{plainText(c.quote)}&rdquo;
                            </span>
                          )}
                        </span>
                        <span className="mt-0.5 shrink-0 text-xs text-cite opacity-0 transition-opacity group-hover/row:opacity-100 group-focus-visible/row:opacity-100">
                          View
                        </span>
                      </button>
                    </li>
                  ))}
                </ol>
              </section>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function ClosestPassages({ passages }: { passages: Passage[] }) {
  const { openSource } = useWorkspace();
  const [open, setOpen] = useState(false);
  if (!passages.length) return null;
  return (
    <div className="mt-3">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className="tap text-sm text-cite underline underline-offset-2"
      >
        {open ? "Hide" : "Show"} the closest passages that were found
      </button>
      {open && (
        <ul className="mt-3 space-y-3">
          {passages.map((p, i) => (
            <li key={i} className="rounded-lg border border-rule bg-paper p-3">
              <button
                type="button"
                className="tap text-left text-sm font-medium text-ink hover:underline"
                onClick={() =>
                  openSource({
                    n: i + 1,
                    documentId: p.documentId,
                    versionId: p.versionId,
                    documentTitle: p.documentTitle,
                    page: p.pageStart,
                    quote: p.text.replace(/…$/, "").slice(0, 300),
                  })
                }
              >
                {p.documentTitle},{" "}
                {p.pageEnd > p.pageStart ? `pages ${p.pageStart}–${p.pageEnd}` : `page ${p.pageStart}`}
              </button>
              <p className="mt-1 line-clamp-4 font-serif text-[0.95rem] leading-relaxed text-ink-soft">
                {plainText(p.text)}
              </p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * How the question was read: the rewritten follow-up that was actually searched, and whether the
 * documents were read in full. Makes a wrong reading of "this" visible instead of silent.
 */
function SearchNote({ payload }: { payload: AssistantPayload }) {
  if (!payload.searchedFor && !payload.readWhole) return null;
  return (
    <p className="mb-2.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
      {payload.searchedFor && (
        <span className="inline-flex min-w-0 items-start gap-1.5" title="Your follow-up, rewritten to stand on its own">
          <IconSearch className="mt-px size-3.5 shrink-0" />
          <span className="line-clamp-2">
            Searched for <span className="text-ink-soft">&ldquo;{payload.searchedFor}&rdquo;</span>
          </span>
        </span>
      )}
      {payload.readWhole && (
        <span
          className="inline-flex items-center gap-1 rounded-full bg-cite-soft px-2 py-0.5 text-cite"
          title="These documents are short, so the whole text was read, not just the most relevant passages"
        >
          <IconFile className="size-3" />
          Read in full
        </span>
      )}
    </p>
  );
}

export function AssistantMessage({ message }: { message: MessageDTO }) {
  const { openSource, activeSource } = useWorkspace();
  const payload = message.payload as AssistantPayload;

  if (payload.status === "redacted") {
    return <p className="text-sm italic text-muted">{message.content}</p>;
  }
  if (payload.status === "not_found") {
    return (
      <div>
        <SearchNote payload={payload} />
        <div className="rounded-lg border border-dashed border-warn/50 bg-warn-soft px-4 py-3.5">
          <p className="font-medium text-warn">Not found in your documents</p>
          <p className="mt-1 text-[0.95rem] leading-relaxed text-ink-soft">
            {message.content === "I couldn't find this in your documents."
              ? "None of your documents clearly answer this, so no answer was given rather than a guess. Try rephrasing, or check that the right document is uploaded."
              : message.content}
          </p>
          <ClosestPassages passages={payload.closest ?? []} />
        </div>
      </div>
    );
  }
  if (payload.status === "error") {
    return <p className="text-[0.95rem] text-ink-soft">{message.content}</p>;
  }

  const citations = payload.citations ?? [];
  return (
    <div>
      <SearchNote payload={payload} />
      <div className="prose-answer">
        <ReactMarkdown remarkPlugins={[remarkGfm]} components={citationComponents(citations, openSource, activeSource)}>
          {withCitationLinks(payload)}
        </ReactMarkdown>
      </div>
      {citations.length === 0 && (
        <p className="mt-3 text-sm text-warn">
          This answer doesn&rsquo;t cite a specific passage. Check the documents before relying on it.
        </p>
      )}
      <SourcesList citations={citations} />
    </div>
  );
}

/** Text streaming in before citations are attached. */
export function StreamingAnswer({ text }: { text: string }) {
  return (
    <div className="prose-answer">
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={citationComponents([], () => {}, null)}>
        {text}
      </ReactMarkdown>
    </div>
  );
}
