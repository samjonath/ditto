import path from "node:path";
import type { NextConfig } from "next";

/**
 * The browser only ever talks to this origin. /api/* is proxied to the Express API so the
 * session cookie is first-party (ARCHITECTURE.md › Deployment). API_URL is read at build time.
 * On Vercel, vercel.json's route handles /api/* first: it also adds the x-origin-secret header the
 * deployed API requires (D-025). This rewrite serves docker compose and `pnpm dev`.
 */
const API_URL = process.env.API_URL ?? "http://localhost:4000";

/**
 * Answers and source pages render markdown that comes from untrusted documents. Besides rendering
 * images as text (src/lib/markdown.tsx), the CSP stops the browser from loading anything from another
 * origin, so injected content can't send data out. Inline scripts stay allowed: Next's App Router
 * inlines its bootstrap, and nonces would force every page to render dynamically. Dev needs eval
 * for React's debugging tools.
 */
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${process.env.NODE_ENV === "development" ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' blob: data:",
  "font-src 'self'",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: csp },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
];

const nextConfig: NextConfig = {
  output: "standalone",
  outputFileTracingRoot: path.join(import.meta.dirname, "../.."),
  poweredByHeader: false,
  // Dev only: the default bottom-left badge covers the account button in the sidebar.
  devIndicators: { position: "bottom-right" },
  turbopack: {
    root: path.join(import.meta.dirname, "../.."),
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async headers() {
    return [{ source: "/(.*)", headers: securityHeaders }];
  },
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${API_URL}/api/:path*` }];
  },
};

export default nextConfig;
