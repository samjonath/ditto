"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { api, formatBytes } from "@/lib/api";
import { docColors } from "@/lib/docColor";
import { AccountMenu } from "./AccountMenu";
import { useChatStreams } from "./ChatStreams";
import { IconFile, IconPanelLeft, IconPlus, IconTrash, IconUpload, IconX } from "./icons";
import { Logo, LogoMark } from "./Logo";
import { ProgressBar, StatusLine } from "./StatusLine";
import { isProcessing, useWorkspace, type UploadItem } from "./Workspace";

const ACCEPT = ".pdf,.txt,.md,application/pdf,text/plain,text/markdown";

interface Props {
  open: boolean;
  onClose: () => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
}

export function Sidebar({ open, onClose, collapsed, onToggleCollapse }: Props) {
  const { user, documents, chats, uploads, uploadFiles, dismissUpload, refreshChats } = useWorkspace();
  const { streams } = useChatStreams();
  const router = useRouter();
  const pathname = usePathname();
  const fileInput = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [confirmChat, setConfirmChat] = useState<string | null>(null);

  async function deleteChat(id: string) {
    await api.deleteChat(id).catch(() => {});
    setConfirmChat(null);
    await refreshChats();
    if (pathname === `/chat/${id}`) router.push("/");
  }
  const docColor = docColors(documents);
  const processing = documents.some(isProcessing) || uploads.some((u) => u.state !== "error");

  const pick = () => fileInput.current?.click();

  // The drawer (below lg): focus its close button when it opens, and close it with Escape.
  const closeButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    closeButton.current?.focus();
    // An Escape that a menu inside the drawer already handled (and prevented) closes only that menu.
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !e.defaultPrevented && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  async function signOut() {
    await api.logout().catch(() => {});
    router.replace("/login");
  }

  return (
    <>
      {open && <div className="fixed inset-0 z-30 bg-ink/30 lg:hidden" onClick={onClose} aria-hidden />}
      <input
        ref={fileInput}
        type="file"
        multiple
        accept={ACCEPT}
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) void uploadFiles(Array.from(e.target.files));
          e.target.value = "";
        }}
      />
      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-[272px] max-w-[85vw] shrink-0 flex-col border-r border-rule bg-paper transition-[transform,width] duration-200 lg:relative lg:translate-x-0 ${
          open ? "translate-x-0" : "-translate-x-full"
        } ${collapsed ? "lg:w-16" : ""}`}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragging(false);
        }}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          if (e.dataTransfer.files.length) void uploadFiles(Array.from(e.dataTransfer.files));
        }}
      >
        {dragging && (
          <div className="pointer-events-none absolute inset-2 z-10 grid place-items-center rounded-xl border-2 border-dashed border-cite bg-cite-soft/90 text-center text-sm font-medium text-cite">
            <span className="flex flex-col items-center gap-2 px-4">
              <IconUpload className="size-6" />
              Drop to upload
            </span>
          </div>
        )}

        {/* Collapsed rail (desktop only) */}
        <div className={collapsed ? "hidden h-full flex-col items-center gap-2 py-3 lg:flex" : "hidden"}>
          <Link href="/" aria-label="ditto home" className="tap grid size-10 place-items-center rounded-lg text-ink">
            <LogoMark size={26} />
          </Link>
          <RailButton label="Expand sidebar" onClick={onToggleCollapse}>
            <IconPanelLeft open={false} className="size-[18px]" />
          </RailButton>
          <div className="my-1 h-px w-8 bg-rule" />
          <Link
            href="/"
            aria-label="New question"
            title="New question"
            className="tap grid size-10 place-items-center rounded-lg bg-cite text-white hover:bg-cite-strong"
          >
            <IconPlus className="size-[18px]" />
          </Link>
          <RailButton label="Upload documents" onClick={pick}>
            <IconUpload className="size-[18px]" />
          </RailButton>
          {processing && (
            <span className="mt-1 size-2 animate-pulse rounded-full bg-cite" title="Processing documents" />
          )}
          <div className="mt-auto">
            <AccountMenu email={user.email} onSignOut={signOut} variant="rail" />
          </div>
        </div>

        {/* Full sidebar */}
        <div className={`h-full min-h-0 flex-col ${collapsed ? "flex lg:hidden" : "flex"}`}>
          <div className="flex items-center gap-2 px-4 pt-3.5 pb-1">
            <Link href="/" aria-label="ditto home" className="tap rounded-md py-1 pointer-coarse:flex pointer-coarse:items-center">
              <Logo />
            </Link>
            <button
              onClick={onToggleCollapse}
              aria-label="Collapse sidebar"
              title="Collapse sidebar"
              className="tap ml-auto hidden size-9 place-items-center rounded-lg text-muted hover:bg-mist hover:text-ink lg:grid"
            >
              <IconPanelLeft open className="size-[18px]" />
            </button>
            <button
              ref={closeButton}
              onClick={onClose}
              aria-label="Close menu"
              className="tap ml-auto grid size-9 place-items-center rounded-lg text-muted hover:bg-mist lg:hidden"
            >
              <IconX className="size-[18px]" />
            </button>
          </div>

          <div className="px-3 pt-3">
            <Link
              href="/"
              className="tap flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-cite text-sm font-medium text-white hover:bg-cite-strong"
            >
              <IconPlus />
              New question
            </Link>
          </div>

          <nav className="mt-5 min-h-0 flex-1 overflow-y-auto px-2 pb-4" aria-label="Documents and questions">
            <div className="flex items-center justify-between pl-3 pr-1">
              <h2 className="text-[0.8rem] font-semibold text-ink-soft">Documents</h2>
              <button
                onClick={pick}
                className="tap inline-flex h-8 items-center gap-1.5 rounded-lg border border-cite/70 bg-cite-soft px-2.5 text-[0.8rem] font-medium text-cite hover:border-cite hover:bg-cite hover:text-white"
              >
                <IconUpload className="size-3.5" />
                Upload
              </button>
            </div>

            <ul className="mt-2 space-y-0.5">
              {uploads.map((u) => (
                <UploadRow key={u.key} item={u} onDismiss={() => dismissUpload(u.key)} />
              ))}
              {documents.map((d) => {
                const href = `/documents/${d.id}`;
                const active = pathname === href;
                return (
                  <li key={d.id}>
                    <Link
                      href={href}
                      className={`tap flex gap-2.5 rounded-lg px-2.5 py-2 ${active ? "bg-mist" : "hover:bg-mist/70"}`}
                    >
                      <span style={{ color: docColor(d.id) }}>
                        <IconFile className="mt-0.5 size-4" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium text-ink">{d.title}</span>
                        <StatusLine doc={d} compact />
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
            {documents.length === 0 && uploads.length === 0 && (
              <button
                onClick={pick}
                className="mx-1 mt-1 block w-[calc(100%-0.5rem)] rounded-lg border border-dashed border-rule px-3 py-4 text-left text-sm leading-relaxed text-muted hover:border-cite hover:text-ink-soft"
              >
                <span className="font-medium text-ink-soft">Add your first document.</span> PDF, .txt or .md, up to
                20 MB. You can also drop files here.
              </button>
            )}

            <h2 className="mt-6 pl-3 text-[0.8rem] font-semibold text-ink-soft">Questions</h2>
            {chats.length === 0 ? (
              <p className="px-3 py-2 text-sm text-muted">Your conversations will appear here.</p>
            ) : (
              <ul className="mt-1.5 space-y-0.5">
                {chats.map((c) => {
                  const href = `/chat/${c.id}`;
                  const arming = confirmChat === c.id;
                  const answering = !!streams[c.id]?.running;
                  return (
                    <li key={c.id} className="group relative" onMouseLeave={() => arming && setConfirmChat(null)}>
                      <Link
                        href={href}
                        className={`block truncate rounded-lg py-1.5 pl-3 pr-9 text-sm pointer-coarse:py-3 pointer-coarse:pr-12 ${
                          pathname === href ? "bg-mist text-ink" : "text-ink-soft hover:bg-mist/70"
                        }`}
                      >
                        {c.title}
                      </Link>
                      {answering ? (
                        // While an answer runs, a spinner takes the delete button's place.
                        <span
                          role="status"
                          aria-label={`Answering: ${c.title}`}
                          title="Writing an answer…"
                          className="absolute right-2.5 top-1/2 size-3.5 -translate-y-1/2 animate-spin rounded-full border-2 border-cite/25 border-t-cite"
                        />
                      ) : (
                        <button
                          onClick={() => (arming ? void deleteChat(c.id) : setConfirmChat(c.id))}
                          onBlur={() => arming && setConfirmChat(null)}
                          aria-label={arming ? `Confirm: delete conversation "${c.title}"` : `Delete conversation "${c.title}"`}
                          title={arming ? "Click again to delete" : "Delete conversation"}
                          className={`absolute right-1 top-1/2 -translate-y-1/2 rounded-md text-xs font-medium ${
                            arming
                              ? "tap bg-danger px-2 py-1 text-white pointer-coarse:px-3"
                              : "grid size-7 place-items-center text-muted opacity-0 hover:bg-paper hover:text-danger focus-visible:opacity-100 group-hover:opacity-100 pointer-coarse:size-11 pointer-coarse:opacity-60"
                          }`}
                        >
                          {arming ? "Delete" : <IconTrash className="size-3.5" />}
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </nav>

          <div className="border-t border-rule p-2">
            <AccountMenu email={user.email} onSignOut={signOut} variant="full" />
          </div>
        </div>
      </aside>
    </>
  );
}

function RailButton({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      aria-label={label}
      title={label}
      className="tap grid size-10 place-items-center rounded-lg text-ink-soft hover:bg-mist hover:text-ink"
    >
      {children}
    </button>
  );
}

function UploadRow({ item, onDismiss }: { item: UploadItem; onDismiss: () => void }) {
  const pct = item.total ? (item.loaded / item.total) * 100 : 0;
  return (
    <li className="flex gap-2.5 rounded-lg px-2.5 py-2" aria-live="polite">
      <IconUpload className={`mt-0.5 size-4 ${item.state === "error" ? "text-danger" : "text-cite"}`} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium text-ink">{item.name}</span>
        {item.state === "error" ? (
          <span className="mt-0.5 flex items-start justify-between gap-2 text-xs text-danger">
            <span>{item.error}</span>
            <button onClick={onDismiss} className="tap shrink-0 underline underline-offset-2 pointer-coarse:-my-3 pointer-coarse:px-2">
              Dismiss
            </button>
          </span>
        ) : (
          <span className="mt-1.5 block">
            <ProgressBar value={item.state === "saving" ? 100 : pct} />
            <span className="mt-1 flex justify-between gap-2 text-xs text-muted">
              <span>
                {item.state === "saving"
                  ? "Uploaded, checking the file"
                  : `Uploading, ${formatBytes(item.loaded)} of ${formatBytes(item.total)}`}
              </span>
              {item.state === "uploading" && <span className="tabular-nums">{Math.round(pct)}%</span>}
            </span>
          </span>
        )}
      </span>
    </li>
  );
}
