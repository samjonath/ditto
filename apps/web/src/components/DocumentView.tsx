"use client";

import type { DocumentDTO } from "@app/shared";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ApiError, api, formatBytes } from "@/lib/api";
import { StatusLine } from "./StatusLine";
import { useWorkspace } from "./Workspace";

const askHref = (docId: string, q?: string) =>
  `/?doc=${docId}${q ? `&q=${encodeURIComponent(q)}` : ""}`;

export function DocumentView({ id }: { id: string }) {
  const { documents, refreshDocuments } = useWorkspace();
  const router = useRouter();
  const fromList = documents.find((d) => d.id === id);
  const [doc, setDoc] = useState<DocumentDTO | null | undefined>(fromList);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  // The workspace list is polled while processing; keep this view in sync with it.
  useEffect(() => {
    if (fromList) setDoc(fromList);
  }, [fromList]);

  useEffect(() => {
    if (fromList) return;
    api
      .document(id)
      .then((r) => setDoc(r.document))
      .catch((err) => err instanceof ApiError && err.status === 404 && setDoc(null));
  }, [id, fromList]);

  if (doc === undefined) return <p className="p-8 text-sm text-muted">Loading…</p>;
  if (doc === null) {
    return (
      <div className="p-8 text-muted">
        This document doesn&rsquo;t exist or was deleted.{" "}
        <Link href="/" className="text-cite underline">
          Back to questions
        </Link>
      </div>
    );
  }

  async function uploadVersion(file: File) {
    setBusy(true);
    setError(null);
    try {
      await api.upload(file, id);
      await refreshDocuments();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Upload failed. Try again.");
    } finally {
      setBusy(false);
      if (fileInput.current) fileInput.current.value = "";
    }
  }

  async function remove() {
    setBusy(true);
    try {
      await api.deleteDocument(id);
      await refreshDocuments();
      router.replace("/");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Couldn't delete. Try again.");
      setBusy(false);
      setConfirming(false);
    }
  }

  const cur = doc.current;

  return (
    <div className="h-full overflow-y-auto">
      <article className="mx-auto max-w-[720px] px-5 py-10">
        <h1 className="font-serif text-[1.9rem] leading-tight text-ink break-words">{doc.title}</h1>
        <div className="mt-2">
          <StatusLine doc={doc} />
        </div>
        {doc.pending?.status === "failed" && (
          <p className="mt-3 rounded-md border border-danger/30 bg-paper px-4 py-3 text-sm text-danger">
            {doc.pending.error ?? "Processing failed."}
            {cur ? ` Answers still use version ${cur.versionNo}.` : ""}
          </p>
        )}

        {cur && (
          <>
            <section className="mt-8">
              <h2 className="text-sm font-semibold text-ink-soft">What this document covers</h2>
              <p className="mt-2 font-serif text-[1.05rem] leading-[1.7] text-ink">
                {cur.summary || "No summary is available for this document."}
              </p>
              <p className="mt-2 text-xs text-muted">
                Written automatically from the document text. Check the source before relying on it.
              </p>
            </section>

            {cur.suggestedQuestions.length > 0 && (
              <section className="mt-8">
                <h2 className="text-sm font-semibold text-ink-soft">Questions this document can answer</h2>
                <ul className="mt-3 space-y-2">
                  {cur.suggestedQuestions.map((q) => (
                    <li key={q}>
                      <Link
                        href={askHref(doc.id, q)}
                        className="block rounded-md border border-rule bg-paper px-4 py-2.5 text-[0.95rem] text-ink hover:border-cite"
                      >
                        {q}
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            <section className="mt-8 flex flex-wrap gap-3">
              <Link
                href={askHref(doc.id)}
                className="rounded-md bg-ink px-4 py-2 text-sm font-medium text-paper hover:bg-ink-soft"
              >
                Ask about this document
              </Link>
              <a
                href={api.fileUrl(doc.id, cur.id)}
                target="_blank"
                rel="noopener"
                className="rounded-md border border-rule bg-paper px-4 py-2 text-sm text-ink hover:border-cite"
              >
                Open original
              </a>
            </section>

            <dl className="mt-10 grid grid-cols-[max-content_1fr] gap-x-6 gap-y-1.5 border-t border-rule pt-5 text-sm">
              <dt className="text-muted">File</dt>
              <dd className="truncate text-ink-soft">{cur.filename}</dd>
              <dt className="text-muted">Size</dt>
              <dd className="text-ink-soft">
                {cur.pageCount} {cur.pageCount === 1 ? "page" : "pages"}, {formatBytes(cur.sizeBytes)}
              </dd>
              <dt className="text-muted">Version</dt>
              <dd className="text-ink-soft">
                {cur.versionNo}, ready {cur.readyAt ? new Date(cur.readyAt).toLocaleString() : ""}
              </dd>
            </dl>
          </>
        )}

        <section className="mt-10 border-t border-rule pt-6">
          <h2 className="text-sm font-semibold text-ink-soft">Replace with a newer version</h2>
          <p className="mt-1 max-w-[60ch] text-sm leading-relaxed text-muted">
            Upload the updated file. Answers keep using the current version until the new one is ready, then
            switch to it, and the old version is deleted.
          </p>
          <input
            ref={fileInput}
            type="file"
            accept=".pdf,.txt,.md,application/pdf,text/plain,text/markdown"
            className="hidden"
            onChange={(e) => e.target.files?.[0] && void uploadVersion(e.target.files[0])}
          />
          <button
            onClick={() => fileInput.current?.click()}
            disabled={busy}
            className="mt-3 rounded-md border border-rule bg-paper px-4 py-2 text-sm text-ink hover:border-cite disabled:opacity-60"
          >
            {busy ? "Uploading…" : "Upload new version"}
          </button>
        </section>

        <section className="mt-10 border-t border-rule pt-6">
          <h2 className="text-sm font-semibold text-ink-soft">Delete this document</h2>
          {!confirming ? (
            <button
              onClick={() => setConfirming(true)}
              className="mt-3 rounded-md border border-danger/40 bg-paper px-4 py-2 text-sm text-danger hover:bg-danger hover:text-paper"
            >
              Delete document
            </button>
          ) : (
            <div className="mt-3 rounded-md border border-danger/40 bg-paper p-4">
              <p className="text-sm leading-relaxed text-ink">
                This permanently deletes the file, every version, its index and summary. Answers in your
                conversations that drew on it will be replaced with a note that the source was deleted. This
                can&rsquo;t be undone.
              </p>
              <div className="mt-3 flex gap-3">
                <button
                  onClick={remove}
                  disabled={busy}
                  className="rounded-md bg-danger px-4 py-2 text-sm font-medium text-paper disabled:opacity-60"
                >
                  {busy ? "Deleting…" : "Delete permanently"}
                </button>
                <button onClick={() => setConfirming(false)} className="text-sm text-muted hover:text-ink">
                  Keep it
                </button>
              </div>
            </div>
          )}
        </section>

        {error && (
          <p role="alert" className="mt-6 text-sm text-danger">
            {error}
          </p>
        )}
      </article>
    </div>
  );
}
