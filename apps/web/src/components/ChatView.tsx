"use client";

import type { AssistantPayload, MessageDTO } from "@app/shared";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { ApiError, api } from "@/lib/api";
import { AssistantMessage, StreamingAnswer } from "./Answer";
import { mergeMessages, useChatStreams } from "./ChatStreams";
import { IconArrowUp } from "./icons";
import { ScopeBadge } from "./ScopeBadge";
import { ScopePicker } from "./ScopePicker";
import { docColors } from "@/lib/docColor";
import { useWorkspace } from "./Workspace";

const STAGE_LABEL = {
  rewriting: "Reading the conversation…",
  searching: "Searching your documents…",
  answering: "Writing the answer…",
} as const;

/** Below the sm breakpoint the question box is too narrow for the longer hints, which would wrap and be cut off. */
const NARROW = "(max-width: 639.98px)";
function useNarrow(): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const mq = window.matchMedia(NARROW);
      mq.addEventListener("change", onChange);
      return () => mq.removeEventListener("change", onChange);
    },
    () => window.matchMedia(NARROW).matches,
    () => false,
  );
}

/** The question box's hint. Short forms on phones: the scope pills above the box name the documents. */
function composerHint(readyCount: number, selected: string[], titleOf: (id: string) => string | undefined, narrow: boolean) {
  if (readyCount === 0) return narrow ? "Upload a document first" : "Upload a document to start asking";
  if (selected.length === 1) return narrow ? "Ask about this document" : `Ask about ${titleOf(selected[0]) ?? "this document"}`;
  if (selected.length > 1) return narrow ? `Ask about ${selected.length} documents` : `Ask about these ${selected.length} documents`;
  return "Ask about your documents";
}

interface Props {
  chatId: string | null;
  initialQuestion?: string;
  initialScope?: string;
}

export function ChatView({ chatId: initialChatId, initialQuestion, initialScope }: Props) {
  const { documents, refreshChats, setChatSources } = useWorkspace();
  const { streams, startAsk } = useChatStreams();
  const router = useRouter();
  const chatId = initialChatId;
  // The answer stream lives in the workspace, so it survives leaving and reopening this chat.
  const stream = chatId ? streams[chatId] : undefined;
  const [serverMessages, setServerMessages] = useState<MessageDTO[]>([]);
  const messages = useMemo(() => mergeMessages(serverMessages, stream?.messages ?? []), [serverMessages, stream?.messages]);
  // Every citation in this chat, for the "Sources" panel in the top bar.
  useEffect(() => {
    setChatSources(
      messages.flatMap((m) => (m.role === "assistant" ? ((m.payload as AssistantPayload).citations ?? []) : [])),
    );
  }, [messages, setChatSources]);
  const [loading, setLoading] = useState(!!initialChatId);
  const [notFound, setNotFound] = useState(false);
  const [input, setInput] = useState("");
  // Documents to search; empty means all of them. A chat reopened mid-answer keeps that answer's scope.
  const [scope, setScope] = useState<string[]>(() =>
    initialScope ? [initialScope] : initialChatId ? (streams[initialChatId]?.documentIds ?? []) : [],
  );
  const [creating, setCreating] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const busy = creating || !!stream?.running;
  const stage = stream?.running ? stream.stage : null;
  const streamText = stream?.running ? stream.text : "";
  const error = localError ?? stream?.error ?? null;
  const bottom = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const composer = useRef<HTMLFormElement>(null);
  const [composerHeight, setComposerHeight] = useState(160);
  const autoAsked = useRef(false);
  const narrow = useNarrow();

  const ready = documents.filter((d) => d.current);
  // Ignore selections whose document is gone or not ready.
  const selected = scope.filter((id) => ready.some((d) => d.id === id));

  useEffect(() => {
    if (!initialChatId) return;
    api
      .chat(initialChatId)
      .then(({ messages }) => {
        setServerMessages(messages);
        // Continue a conversation with the scope of its last question.
        const last = [...messages].reverse().find((m) => m.role === "user");
        const prev = last && "scope" in last.payload ? last.payload.scope : undefined;
        if (prev && !prev.all) setScope(prev.documentIds);
      })
      .catch((err) => err instanceof ApiError && err.status === 404 && setNotFound(true))
      .finally(() => setLoading(false));
  }, [initialChatId]);

  // A question the server never received goes back into the composer.
  // (State adjusted during render, per the React docs, rather than in an effect.)
  const unsaved = stream && !stream.running && stream.error && !stream.saved ? stream.question : null;
  const [restored, setRestored] = useState<string | null>(null);
  if (unsaved && unsaved !== restored) {
    setRestored(unsaved);
    if (!input) setInput(unsaved);
  }

  // The composer overlays the conversation; keep a spacer as tall as it (it grows with the textarea).
  useEffect(() => {
    const el = composer.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => entry && setComposerHeight(entry.contentRect.height));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    bottom.current?.scrollIntoView({ block: "end" });
  }, [messages.length, streamText, stage]);

  // Keep the end of the conversation in sight while the reader is there: when the view gets shorter (a phone
  // keyboard opening) or the content or composer grows after the first scroll (the scope picker appears once the
  // documents load). Scrolling up opts out until they come back down. The empty home screen stays at its top.
  const hasMessages = useRef(false);
  useEffect(() => {
    hasMessages.current = messages.length > 0;
  }, [messages.length]);
  useEffect(() => {
    const el = scroller.current;
    const content = el?.firstElementChild;
    if (!el || !content) return;
    let atEnd = true;
    const onScroll = () => {
      atEnd = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    };
    const ro = new ResizeObserver(() => {
      if (atEnd && hasMessages.current) el.scrollTop = el.scrollHeight;
    });
    el.addEventListener("scroll", onScroll, { passive: true });
    ro.observe(el);
    ro.observe(content);
    return () => {
      el.removeEventListener("scroll", onScroll);
      ro.disconnect();
    };
  }, []);

  /** Asks in this chat (creating it first if needed). `documentIds` overrides the selected scope. */
  async function send(question: string, documentIds: string[] = selected) {
    const content = question.trim();
    if (!content || busy) return;
    setLocalError(null);
    if (!chatId) {
      setCreating(true);
      let id: string;
      try {
        id = (await api.createChat()).chat.id;
      } catch (err) {
        setCreating(false);
        setLocalError(err instanceof ApiError ? err.message : "Couldn't reach the server. Try asking again.");
        return;
      }
      setInput("");
      startAsk(id, content, documentIds);
      void refreshChats().catch(() => {});
      // Open the chat's own page. Its view picks the running answer up from the stream store.
      // (Rewriting the URL in place used to re-key this view, which dropped the question and its scope.)
      router.replace(`/chat/${id}`);
      return;
    }
    setInput("");
    startAsk(chatId, content, documentIds);
  }

  // Questions started from a document page (?q=...) are asked once on arrival.
  useEffect(() => {
    if (initialQuestion && !autoAsked.current && !initialChatId) {
      autoAsked.current = true;
      // Pass the scope explicitly: the document list may not have loaded yet on arrival.
      void send(initialQuestion, initialScope ? [initialScope] : []);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialQuestion]);

  if (notFound) {
    return (
      <div className="p-8 text-muted">
        This conversation doesn&rsquo;t exist or was deleted.{" "}
        <Link href="/" className="text-cite underline">
          Ask a new question
        </Link>
      </div>
    );
  }

  const suggestions = ready
    .flatMap((d) => d.current!.suggestedQuestions.slice(0, 2).map((q) => ({ q, d })))
    .slice(0, 4);
  const empty = !loading && messages.length === 0 && !busy;

  return (
    <div className="relative h-full">
      <div ref={scroller} className="h-full overflow-y-auto overscroll-contain">
        <div className="mx-auto max-w-[720px] px-5 py-8">
          {empty && (
            <div className="pt-6 sm:pt-14">
              <h1 className="font-serif text-[2rem] leading-snug tracking-[-0.01em] text-ink">
                What do you need to know?
              </h1>
              {ready.length === 0 ? (
                <p className="mt-3 max-w-[60ch] leading-relaxed text-muted">
                  {documents.length
                    ? "Your documents are still being processed. You can ask questions as soon as one shows as ready."
                    : "Upload a document with the Upload button in the sidebar, or drop a file there. Answers come only from your documents, with the passage they rely on."}
                </p>
              ) : (
                <>
                  <p className="mt-3 max-w-[60ch] leading-relaxed text-muted">
                    Answers come only from your {ready.length === 1 ? "document" : `${ready.length} documents`}. Each
                    claim links to the passage it relies on, and if the documents don&rsquo;t say, you&rsquo;ll be told.
                  </p>
                  {suggestions.length > 0 && (
                    <ul className="mt-8 space-y-2">
                      {suggestions.map(({ q, d }) => (
                        <li key={d.id + q}>
                          <button
                            onClick={() => {
                              setScope([d.id]);
                              void send(q, [d.id]);
                            }}
                            className="tap w-full rounded-xl border border-rule bg-paper px-4 py-3 text-left transition-colors hover:border-cite hover:bg-cite-soft/40"
                          >
                            <span className="block text-[0.95rem] text-ink">{q}</span>
                            <span className="mt-0.5 block text-xs text-muted">From {d.title}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </>
              )}
            </div>
          )}

          <div className="space-y-8">
            {messages.map((m) =>
              m.role === "user" ? (
                <div key={m.id} className="flex items-end justify-end gap-2">
                  <ScopeBadge scope={"scope" in m.payload ? m.payload.scope : undefined} documents={documents} />
                  <p className="max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-md bg-cite-soft px-4 py-2.5 text-[0.95rem] leading-relaxed text-ink">
                    {m.content}
                  </p>
                </div>
              ) : (
                <AssistantMessage key={m.id} message={m} />
              ),
            )}
            {stream?.running && !stream.saved && stream.question && (
              <div className="flex items-end justify-end gap-2">
                <p className="max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-md bg-cite-soft px-4 py-2.5 text-[0.95rem] leading-relaxed text-ink">
                  {stream.question}
                </p>
              </div>
            )}
            {busy && (
              <div aria-live="polite">
                {streamText ? (
                  <StreamingAnswer text={streamText} />
                ) : (
                  <p className="flex items-center gap-2 text-sm text-muted">
                    <span className="size-1.5 animate-pulse rounded-full bg-cite" aria-hidden />
                    {stage ? STAGE_LABEL[stage] : "Starting…"}
                  </p>
                )}
              </div>
            )}
            {error && (
              <p role="alert" className="rounded-md border border-danger/30 bg-paper px-4 py-3 text-sm text-danger">
                {error}
              </p>
            )}
          </div>
          {/* Room for the composer, which floats over the end of the conversation. */}
          <div style={{ height: composerHeight }} aria-hidden />
          <div ref={bottom} />
        </div>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void send(input);
        }}
        ref={composer}
        className="pointer-events-none absolute inset-x-0 bottom-0 z-20"
      >
        {/* Transparent band: the conversation fades out behind the scope picker instead of being cut off. */}
        <div className="bg-linear-to-b from-mist/0 to-mist px-4 pt-8 pb-2 sm:px-5">
          <div className="mx-auto max-w-[720px]">
            {ready.length > 0 && <ScopePicker documents={ready} value={selected} onChange={setScope} colorOf={docColors(documents)} />}
          </div>
        </div>
        {/* Solid area: the input and the hint below it. */}
        <div className="pointer-events-auto bg-mist px-4 pb-4 sm:px-5">
          <div className="mx-auto max-w-[720px]">
            <div className="flex items-end gap-2 rounded-2xl border border-rule bg-paper p-1.5 pl-4 shadow-[0_1px_2px_rgba(20,43,37,0.06)] transition-[border-color,box-shadow] focus-within:border-cite focus-within:shadow-[0_0_0_3px_rgba(28,107,88,0.14)]">
              <textarea
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    void send(input);
                  }
                }}
                rows={Math.min(6, Math.max(1, input.split("\n").length))}
                maxLength={2000}
                placeholder={composerHint(ready.length, selected, (id) => ready.find((d) => d.id === id)?.title, narrow)}
                aria-label="Your question"
                disabled={ready.length === 0}
                className="min-h-[40px] flex-1 resize-none bg-transparent py-2 text-[0.97rem] leading-relaxed pointer-coarse:min-h-11 pointer-coarse:text-base placeholder:text-muted outline-none focus-visible:outline-none disabled:cursor-not-allowed"
              />
              <button
                type="submit"
                disabled={busy || !input.trim() || ready.length === 0}
                className="tap inline-flex h-10 items-center gap-1.5 rounded-xl bg-cite px-4 text-sm font-medium text-white hover:bg-cite-strong disabled:bg-rule disabled:text-muted"
              >
                {busy ? "Answering" : "Ask"}
                {!busy && <IconArrowUp className="size-4" />}
              </button>
            </div>
            <p className="mt-1.5 hidden px-1 text-[0.72rem] text-muted sm:block">
              Answers come only from your documents. Enter to send, Shift+Enter for a new line.
            </p>
          </div>
        </div>
      </form>
    </div>
  );
}
