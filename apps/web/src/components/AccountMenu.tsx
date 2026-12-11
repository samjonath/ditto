"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { IconChevronDown, IconLogOut, IconSettings } from "./icons";

interface Props {
  email: string;
  onSignOut: () => void;
  /** "rail" = the collapsed sidebar: avatar only, menu opens to the right. */
  variant: "full" | "rail";
}

/** The signed-in account, as one button that opens a small menu (settings, sign out). */
export function AccountMenu({ email, onSignOut, variant }: Props) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menuId = useId();
  const initial = email.match(/[a-z0-9]/i)?.[0]?.toUpperCase() ?? "?";

  // Close on outside click; focus the first item when opening.
  useEffect(() => {
    if (!open) return;
    root.current?.querySelector<HTMLElement>("[role=menuitem]")?.focus();
    const onDown = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open]);

  function onKeyDown(e: React.KeyboardEvent) {
    const items = [...(root.current?.querySelectorAll<HTMLElement>("[role=menuitem]") ?? [])];
    const i = items.indexOf(document.activeElement as HTMLElement);
    if (e.key === "Escape") {
      setOpen(false);
      trigger.current?.focus();
    } else if (e.key === "ArrowDown") items[(i + 1) % items.length]?.focus();
    else if (e.key === "ArrowUp") items[(i - 1 + items.length) % items.length]?.focus();
    else if (e.key === "Tab") setOpen(false);
    else return;
    if (e.key !== "Tab") e.preventDefault();
  }

  const avatar = (
    <span className="grid size-8 shrink-0 place-items-center rounded-full bg-ink text-[0.8rem] font-semibold text-mist">
      {initial}
    </span>
  );
  const item =
    "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm text-ink-soft outline-none pointer-coarse:py-3 transition-colors hover:bg-mist hover:text-ink focus-visible:bg-mist focus-visible:text-ink";

  return (
    <div ref={root} className="relative" onKeyDown={onKeyDown}>
      <button
        ref={trigger}
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={`Account: ${email}`}
        title={variant === "rail" ? email : undefined}
        className={
          variant === "rail"
            ? `tap grid size-10 place-items-center rounded-lg transition-colors hover:bg-mist ${open ? "bg-mist" : ""}`
            : `tap flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-mist ${
                open ? "bg-mist" : ""
              }`
        }
      >
        {avatar}
        {variant === "full" && (
          <>
            <span className="min-w-0 flex-1 truncate text-sm text-ink-soft">{email}</span>
            <IconChevronDown
              className={`size-4 shrink-0 text-muted transition-transform duration-200 ${open ? "" : "rotate-180"}`}
            />
          </>
        )}
      </button>

      {open && (
        <div
          id={menuId}
          role="menu"
          aria-label="Account"
          className={`pop-in absolute z-50 w-60 rounded-xl border border-rule bg-paper p-1.5 shadow-[0_16px_40px_-16px_rgba(20,43,37,0.35)] ${
            variant === "rail" ? "bottom-0 left-full ml-2" : "bottom-full left-0 mb-2"
          }`}
        >
          <div className="flex items-center gap-2.5 px-2.5 pb-2 pt-1.5">
            {avatar}
            <div className="min-w-0">
              <p className="text-xs text-muted">Signed in as</p>
              <p className="truncate text-sm text-ink" title={email}>
                {email}
              </p>
            </div>
          </div>
          <div className="mx-1 mb-1 h-px bg-rule" />
          <Link href="/account" role="menuitem" className={item} onClick={() => setOpen(false)}>
            <IconSettings className="size-4 text-muted" />
            Account settings
          </Link>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false);
              onSignOut();
            }}
            className={item}
          >
            <IconLogOut className="size-4 text-muted" />
            Sign out
          </button>
        </div>
      )}
    </div>
  );
}
