import type { Metadata, Viewport } from "next";
import { Instrument_Sans, Newsreader } from "next/font/google";
import "./globals.css";

const instrument = Instrument_Sans({
  variable: "--font-instrument",
  subsets: ["latin"],
});

const newsreader = Newsreader({
  variable: "--font-newsreader",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "ditto: answers from your documents",
  description: "Upload your documents and ask questions. Every answer shows where it came from.",
};

// On phones the on-screen keyboard shrinks the page (Android), so the composer stays above it.
// iOS ignores interactiveWidget; the workspace follows the visual viewport instead (see Workspace).
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  interactiveWidget: "resizes-content",
  themeColor: "#eef2ef",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${instrument.variable} ${newsreader.variable} h-full`}>
      <body className="h-full">{children}</body>
    </html>
  );
}
