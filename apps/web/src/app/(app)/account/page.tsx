"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useWorkspace } from "@/components/Workspace";
import { api } from "@/lib/api";

export default function AccountPage() {
  const { user, documents } = useWorkspace();
  const router = useRouter();
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);

  async function del() {
    setBusy(true);
    await api.deleteAccount();
    router.replace("/signup");
  }

  return (
    <div className="mx-auto max-w-[640px] px-5 py-10">
      <h1 className="font-serif text-[1.75rem]">Account</h1>
      <p className="mt-2 text-ink-soft">Signed in as {user.email}</p>

      <section className="mt-10 border-t border-rule pt-6">
        <h2 className="text-sm font-semibold text-ink-soft">Delete account</h2>
        <p className="mt-2 max-w-[60ch] text-sm leading-relaxed text-muted">
          Permanently deletes your account, all {documents.length} of your documents with their files and
          indexes, and all conversations. This can&rsquo;t be undone.
        </p>
        <label className="mt-4 block text-sm text-ink-soft">
          Type <span className="font-semibold">delete</span> to confirm
          <input
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            className="tap mt-1 block w-48 h-10 rounded-lg border border-rule bg-paper px-3"
          />
        </label>
        <button
          onClick={del}
          disabled={confirm !== "delete" || busy}
          className="tap mt-3 h-10 rounded-lg bg-danger px-4 text-sm font-medium text-white disabled:opacity-40"
        >
          {busy ? "Deleting…" : "Delete my account and data"}
        </button>
      </section>
    </div>
  );
}
