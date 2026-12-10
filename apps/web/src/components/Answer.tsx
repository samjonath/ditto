"use client";

import type { AssistantPayload, Citation, MessageDTO, Passage } from "@app/shared";
import { useState } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { withCitationLinks } from "@/lib/citations";
import { plainText } from "@/lib/plain";
import { useWorkspace } from "./Workspace";

function citationComponents(citations: Citation[], open: (c: Citation) => void): Components {
  return {
    a({ href, children }) {
      const m = href?.match(/^#cite-(\d+)$/);
      const c = m ? citations[Number(m[1])] : undefined;
      if (c) {
        return (
          <button
            type="button"
            onClick={() => open(c)}
            title={c.deleted ? `Source deleted: ${c.documentTitle}` : `${c.documentTitle}, page ${c.page}`}
            aria-label={c.deleted ? `Citation ${c.n}, source deleted` : `Citation ${c.n}: ${c.documentTitle}, page ${c.page}`}
            className={`mx-[1px] inline-flex h-[1.2rem] min-w-[1.2rem] -translate-y-[0.3em] items-center justify-center rounded-[5px] px-1 font-sans text-[0.68rem] font-semibold leading-none ${
              c.deleted
                ? "bg-danger/10 text-danger line-through decoration-1 hover:bg-danger hover:text-white"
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

function SourcesList({ citations }: { citations: Citation[] }) {
  const { openSource } = useWorkspace();
  if (!citations.length) return null;
  return (
    <ol className="mt-4 space-y-1 border-t border-rule pt-3 text-sm">
      {citations.map((c) => (
        <li key={c.n} className="flex gap-2">
          <span className={`w-5 shrink-0 text-right font-semibold ${c.deleted ? "text-danger" : "text-cite"}`}>{c.n}</span>
          <button
            type="button"
            onClick={() => openSource(c)}
            className="min-w-0 text-left text-ink-soft hover:text-ink"
          >
            <span className={`font-medium ${c.deleted ? "line-through decoration-danger/50" : ""}`}>{c.documentTitle}</span>
            , page {c.page}
            {c.deleted ? (
              <span className="ml-2 inline-flex items-center rounded-full bg-danger/10 px-2 py-px text-[0.72rem] font-medium text-danger">
                Source deleted
              </span>
            ) : (
              <span className="block truncate text-muted">&ldquo;{plainText(c.quote)}&rdquo;</span>
            )}
          </button>
        </li>
      ))}
    </ol>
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
        className="text-sm text-cite underline underline-offset-2"
      >
        {open ? "Hide" : "Show"} the closest passages that were found
      </button>
      {open && (
        <ul className="mt-3 space-y-3">
          {passages.map((p, i) => (
            <li key={i} className="rounded-lg border border-rule bg-paper p-3">
              <button
                type="button"
                className="text-left text-sm font-medium text-ink hover:underline"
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
                {p.documentTitle}, {p.pageEnd > p.pageStart ? `pages ${p.pageStart}–${p.pageEnd}` : `page ${p.pageStart}`}
              </button>
              <p className="mt-1 line-clamp-4 font-serif text-[0.95rem] leading-relaxed text-ink-soft">{plainText(p.text)}</p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function AssistantMessage({ message }: { message: MessageDTO }) {
  const { openSource } = useWorkspace();
  const payload = message.payload as AssistantPayload;

  if (payload.status === "redacted") {
    return <p className="text-sm italic text-muted">{message.content}</p>;
  }
  if (payload.status === "not_found") {
    return (
      <div className="rounded-lg border border-dashed border-warn/50 bg-warn-soft px-4 py-3.5">
        <p className="font-medium text-warn">Not found in your documents</p>
        <p className="mt-1 text-[0.95rem] leading-relaxed text-ink-soft">
          {message.content === "I couldn't find this in your documents."
            ? "None of your documents clearly answer this, so no answer was given rather than a guess. Try rephrasing, or check that the right document is uploaded."
            : message.content}
        </p>
        <ClosestPassages passages={payload.closest ?? []} />
      </div>
    );
  }
  if (payload.status === "error") {
    return <p className="text-[0.95rem] text-ink-soft">{message.content}</p>;
  }

  const citations = payload.citations ?? [];
  return (
    <div>
      <div className="prose-answer">
        <ReactMarkdown remarkPlugins={[remarkGfm]} components={citationComponents(citations, openSource)}>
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
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={citationComponents([], () => {})}>
        {text}
      </ReactMarkdown>
    </div>
  );
}
