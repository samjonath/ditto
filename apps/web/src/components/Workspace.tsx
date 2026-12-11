"use client";

import type { ChatDTO, Citation, DocumentDTO } from "@app/shared";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { ApiError, api, type User } from "@/lib/api";
import { CHAT_MIN, SOURCE_DEFAULT, SOURCE_MIN } from "@/lib/layout";
import { IconMenu, IconPanelRight } from "./icons";
import { LogoMark } from "./Logo";
import { ChatStreamsProvider } from "./ChatStreams";
import { Sidebar } from "./Sidebar";
import { SidePanel, SourceView, SourcesOverview, uniqueSources } from "./SourcePanel";
import { docColors } from "@/lib/docColor";
import { revealInChat, sourceKey } from "@/lib/citations";

export interface UploadItem {
  key: string;
  name: string;
  loaded: number;
  total: number;
  /** uploading: bytes in flight; saving: sent, server is storing it; error: failed (dismissible). */
  state: "uploading" | "saving" | "error";
  error?: string;
}

interface WorkspaceValue {
  user: User;
  documents: DocumentDTO[];
  chats: ChatDTO[];
  uploads: UploadItem[];
  refreshDocuments: () => Promise<void>;
  refreshChats: () => Promise<void>;
  openSource: (c: Citation) => void;
  /** Key (sourceKey) of the source showing in the panel, so its markers in the chat stay highlighted. */
  activeSource: string | null;
  /** The open chat reports every citation in it, for the "Sources" panel. */
  setChatSources: (c: Citation[]) => void;
  /** Uploads files; with documentId they become new versions of that document. */
  uploadFiles: (files: File[], documentId?: string) => Promise<void>;
  dismissUpload: (key: string) => void;
}

const Ctx = createContext<WorkspaceValue | null>(null);

export function useWorkspace(): WorkspaceValue {
  const v = useContext(Ctx);
  if (!v) throw new Error("useWorkspace outside <Workspace>");
  return v;
}

const PROCESSING = new Set(["queued", "parsing", "embedding", "summarizing"]);
export const isProcessing = (d: DocumentDTO) => !!d.pending && PROCESSING.has(d.pending.status);

/** Height of the visible screen area (less an iOS keyboard), undone for pinch-zoom; null on the server. */
function visibleHeight(): number | null {
  const vv = typeof window === "undefined" ? null : window.visualViewport;
  return vv ? Math.round(vv.height * vv.scale) : null;
}

const NAV_KEY = "ditto.navCollapsed";
const WIDTH_KEY = "ditto.sourceWidth";

type VersionChoice = "replace" | "new" | "cancel";
interface VersionAsk {
  file: string;
  doc: string;
  resolve: (c: VersionChoice) => void;
}

export function Workspace({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [user, setUser] = useState<User | null>(null);
  const [documents, setDocuments] = useState<DocumentDTO[]>([]);
  const [chats, setChats] = useState<ChatDTO[]>([]);
  const [uploads, setUploads] = useState<UploadItem[]>([]);
  const [source, setSource] = useState<Citation | null>(null);
  const [sourceOpen, setSourceOpen] = useState(false);
  const [chatSources, setChatSources] = useState<Citation[]>([]);
  const [sourceWidth, setSourceWidth] = useState(() => {
    const w = typeof window === "undefined" ? 0 : Number(localStorage.getItem(WIDTH_KEY));
    return w >= SOURCE_MIN ? w : SOURCE_DEFAULT;
  });
  const [viewport, setViewport] = useState(() => (typeof window === "undefined" ? 1440 : window.innerWidth));
  const [navOpen, setNavOpen] = useState(false); // mobile drawer
  // Desktop rail. Read on the client only; the first render is the loading screen, so no hydration mismatch.
  const [navCollapsed, setNavCollapsed] = useState(
    () => typeof window !== "undefined" && localStorage.getItem(NAV_KEY) === "1",
  );
  const [versionAsk, setVersionAsk] = useState<VersionAsk | null>(null);

  useEffect(() => {
    const onResize = () => setViewport(window.innerWidth);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  // The app fills the visible part of the screen. On iOS the keyboard covers the page without resizing it,
  // so follow the visual viewport (scaled back, so pinch-zoom doesn't shrink the app) to keep the composer above it.
  const [appHeight, setAppHeight] = useState(visibleHeight);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const onVV = () => setAppHeight(visibleHeight());
    vv.addEventListener("resize", onVV);
    return () => vv.removeEventListener("resize", onVV);
  }, []);
  const toggleNav = useCallback(() => {
    setNavCollapsed((c) => {
      localStorage.setItem(NAV_KEY, c ? "0" : "1");
      return !c;
    });
  }, []);
  const changeSourceWidth = useCallback((w: number) => {
    setSourceWidth(w);
    localStorage.setItem(WIDTH_KEY, String(Math.round(w)));
  }, []);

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
    const t = setInterval(() => void refreshDocuments().catch(() => {}), 1500);
    return () => clearInterval(t);
  }, [anyProcessing, refreshDocuments]);

  // Close the mobile nav and the source panel on navigation (state reset during render, per React docs).
  const [lastPath, setLastPath] = useState(pathname);
  if (pathname !== lastPath) {
    setLastPath(pathname);
    setNavOpen(false);
    setSource(null);
    setSourceOpen(false);
    setChatSources([]);
  }

  const closePanel = useCallback(() => setSourceOpen(false), []);
  const closeNav = useCallback(() => setNavOpen(false), []);
  const activeSource = source && sourceOpen ? sourceKey(source) : null;
  const openSource = useCallback((c: Citation) => {
    setSource(c);
    setSourceOpen(true);
  }, []);

  const uploadFiles = useCallback(
    async (files: File[], documentId?: string) => {
      let lastNew: string | undefined;
      for (const file of files) {
        let target = documentId;
        if (!target) {
          const match = documents.find((d) => d.current?.filename === file.name || d.pending?.filename === file.name);
          if (match) {
            const choice = await new Promise<VersionChoice>((resolve) =>
              setVersionAsk({ file: file.name, doc: match.title, resolve }),
            );
            if (choice === "cancel") continue;
            if (choice === "replace") target = match.id;
          }
        }
        const key = `${Date.now()}-${Math.random()}`;
        const patch = (p: Partial<UploadItem>) => setUploads((u) => u.map((x) => (x.key === key ? { ...x, ...p } : x)));
        setUploads((u) => [...u, { key, name: file.name, loaded: 0, total: file.size, state: "uploading" }]);
        try {
          const { document } = await api.upload(file, target, (loaded, total) =>
            patch({ loaded, total, state: loaded >= total ? "saving" : "uploading" }),
          );
          await refreshDocuments();
          setUploads((u) => u.filter((x) => x.key !== key));
          if (!target) lastNew = document.id;
        } catch (err) {
          patch({
            state: "error",
            error: err instanceof ApiError ? err.message : "Upload failed. Check your connection and try again.",
          });
        }
      }
      if (lastNew && files.length === 1) router.push(`/documents/${lastNew}`);
    },
    [documents, refreshDocuments, router],
  );
  const dismissUpload = useCallback((key: string) => setUploads((u) => u.filter((x) => x.key !== key)), []);

  const value = useMemo<WorkspaceValue | null>(
    () =>
      user
        ? {
            user,
            documents,
            chats,
            uploads,
            refreshDocuments,
            refreshChats,
            openSource,
            activeSource,
            setChatSources,
            uploadFiles,
            dismissUpload,
          }
        : null,
    [
      user,
      documents,
      chats,
      uploads,
      refreshDocuments,
      refreshChats,
      openSource,
      activeSource,
      uploadFiles,
      dismissUpload,
    ],
  );

  if (!value) {
    return (
      <div className="grid h-full place-items-center text-muted">
        <LogoMark size={36} className="animate-pulse text-ink" />
      </div>
    );
  }

  // The source panel sits beside the chat on wide screens (xl) and over it on smaller ones.
  const docked = viewport >= 1280;
  const navWidth = viewport >= 1024 ? (navCollapsed ? 64 : 272) : 0;
  // On phones the panel covers the whole screen; on tablets it floats over the chat with a strip left to tap away.
  const phone = viewport < 640;
  const maxSource = docked
    ? Math.max(SOURCE_MIN, Math.min(880, viewport - navWidth - CHAT_MIN))
    : phone
      ? viewport
      : viewport - 24;

  const title = pageTitle(pathname, documents, chats);
  // The panel shows the selected source, or (with none selected) every source in the chat.
  const showPanel = sourceOpen && (!!source || chatSources.length > 0);
  const sourceCount = uniqueSources(chatSources).length;

  return (
    <Ctx.Provider value={value}>
      <ChatStreamsProvider refreshChats={refreshChats}>
        <div className="flex h-dvh" style={appHeight ? { height: appHeight } : undefined}>
          <Sidebar
            open={navOpen}
            onClose={closeNav}
            collapsed={navCollapsed}
            onToggleCollapse={toggleNav}
          />
          <div className="flex min-w-0 flex-1 flex-col">
            <header className="flex h-12 shrink-0 items-center gap-2 border-b border-rule px-3 sm:px-4">
              <button
                onClick={() => setNavOpen(true)}
                className="tap grid size-9 place-items-center rounded-lg text-ink-soft hover:bg-paper lg:hidden"
                aria-label="Open menu"
              >
                <IconMenu className="size-5" />
              </button>
              <LogoMark size={22} className="text-ink lg:hidden" />
              <p className="min-w-0 truncate text-sm font-medium text-ink-soft">{title}</p>
              {(chatSources.length > 0 || source) && (
                <button
                  onClick={() => setSourceOpen((o) => !o)}
                  aria-expanded={showPanel}
                  title={showPanel ? "Hide sources" : source ? "Show the selected source" : "All sources in this chat"}
                  className={`tap ml-auto inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border px-2.5 text-[0.8rem] transition-colors ${
                    showPanel
                      ? "border-cite bg-cite-soft text-cite-strong"
                      : "border-rule bg-paper text-ink-soft hover:border-cite hover:text-ink"
                  }`}
                >
                  <IconPanelRight open={showPanel} />
                  Sources
                  {sourceCount > 0 && (
                    <span
                      className={`rounded-full px-1.5 text-[0.7rem] font-semibold tabular-nums ${
                        showPanel ? "bg-paper text-cite" : "bg-mist text-muted"
                      }`}
                    >
                      {sourceCount}
                    </span>
                  )}
                </button>
              )}
            </header>
            <main className="min-h-0 flex-1">{children}</main>
          </div>
          {showPanel && (
            <SidePanel
              width={phone ? viewport : Math.min(sourceWidth, maxSource)}
              maxWidth={maxSource}
              docked={docked}
              onWidthChange={changeSourceWidth}
              onClose={closePanel}
            >
              {source ? (
                <SourceView
                  key={`${source.versionId}:${source.page}:${source.quote}`}
                  citation={source}
                  onClose={closePanel}
                  onBack={chatSources.length > 0 ? () => setSource(null) : undefined}
                />
              ) : (
                <SourcesOverview
                  citations={chatSources}
                  colorOf={docColors(documents)}
                  onOpen={(c) => {
                    openSource(c);
                    revealInChat(c);
                  }}
                  onClose={closePanel}
                />
              )}
            </SidePanel>
          )}
        </div>
      </ChatStreamsProvider>
      {versionAsk && (
        <VersionDialog
          ask={versionAsk}
          onChoose={(c) => {
            versionAsk.resolve(c);
            setVersionAsk(null);
          }}
        />
      )}
    </Ctx.Provider>
  );
}

function pageTitle(pathname: string, documents: DocumentDTO[], chats: ChatDTO[]): string {
  const [, kind, id] = pathname.split("/");
  if (kind === "chat") return chats.find((c) => c.id === id)?.title ?? "Conversation";
  if (kind === "documents") return documents.find((d) => d.id === id)?.title ?? "Document";
  if (kind === "account") return "Account";
  return "New question";
}

function VersionDialog({ ask, onChoose }: { ask: VersionAsk; onChoose: (c: VersionChoice) => void }) {
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    first.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onChoose("cancel");
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onChoose]);
  return (
    <div className="fixed inset-0 z-[60] grid place-items-center bg-ink/30 p-4" onClick={() => onChoose("cancel")}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="version-title"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[440px] rounded-xl border border-rule bg-paper p-5 shadow-[0_12px_40px_-12px_rgba(20,43,37,0.35)]"
      >
        <h2 id="version-title" className="text-[1.05rem] font-semibold text-ink">
          Is this a new version of &ldquo;{ask.doc}&rdquo;?
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-muted">
          You already have a document from <span className="font-medium text-ink-soft">{ask.file}</span>. A new version
          replaces it: answers switch to the new file once it&rsquo;s ready, and the old version is deleted.
        </p>
        <div className="mt-5 flex flex-wrap gap-2">
          <button
            ref={first}
            onClick={() => onChoose("replace")}
            className="tap h-10 rounded-lg bg-cite px-4 text-sm font-medium text-white hover:bg-cite-strong"
          >
            Replace with new version
          </button>
          <button
            onClick={() => onChoose("new")}
            className="tap h-10 rounded-lg border border-rule px-4 text-sm text-ink hover:border-cite"
          >
            Keep both
          </button>
          <button onClick={() => onChoose("cancel")} className="tap h-10 px-3 text-sm text-muted hover:text-ink">
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}
