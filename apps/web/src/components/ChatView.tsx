"use client";

import type { MessageDTO } from "@app/shared";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ApiError, api, ask } from "@/lib/api";
import { AssistantMessage, StreamingAnswer } from "./Answer";
import { useWorkspace } from "./Workspace";

const STAGE_LABEL = {
  rewriting: "Reading the conversation…",
  searching: "Searching your documents…",
  answering: "Writing the answer…",
} as const;

interface Props {
  chatId: string | null;
  initialQuestion?: string;
  initialScope?: string;
}

export function ChatView({ chatId: initialChatId, initialQuestion, initialScope }: Props) {
  const { documents, refreshChats } = useWorkspace();
  const [chatId, setChatId] = useState(initialChatId);
  const [messages, setMessages] = useState<MessageDTO[]>([]);
  const [loading, setLoading] = useState(!!initialChatId);
  const [notFound, setNotFound] = useState(false);
  const [input, setInput] = useState("");
  const [scope, setScope] = useState<string>(initialScope ?? "");
  const [stage, setStage] = useState<keyof typeof STAGE_LABEL | null>(null);
  const [streamText, setStreamText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const autoAsked = useRef(false);

  const ready = documents.filter((d) => d.current);

  useEffect(() => {
    if (!initialChatId) return;
    api
      .chat(initialChatId)
      .then(({ messages }) => setMessages(messages))
      .catch((err) => err instanceof ApiError && err.status === 404 && setNotFound(true))
      .finally(() => setLoading(false));
  }, [initialChatId]);

  useEffect(() => () => abortRef.current?.abort(), []);

  useEffect(() => {
    bottom.current?.scrollIntoView({ block: "end" });
  }, [messages.length, streamText, stage]);

  async function send(question: string) {
    const content = question.trim();
    if (!content || busy) return;
    setBusy(true);
    setError(null);
    setInput("");
    setStreamText("");
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      let id = chatId;
      if (!id) {
        id = (await api.createChat()).chat.id;
        setChatId(id);
        window.history.replaceState(null, "", `/chat/${id}`);
      }
      for await (const ev of ask(id, content, scope ? [scope] : undefined, controller.signal)) {
        if (ev.type === "user_message") setMessages((m) => [...m, ev.message]);
        else if (ev.type === "stage") setStage(ev.stage);
        else if (ev.type === "delta") setStreamText((t) => t + ev.text);
        else if (ev.type === "done") setMessages((m) => [...m, ev.message]);
        else if (ev.type === "error") setError(ev.message);
      }
      void refreshChats();
    } catch (err) {
      if (!controller.signal.aborted) {
        setError(err instanceof ApiError ? err.message : "The connection dropped. Try asking again.");
        setInput(content);
      }
    } finally {
      setBusy(false);
      setStage(null);
      setStreamText("");
    }
  }

  // Questions started from a document page (?q=...) are asked once on arrival.
  useEffect(() => {
    if (initialQuestion && !autoAsked.current && !initialChatId) {
      autoAsked.current = true;
      void send(initialQuestion);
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

  const suggestions = ready.flatMap((d) => d.current!.suggestedQuestions.slice(0, 2).map((q) => ({ q, d }))).slice(0, 4);
  const empty = !loading && messages.length === 0 && !busy;

  return (
    <div className="flex h-full flex-col">
      <div className="flex-1 overflow-y-auto">
        <div className="mx-auto max-w-[720px] px-5 py-8">
          {empty && (
            <div className="pt-6 sm:pt-14">
              <h1 className="font-serif text-[1.75rem] leading-snug text-ink">What do you need to know?</h1>
              {ready.length === 0 ? (
                <p className="mt-3 max-w-[60ch] leading-relaxed text-muted">
                  {documents.length
                    ? "Your documents are still being processed. You can ask questions as soon as one shows as ready."
                    : "Upload a document from the sidebar first. Answers come only from your documents, with the passage they rely on."}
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
                              setScope(d.id);
                              void send(q);
                            }}
                            className="w-full rounded-md border border-rule bg-paper px-4 py-3 text-left hover:border-cite"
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
                <div key={m.id} className="flex justify-end">
                  <p className="max-w-[85%] whitespace-pre-wrap rounded-lg bg-ink px-4 py-2.5 text-[0.95rem] leading-relaxed text-paper">
                    {m.content}
                  </p>
                </div>
              ) : (
                <AssistantMessage key={m.id} message={m} />
              ),
            )}
            {busy && (
              <div aria-live="polite">
                {streamText ? (
                  <StreamingAnswer text={streamText} />
                ) : (
                  <p className="text-sm text-muted">{stage ? STAGE_LABEL[stage] : "Starting…"}</p>
                )}
              </div>
            )}
            {error && (
              <p role="alert" className="rounded-md border border-danger/30 bg-paper px-4 py-3 text-sm text-danger">
                {error}
              </p>
            )}
          </div>
          <div ref={bottom} />
        </div>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void send(input);
        }}
        className="border-t border-rule bg-paper"
      >
        <div className="mx-auto max-w-[720px] px-5 py-3">
          <div className="flex items-end gap-2">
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
              placeholder={ready.length ? "Ask about your documents" : "Upload a document to start asking"}
              aria-label="Your question"
              disabled={ready.length === 0}
              className="min-h-[44px] flex-1 resize-none rounded-md border border-rule bg-paper px-3 py-2.5 text-[0.95rem] leading-relaxed focus:border-cite focus:outline-none disabled:bg-mist"
            />
            <button
              type="submit"
              disabled={busy || !input.trim() || ready.length === 0}
              className="h-[44px] rounded-md bg-ink px-4 text-sm font-medium text-paper hover:bg-ink-soft disabled:opacity-50"
            >
              {busy ? "Answering" : "Ask"}
            </button>
          </div>
          {ready.length > 0 && (
            <label className="mt-2 flex items-center gap-2 text-xs text-muted">
              Search in
              <select
                value={scope}
                onChange={(e) => setScope(e.target.value)}
                className="max-w-[60%] truncate rounded border border-rule bg-paper px-1.5 py-0.5 text-xs text-ink-soft"
              >
                <option value="">All documents</option>
                {ready.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.title}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
      </form>
    </div>
  );
}
