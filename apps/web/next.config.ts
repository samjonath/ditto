import path from "node:path";
import type { NextConfig } from "next";

/**
 * The browser only ever talks to this origin. /api/* is proxied to the Express API so the
 * session cookie is first-party (ARCHITECTURE.md › Deployment). API_URL is read at build time.
 */
const API_URL = process.env.API_URL ?? "http://localhost:4000";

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
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${API_URL}/api/:path*` }];
  },
};

export default nextConfig;
