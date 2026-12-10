"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ApiError, api } from "@/lib/api";
import { Logo } from "./Logo";

export function AuthForm({ mode }: { mode: "login" | "signup" }) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const isSignup = mode === "signup";

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (isSignup) await api.signup(email, password);
      else await api.login(email, password);
      router.replace("/");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Couldn't reach the server. Check your connection.");
      setBusy(false);
    }
  }

  return (
    <main className="min-h-full grid place-items-center px-5 py-12">
      <div className="w-full max-w-[400px]">
        <Logo size={34} />
        <p className="mt-4 text-muted text-[0.95rem] leading-relaxed">
          Ask questions about your contracts, policies and reports. Every answer shows the passage it came
          from, and says so when your documents don&rsquo;t have the answer.
        </p>

        <form onSubmit={submit} className="mt-8 bg-paper border border-rule rounded-2xl p-6 space-y-4 shadow-[0_1px_3px_rgba(20,43,37,0.06)]">
          <h1 className="text-lg font-semibold">{isSignup ? "Create your account" : "Sign in"}</h1>
          <label className="block">
            <span className="text-sm font-medium text-ink-soft">Email</span>
            <input
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="mt-1 h-11 w-full rounded-lg border border-rule bg-paper px-3 text-[0.95rem] focus:border-cite focus:outline-none"
            />
          </label>
          <label className="block">
            <span className="text-sm font-medium text-ink-soft">Password</span>
            <input
              type="password"
              required
              minLength={isSignup ? 10 : 1}
              autoComplete={isSignup ? "new-password" : "current-password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="mt-1 h-11 w-full rounded-lg border border-rule bg-paper px-3 text-[0.95rem] focus:border-cite focus:outline-none"
            />
            {isSignup && <span className="mt-1 block text-xs text-muted">At least 10 characters.</span>}
          </label>
          {error && (
            <p role="alert" className="text-sm text-danger">
              {error}
            </p>
          )}
          <button
            type="submit"
            disabled={busy}
            className="h-11 w-full rounded-lg bg-cite px-4 text-sm font-medium text-white hover:bg-cite-strong disabled:opacity-60"
          >
            {busy ? "One moment…" : isSignup ? "Create account" : "Sign in"}
          </button>
        </form>

        <p className="mt-5 text-sm text-muted">
          {isSignup ? "Already have an account? " : "New here? "}
          <Link href={isSignup ? "/login" : "/signup"} className="text-cite underline underline-offset-2">
            {isSignup ? "Sign in" : "Create an account"}
          </Link>
        </p>
        <p className="mt-8 text-xs leading-relaxed text-muted">
          Your documents are visible only to you. Deleting a document removes it and everything derived from
          it, including answers that quoted it.
        </p>
      </div>
    </main>
  );
}
