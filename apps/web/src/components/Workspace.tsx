"use client";

import type { ChatDTO, Citation, DocumentDTO } from "@app/shared";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { ApiError, api, type User } from "@/lib/api";
import { Sidebar } from "./Sidebar";
import { SourcePanel } from "./SourcePanel";

interface WorkspaceValue {
  user: User;
  documents: DocumentDTO[];
  chats: ChatDTO[];
  refreshDocuments: () => Promise<void>;
  refreshChats: () => Promise<void>;
  openSource: (c: Citation) => void;
}

const Ctx = createContext<WorkspaceValue | null>(null);

export function useWorkspace(): WorkspaceValue {
  const v = useContext(Ctx);
  if (!v) throw new Error("useWorkspace outside <Workspace>");
  return v;
}

const PROCESSING = new Set(["queued", "parsing", "embedding", "summarizing"]);
export const isProcessing = (d: DocumentDTO) => !!d.pending && PROCESSING.has(d.pending.status);

export function Workspace({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [user, setUser] = useState<User | null>(null);
  const [documents, setDocuments] = useState<DocumentDTO[]>([]);
  const [chats, setChats] = useState<ChatDTO[]>([]);
  const [source, setSource] = useState<Citation | null>(null);
  const [navOpen, setNavOpen] = useState(false);

  const refreshDocuments = useCallback(async () => {
    const { documents } = await api.documents();
    setDocuments(documents);
  }, []);
  const refreshChats = useCallback(async () => {
    const { chats } = await api.chats();
    setChats(chats);
  }, []);

  useEffect(() => {
    api
      .me()
      .then(({ user }) => {
        setUser(user);
        void refreshDocuments();
        void refreshChats();
      })
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) router.replace("/login");
      });
  }, [router, refreshDocuments, refreshChats]);

  // Poll while anything is processing, so status and progress update live.
  const anyProcessing = documents.some(isProcessing);
  useEffect(() => {
    if (!anyProcessing) return;
    const t = setInterval(() => void refreshDocuments().catch(() => {}), 2500);
    return () => clearInterval(t);
  }, [anyProcessing, refreshDocuments]);

  // Close the mobile nav and the source panel on navigation.
  useEffect(() => {
    setNavOpen(false);
    setSource(null);
  }, [pathname]);

  const value = useMemo<WorkspaceValue | null>(
    () =>
      user
        ? { user, documents, chats, refreshDocuments, refreshChats, openSource: setSource }
        : null,
    [user, documents, chats, refreshDocuments, refreshChats],
  );

  if (!value) {
    return <div className="h-full grid place-items-center text-muted text-sm">Loading…</div>;
  }

  return (
    <Ctx.Provider value={value}>
      <div className="h-full flex">
        <Sidebar open={navOpen} onClose={() => setNavOpen(false)} />
        <div className="flex-1 min-w-0 flex flex-col">
          <div className="lg:hidden flex items-center gap-3 border-b border-rule bg-paper px-4 py-2.5">
            <button
              onClick={() => setNavOpen(true)}
              className="rounded-md border border-rule px-2.5 py-1 text-sm"
              aria-label="Open menu"
            >
              Menu
            </button>
            <span className="font-serif text-lg">Docket</span>
          </div>
          <main className="flex-1 min-h-0">{children}</main>
        </div>
        {source && <SourcePanel citation={source} onClose={() => setSource(null)} />}
      </div>
    </Ctx.Provider>
  );
}
