"use client";

/** Sources from a search tool call — the classic chat's citation list. */

import { Globe } from "lucide-react";
import { CitationList, toCitation } from "@/components/chat/source-citations";
import { CardShell, StatusBadge } from "./card-shell";
import { useTranslation } from "react-i18next";

export function SourcesCard({ card }) {
  const { t } = useTranslation("agents");
  const citations = (card.data?.sources || []).map(toCitation).filter(Boolean);
  if (!citations.length) return null;
  return (
    <CardShell kind="sources" icon={Globe} title={t("cards.sources.title", "Sources")} badge={<StatusBadge>{citations.length}</StatusBadge>}>
      <CitationList citations={citations} trigger="stack" />
    </CardShell>
  );
}
