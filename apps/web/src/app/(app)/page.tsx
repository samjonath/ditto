"use client";

import { useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { ChatView } from "@/components/ChatView";

function NewQuestion() {
  const params = useSearchParams();
  const q = params.get("q") ?? undefined;
  const doc = params.get("doc") ?? undefined;
  // key: a new ?q / ?doc starts a fresh conversation view
  return <ChatView key={`${doc}|${q}`} chatId={null} initialQuestion={q} initialScope={doc} />;
}

export default function Home() {
  return (
    <Suspense>
      <NewQuestion />
    </Suspense>
  );
}
