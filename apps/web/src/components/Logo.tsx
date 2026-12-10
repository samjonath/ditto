/** ditto's mark: a ditto sign (″, "same as above") inside citation brackets: the answer says what the source says. */
export function LogoMark({ size = 26, className = "" }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden className={`shrink-0 ${className}`}>
      <path
        d="M9.5 5.5h-4v21h4M22.5 5.5h4v21h-4"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path d="M15 10.5 13 19M20 10.5 18 19" className="stroke-cite" strokeWidth="3.2" strokeLinecap="round" />
    </svg>
  );
}

export function Logo({ size = 26 }: { size?: number }) {
  return (
    <span className="inline-flex items-center gap-2 text-ink">
      <LogoMark size={size} />
      <span className="text-[1.25rem] font-semibold tracking-[-0.02em]">ditto</span>
    </span>
  );
}
