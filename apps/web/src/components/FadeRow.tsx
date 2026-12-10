"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

const FADE = 28;

/**
 * A single line of items that scrolls sideways when it doesn't fit, with a soft fade on whichever
 * edge has more content behind it. No fade when everything fits.
 */
export function FadeRow({ children, className = "" }: { children: ReactNode; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [edges, setEdges] = useState({ left: false, right: false });

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const left = el.scrollLeft > 1;
      const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 1;
      setEdges((e) => (e.left === left && e.right === right ? e : { left, right }));
    };
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    el.addEventListener("scroll", measure, { passive: true });
    return () => {
      ro.disconnect();
      el.removeEventListener("scroll", measure);
    };
  }, []);

  const mask =
    edges.left || edges.right
      ? `linear-gradient(to right, ${edges.left ? `transparent, #000 ${FADE}px` : "#000"}, ${
          edges.right ? `#000 calc(100% - ${FADE}px), transparent` : "#000"
        })`
      : undefined;

  return (
    <span
      ref={ref}
      className={`flex min-w-0 flex-nowrap overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ${className}`}
      style={{ maskImage: mask, WebkitMaskImage: mask }}
    >
      {children}
    </span>
  );
}
