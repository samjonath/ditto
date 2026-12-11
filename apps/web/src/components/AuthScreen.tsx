"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ApiError, api } from "@/lib/api";
import { Logo } from "./Logo";

/**
 * Sign-in and sign-up pages. The form sits on a paper panel; beside it (below it on narrow screens) an
 * example question, cited answer and source passage show what ditto does before you have an account.
 */
export function AuthScreen({ mode }: { mode: "login" | "signup" }) {
  return (
    <main className="flex min-h-dvh flex-col bg-mist text-ink lg:flex-row-reverse">
      <AuthPanel mode={mode} />
      <Showcase />
    </main>
  );
}

const inputClass =
  "mt-1.5 h-11 w-full rounded-lg border border-rule bg-white px-3 text-[0.95rem] text-ink focus:border-cite focus:outline-none pointer-coarse:text-base";

function AuthPanel({ mode }: { mode: "login" | "signup" }) {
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
    <section className="border-b border-rule bg-paper px-5 py-7 sm:px-10 sm:py-10 lg:w-[min(44%,560px)] lg:shrink-0 lg:border-b-0 lg:border-l lg:px-14 lg:py-12">
      <div className="mx-auto flex h-full w-full max-w-[380px] flex-col gap-10 lg:justify-between">
        <Logo size={30} />

        <div>
          <h1 className="text-[1.75rem] font-semibold leading-tight tracking-[-0.02em]">
            {isSignup ? "Create your account" : "Welcome back"}
          </h1>
          <p className="mt-2 text-[0.95rem] leading-relaxed text-muted">
            {isSignup
              ? "Upload a document and ask your first question in a minute."
              : "Sign in to ask your documents."}
          </p>

          <form onSubmit={submit} className="mt-7 flex flex-col gap-4">
            <label className="block">
              <span className="text-sm font-medium text-ink-soft">Email</span>
              <input
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className={inputClass}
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
                className={inputClass}
              />
              {isSignup && <span className="mt-1.5 block text-xs text-muted">At least 10 characters.</span>}
            </label>
            {error && (
              <p role="alert" className="text-sm text-danger">
                {error}
              </p>
            )}
            <button
              type="submit"
              disabled={busy}
              className="mt-2 h-11 w-full rounded-lg bg-cite px-4 text-[0.95rem] font-semibold text-white hover:bg-cite-strong disabled:opacity-60"
            >
              {busy ? "One moment…" : isSignup ? "Create account" : "Sign in"}
            </button>
          </form>

          <p className="mt-4 text-sm text-muted">
            {isSignup ? "Already have an account? " : "New here? "}
            <Link
              href={isSignup ? "/login" : "/signup"}
              className="inline-flex min-h-11 min-w-11 items-center text-cite underline underline-offset-2"
            >
              {isSignup ? "Sign in" : "Create an account"}
            </Link>
          </p>
        </div>

        <p className="text-xs leading-relaxed text-muted">
          Your documents are visible only to you. Deleting a document removes it and everything derived from it,
          including answers that quoted it.
        </p>
      </div>
    </section>
  );
}

function Cite({ n, active = false }: { n: number; active?: boolean }) {
  return (
    <span
      className={`mx-[1px] inline-flex h-[1.2rem] min-w-[1.2rem] -translate-y-[0.3em] items-center justify-center rounded-[5px] px-1 font-sans text-[0.68rem] font-semibold leading-none ${
        active ? "bg-cite text-white" : "bg-cite-soft text-cite"
      }`}
    >
      {n}
    </span>
  );
}

/** A static example of a cited answer: the same chips and evidence highlight the chat uses. */
function Showcase() {
  return (
    <section
      aria-labelledby="auth-showcase-title"
      className="flex flex-1 flex-col justify-center px-5 py-10 sm:px-10 sm:py-14 lg:px-[clamp(2.5rem,6vw,5.5rem)] lg:py-16"
    >
      <div className="mx-auto w-full max-w-[560px] lg:mx-0">
        <h2
          id="auth-showcase-title"
          className="max-w-[14ch] font-serif text-[clamp(2rem,4.4vw,3.375rem)] leading-[1.06] tracking-[-0.015em]"
        >
          Answers that show their work.
        </h2>

        <figure className="mt-7 overflow-hidden rounded-2xl border border-rule bg-paper shadow-[0_1px_3px_rgba(20,43,37,0.06),0_18px_40px_-20px_rgba(20,43,37,0.25)]">
          <figcaption className="flex items-center justify-between gap-3 border-b border-rule px-4 py-3 sm:px-5">
            <span className="text-[0.7rem] font-semibold uppercase tracking-[0.1em] text-muted">Example</span>
            <span className="rounded-[14px_14px_4px_14px] bg-cite-soft px-3.5 py-2 text-sm leading-snug text-cite-strong">
              Can we end the Acme contract early?
            </span>
          </figcaption>
          <p className="px-4 pb-4 pt-5 font-serif text-[1.06rem] leading-relaxed sm:px-5">
            Yes. Either side can end it for convenience with 90 days&rsquo; written{" "}
            <span className="whitespace-nowrap">
              notice
              <Cite n={1} active />.
            </span>{" "}
            In the first year you also owe two months of{" "}
            <span className="whitespace-nowrap">
              fees
              <Cite n={2} />.
            </span>
          </p>
          <div className="mx-4 mb-4 rounded-[10px] border border-rule bg-mist px-4 py-3.5 sm:mx-5 sm:mb-5">
            <div className="flex items-center gap-2 text-[0.8rem] font-semibold text-ink-soft">
              <span aria-hidden className="size-2 shrink-0 rounded-full bg-cite" />
              <span className="truncate">Acme MSA 2025.pdf</span>
              <span className="ml-auto shrink-0 font-medium text-muted">page 14</span>
            </div>
            <p className="mt-2 font-serif text-[0.95rem] leading-normal text-ink-soft">
              12.2 Either party may terminate this Agreement for convenience upon{" "}
              <mark className="bg-mark px-0.5 text-current">ninety (90) days&rsquo; prior written notice</mark> to the
              other party.
            </p>
          </div>
        </figure>

        <p className="mt-6 max-w-[460px] text-sm leading-relaxed text-muted">
          Every answer links to the passage it came from, and says so when your documents don&rsquo;t have the
          answer.
        </p>
      </div>
    </section>
  );
}
