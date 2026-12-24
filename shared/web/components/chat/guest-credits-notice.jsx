"use client";

/**
 * "You've used all your free guest credits" — the card above the composer
 * once a guest's credits are spent (or could not be read).
 * ------------------------------------------------------------------
 * One card for every guest surface that spends credits: Classic/Quick
 * Chat (GuestLimitNotice in thread.jsx) and the Soul trial in Agentic
 * Chat. Same InfoNotice frame and Sign in / Sign up button as the old
 * daily-limit card; only the sentence differs.
 *
 * Guests only — nothing sets the guest reasons for a signed-in reader.
 *
 * Two sentences (2026-12-15): "used all your free guest credits" for an
 * empty (or unreadable) balance, and "not enough free guest credits for
 * this request" when some are left but fewer than the request needed
 * (store reason "insufficient"). Same frame, same button.
 */

import { useTranslation } from "react-i18next";
import { InfoNotice, InfoNoticeAction } from "./info-notice";
import { useGuestLimit } from "@/lib/chat/guest-limit-store";

/**
 * @param {object} props
 * @param {() => void} props.onSignIn  opens the sign-in dialog
 */
export function GuestCreditsNotice({ onSignIn }) {
  const { t } = useTranslation("chat");
  const insufficient = useGuestLimit().reason === "insufficient";
  return (
    <InfoNotice
      data-guest-limit="true"
      data-limit-variant="signin"
      data-limit-reason={insufficient ? "insufficient" : "credits"}
      action={
        <InfoNoticeAction data-limit-action="signin" onClick={() => onSignIn?.()}>
          {t("app:auth.connectLabel", "Sign in / Sign up")}
        </InfoNoticeAction>
      }
    >
      {insufficient
        ? t(
            "chat:guestLimit.insufficient",
            "You don’t have enough free guest credits for this request. Sign in or create an account to keep chatting.",
          )
        : t(
            "chat:guestLimit.credits",
            "You’ve used all your free guest credits. Sign in or create an account to keep chatting.",
          )}
    </InfoNotice>
  );
}
