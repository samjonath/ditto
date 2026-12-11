"use client";

import type { MessageDTO } from "@app/shared";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { ApiError, ask } from "@/lib/api";

export type AnswerStage = "rewriting" | "searching" | "answering";

/** The answer stream of one chat. Lives above the chat view, so leaving the chat doesn't stop it. */
export interface ChatStream {
  /** Messages received over the stream this session (questions and finished answers), oldest first. */
  messages: MessageDTO[];
  running: boolean;
  /** The question being answered, or the last one asked. */
  question: string | null;
  /** True once the server has saved the question (its user_message event arrived). */
  saved: boolean;
  /** Documents the question searches; empty means all. */
  documentIds: string[];
  stage: AnswerStage | null;
  text: string;
  error: string | null;
}

interface ChatStreamsValue {
  streams: Readonly<Record<string, ChatStream>>;
  /** Starts answering a question in a chat. Ignored if that chat is already answering. */
  startAsk: (chatId: string, content: string, documentIds: string[]) => void;
}

const EMPTY: ChatStream = {
  messages: [],
  running: false,
  question: null,
  saved: false,
  documentIds: [],
  stage: null,
  text: "",
  error: null,
};

const Ctx = createContext<ChatStreamsValue | null>(null);

export function useChatStreams(): ChatStreamsValue {
  const v = useContext(Ctx);
  if (!v) throw new Error("useChatStreams outside <ChatStreamsProvider>");
  return v;
}

/** Server messages plus streamed ones, without duplicates, in conversation order. */
export function mergeMessages(server: MessageDTO[], streamed: MessageDTO[]): MessageDTO[] {
  if (!streamed.length) return server;
  const seen = new Set(server.map((m) => m.id));
  const merged = [...server, ...streamed.filter((m) => !seen.has(m.id))];
  // Same order as the API: by time, and a question before its answer.
  return merged.sort((a, b) => a.createdAt.localeCompare(b.createdAt) || (a.role === b.role ? 0 : a.role === "user" ? -1 : 1));
}

export function ChatStreamsProvider({
  refreshChats,
  children,
}: {
  refreshChats: () => Promise<void>;
  children: React.ReactNode;
}) {
  const [streams, setStreams] = useState<Record<string, ChatStream>>({});
  const controllers = useRef(new Map<string, AbortController>());

  // Signing out (or leaving the app) stops every answer still running.
  useEffect(() => {
    const running = controllers.current;
    return () => running.forEach((c) => c.abort());
  }, []);

  const startAsk = useCallback(
    (chatId: string, content: string, documentIds: string[]) => {
      if (controllers.current.has(chatId)) return;
      const controller = new AbortController();
      controllers.current.set(chatId, controller);
      const patch = (fn: (s: ChatStream) => Partial<ChatStream>) =>
        setStreams((all) => {
          const cur = all[chatId] ?? EMPTY;
          return { ...all, [chatId]: { ...cur, ...fn(cur) } };
        });
      const add = (m: MessageDTO) => (s: ChatStream) =>
        s.messages.some((x) => x.id === m.id) ? {} : { messages: [...s.messages, m] };

      patch(() => ({ running: true, question: content, saved: false, documentIds, stage: null, text: "", error: null }));

      void (async () => {
        try {
          for await (const ev of ask(chatId, content, documentIds.length ? documentIds : undefined, controller.signal)) {
            if (ev.type === "user_message") {
              patch((s) => ({ ...add(ev.message)(s), saved: true }));
              void refreshChats().catch(() => {}); // the chat's title comes from its first question
            } else if (ev.type === "stage") patch(() => ({ stage: ev.stage }));
            else if (ev.type === "delta") patch((s) => ({ text: s.text + ev.text }));
            else if (ev.type === "done") patch((s) => ({ ...add(ev.message)(s), text: "" }));
            else if (ev.type === "error") patch(() => ({ error: ev.message }));
          }
        } catch (err) {
          if (!controller.signal.aborted) {
            patch(() => ({
              error: err instanceof ApiError ? err.message : "The connection dropped. Try asking again.",
            }));
          }
        } finally {
          controllers.current.delete(chatId);
          if (!controller.signal.aborted) {
            patch(() => ({ running: false, stage: null, text: "" }));
            void refreshChats().catch(() => {});
          }
        }
      })();
    },
    [refreshChats],
  );

  const value = useMemo(() => ({ streams, startAsk }), [streams, startAsk]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
