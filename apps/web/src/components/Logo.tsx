/** Docket's mark: a citation bracket around a reference dot, like the [1] links in answers. */
export function LogoMark({ size = 26, className = "" }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden className={`shrink-0 ${className}`}>
      <path
        d="M11.5 5.5H6.5v21h5M20.5 5.5h5v21h-5"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="16" cy="16" r="3.8" className="fill-cite" />
    </svg>
  );
}

export function Logo({ size = 26 }: { size?: number }) {
  return (
    <span className="inline-flex items-center gap-2.5 text-ink">
      <LogoMark size={size} />
      <span className="text-[1.2rem] font-semibold tracking-[-0.02em]">Docket</span>
    </span>
  );
}
