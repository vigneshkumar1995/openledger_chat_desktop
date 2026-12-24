"use client";

import { Info } from "lucide-react";
import { useTranslation } from "react-i18next";

/**
 * The quiet line under a video job that ended failed or cancelled. Where the
 * job is billed when it is created (Quick Chat, AI Tools) a failed one may
 * already be charged, so it promises a refund; Agentic Chat bills a video only
 * when it completes, so there it says nothing was charged.
 *
 * @param {object} props
 * @param {boolean} props.billedAtCreate
 * @param {string} [props.className] text size and colour, for surfaces with their own tokens
 */
export function FailedVideoNote({ billedAtCreate, className = "text-xs leading-relaxed text-muted" }) {
  const { t } = useTranslation("chat");
  return (
    <p role="note" className={`flex items-start gap-1.5 text-left ${className}`} data-testid="failed-video-note">
      <Info className="mt-[0.15em] h-3.5 w-3.5 shrink-0" aria-hidden />
      <span className="min-w-0">
        {billedAtCreate
          ? t("chat:videoFailureNote.refund", "This video couldn't be made. If credits were deducted for it, a refund will be initiated.")
          : t("chat:videoFailureNote.notCharged", "This video couldn't be made. You weren't charged for it.")}
      </span>
    </p>
  );
}
