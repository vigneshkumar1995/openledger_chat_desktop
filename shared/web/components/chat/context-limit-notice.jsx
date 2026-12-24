/**
 * "You've reached the chat memory limit" — beside the input.
 * ------------------------------------------------------------------
 *
 *     ┌──────────────────────────────────────────────────────┐
 *     │ ⚠  You've reached the chat memory limit. Start a     │
 *     │    new conversation to continue.       [ New Chat ]  │
 *     └──────────────────────────────────────────────────────┘
 *
 * ⚠️ THE SAME SENTENCE IS ALSO IN THE THREAD, AND THAT IS THE BRIEF.
 * The failed turn says what happened where it happened; this says what
 * to do about it, next to the control it has just disabled. The guest
 * cap deliberately does the opposite — it suppresses its failed turn —
 * because there no message was ever sent. Here one was, and it failed,
 * so a thread that showed nothing would be hiding a real event.
 *
 * ⚠️ InfoNotice AT TONE "warning", NOT ErrorNotice. Nothing is broken
 * and nothing will be retried: the conversation has reached a boundary
 * and there is something to do about it. That is exactly the line
 * info-notice.jsx draws between its two tones — a failed request is
 * ErrorNotice, and that one is already in the thread above.
 *
 * ⚠️ NO DISMISS. The reader is being told why the composer under it is
 * dead; letting them close it leaves a disabled input with no
 * explanation. Only the standing credit nag gets that control.
 */

"use client";

import { InfoNotice, InfoNoticeAction } from "./info-notice";
import { CONTEXT_LIMIT_MESSAGE_MSG } from "@/lib/chat/context-limit-store";
import { useTranslation } from "react-i18next";
import { tm } from "@/lib/i18n/msg";
import { startNewChat } from "@/lib/chat/new-chat-action";

/**
 * @param {object} props
 * @param {boolean} props.limited  whether THIS conversation is locked.
 *   Passed in rather than read here: Classic Chat and Compare hold
 *   their conversation id in different places, and a component that
 *   went looking for it would have to know about both.
 * @param {() => void} [props.onNewChat]  overrides the published
 *   handler. Compare passes its own; Classic Chat uses the seam.
 */
export function ContextLimitNotice({ limited, onNewChat }) {
  const { t } = useTranslation("chat");
  if (!limited) return null;

  return (
    <InfoNotice
      tone="info"
      /* Named for the suite, the same convention GuestLimitNotice and
         the first-login modal follow: the sentence is pinned in one
         constant and asserting on prose would duplicate it. */
      data-context-limit="true"
      action={
        <InfoNoticeAction
          data-context-limit-action="new-chat"
          onClick={() => {
            if (onNewChat) {
              onNewChat();
              return;
            }
            /* ⚠️ THE FALLBACK IS A NAVIGATION, NOT A NO-OP. If no screen
               published a handler the button would otherwise be a dead
               control sitting under a sentence that tells the reader to
               press it. A full load of /chat is worse than the in-place
               draft — it remounts everything — but it does what the
               label says. */
            if (!startNewChat() && typeof window !== "undefined") {
              window.location.assign("/chat");
            }
          }}
        >
          {t("contextLimit.newChat", "New Chat")}
        </InfoNoticeAction>
      }
    >
      {tm(t, CONTEXT_LIMIT_MESSAGE_MSG)}
    </InfoNotice>
  );
}
