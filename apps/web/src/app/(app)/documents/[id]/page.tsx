"use client";

import { useParams } from "next/navigation";
import { DocumentView } from "@/components/DocumentView";

export default function DocumentPage() {
  const { id } = useParams<{ id: string }>();
  return <DocumentView key={id} id={id} />;
}
