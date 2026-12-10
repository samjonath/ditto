"use client";

import type { DocumentDTO } from "@app/shared";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { ApiError, api } from "@/lib/api";
import { StatusLine } from "./StatusLine";
import { isProcessing, useWorkspace } from "./Workspace";

export function Sidebar({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { user, documents, chats, refreshDocuments } = useWorkspace();
  const router = useRouter();
  const pathname = usePathname();
  const fileInput = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);

  async function uploadFiles(files: FileList | File[]) {
    setUploadError(null);
    setUploading(true);
    try {
      let last: DocumentDTO | undefined;
      for (const file of Array.from(files)) {
        const match = documents.find(
          (d) => d.current?.filename === file.name || d.pending?.filename === file.name,
        );
        if (
          match &&
          window.confirm(
            `"${file.name}" looks like a new version of "${match.title}".\n\nOK: replace it (answers will only use the new version).\nCancel: add it as a separate document.`,
          )
        ) {
          last = (await api.upload(file, match.id)).document;
        } else {
          last = (await api.upload(file)).document;
        }
      }
      await refreshDocuments();
      if (last) router.push(`/documents/${last.id}`);
    } catch (err) {
      setUploadError(err instanceof ApiError ? err.message : "Upload failed. Check your connection and try again.");
    } finally {
      setUploading(false);
      if (fileInput.current) fileInput.current.value = "";
    }
  }

  async function signOut() {
    await api.logout().catch(() => {});
    router.replace("/login");
  }

  return (
    <>
      {open && <div className="fixed inset-0 z-30 bg-ink/30 lg:hidden" onClick={onClose} aria-hidden />}
      <aside
        className={`fixed inset-y-0 left-0 z-40 w-[300px] shrink-0 border-r border-rule bg-paper flex flex-col transition-transform lg:static lg:translate-x-0 ${
          open ? "translate-x-0" : "-translate-x-full"
        }`}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          if (e.dataTransfer.files.length) void uploadFiles(e.dataTransfer.files);
        }}
      >
        <div className="px-5 pt-5 pb-4">
          <Link href="/" className="font-serif text-[1.6rem] leading-none text-ink">
            Docket
          </Link>
        </div>

        <div className="px-4">
          <Link
            href="/"
            className="block w-full rounded-md bg-ink px-3 py-2 text-center text-sm font-medium text-paper hover:bg-ink-soft"
          >
            Ask a new question
          </Link>
        </div>

        <nav className="mt-5 flex-1 min-h-0 overflow-y-auto px-2 pb-4" aria-label="Documents and chats">
          <div className="flex items-center justify-between px-3">
            <h2 className="text-sm font-semibold text-ink-soft">Documents</h2>
            <button
              onClick={() => fileInput.current?.click()}
              disabled={uploading}
              className="text-sm text-cite hover:underline disabled:opacity-60"
            >
              {uploading ? "Uploading…" : "Upload"}
            </button>
            <input
              ref={fileInput}
              type="file"
              multiple
              accept=".pdf,.txt,.md,application/pdf,text/plain,text/markdown"
              className="hidden"
              onChange={(e) => e.target.files && void uploadFiles(e.target.files)}
            />
          </div>
          {uploadError && (
            <p role="alert" className="mx-3 mt-2 text-xs text-danger">
              {uploadError}
            </p>
          )}

          <div
            className={`mx-2 mt-2 rounded-md ${dragging ? "outline-2 outline-dashed outline-cite bg-cite-soft" : ""}`}
          >
            {documents.length === 0 ? (
              <p className="px-3 py-3 text-sm leading-relaxed text-muted">
                Upload PDFs, .txt or .md files, or drop them here. Up to 20 MB each.
              </p>
            ) : (
              <ul className="space-y-0.5">
                {documents.map((d) => {
                  const href = `/documents/${d.id}`;
                  const active = pathname === href;
                  return (
                    <li key={d.id}>
                      <Link
                        href={href}
                        className={`block rounded-md px-3 py-2 ${active ? "bg-mist" : "hover:bg-mist/70"}`}
                      >
                        <span className="block truncate text-sm text-ink">{d.title}</span>
                        <StatusLine doc={d} compact />
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <h2 className="mt-6 px-3 text-sm font-semibold text-ink-soft">Questions</h2>
          {chats.length === 0 ? (
            <p className="px-3 py-2 text-sm text-muted">Your conversations will appear here.</p>
          ) : (
            <ul className="mt-1 space-y-0.5">
              {chats.map((c) => {
                const href = `/chat/${c.id}`;
                return (
                  <li key={c.id}>
                    <Link
                      href={href}
                      className={`block truncate rounded-md px-3 py-1.5 text-sm ${
                        pathname === href ? "bg-mist text-ink" : "text-ink-soft hover:bg-mist/70"
                      }`}
                    >
                      {c.title}
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </nav>

        <div className="border-t border-rule px-5 py-3 text-sm">
          <p className="truncate text-ink-soft" title={user.email}>
            {user.email}
          </p>
          <div className="mt-1 flex gap-4">
            <button onClick={signOut} className="text-muted hover:text-ink">
              Sign out
            </button>
            <Link href="/account" className="text-muted hover:text-ink">
              Account
            </Link>
          </div>
          {documents.some(isProcessing) && (
            <p className="mt-2 text-xs text-muted">Processing documents. You can keep working.</p>
          )}
        </div>
      </aside>
    </>
  );
}
