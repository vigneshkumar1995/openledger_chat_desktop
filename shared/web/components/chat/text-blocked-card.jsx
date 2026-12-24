"use client";

import { CONTENT_BLOCKED } from "@/lib/chat/provider-error";
import { blockedModelName, isContentBlocked } from "@/lib/chat/generic-error";
import { GenerationBlockedCard } from "./generation-blocked-card";

/**
 * A content-blocked TEXT answer in Quick Chat: the generation-card shell
 * with a chat header, "{model} couldn't answer this due to content
 * restrictions.", the refund line, and no buttons (user, 2026-12-16).
 * ------------------------------------------------------------------
 * Recognised by the route's code when one came, else by the app's own
 * refusal sentence — text streams carry no data-error-code part (only
 * the image and video ones are wrapped by withErrorCode), and a
 * reloaded text row stores the sentence and nothing else.
 *
 * Only Quick Chat (QuickChatContext) and only text: media turns keep
 * GenerationBlockedCard with its alternatives, and every other text
 * failure keeps the plain notice.
 */
export function isTextContentBlock({ quickChat, mediaKind, errorCode, text }) {
  if (!quickChat || mediaKind === "image" || mediaKind === "video") return false;
  return errorCode === CONTENT_BLOCKED || (!errorCode && isContentBlocked(text));
}

export function TextBlockedCard({ label, text }) {
  return (
    <div data-text-blocked="">
      <GenerationBlockedCard
        kind="text"
        blockedModelLabel={label || blockedModelName(text) || "This model"}
        reason={CONTENT_BLOCKED}
        fallbacks={[]}
      />
    </div>
  );
}
