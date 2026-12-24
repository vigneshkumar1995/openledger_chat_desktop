"use client";

import { useParams, useSearchParams } from "next/navigation";
import { AgenticV2Screen } from "@/components/agentic-v2/agentic-v2-screen";
import { isSoulId, isSoulSlug } from "@/lib/agentic-v2/souls";

export function SoulChatPage() {
  const params = useParams();
  const search = useSearchParams();
  const slug = typeof params?.slug === "string" ? params.slug : "";
  const soulKey = isSoulSlug(slug) || isSoulId(slug) ? slug : null;
  const threadId = typeof params?.threadId === "string" && params.threadId ? params.threadId : null;
  const starter = search?.get("starter")?.trim() || null;
  if (!soulKey) return null;
  return <AgenticV2Screen threadId={threadId} launch={{ soulKey, starter }} />;
}
