"use client";

/**
 * "49 of 50 free credits remaining" above the Agentic composer, for a
 * signed-out guest (user, 2026-12-15) — Quick Chat's ChatQuotaStatus line
 * (components/chat/thread.jsx): the same look, the same translated
 * `chat:composer.credits` words, the same guest balance (useGuestLimit;
 * guest Agentic runs and Soul trials spend Quick Chat's guest credits).
 *
 *   - Whole credits, floored (never print a credit the guest does not hold;
 *     the settled rule for every credit figure).
 *   - While the balance loads: an empty line of the same height, so the
 *     composer does not jump when it arrives.
 *   - Nothing once the credits are spent (the out-of-credits handling takes
 *     over) or for a signed-in reader.
 */

import { useTranslation } from "react-i18next";
import { useGuestLimit } from "@/lib/chat/guest-limit-store";

/** Floored like formatCreditsCompact (lib/billing/usage.js), as a number for the plural. */
export function wholeCredits(value) {
  const n = Math.max(0, Number(value));
  if (!Number.isFinite(n)) return null;
  return Math.floor(Math.round(n * 1e6) / 1e6);
}

export function GuestCreditsLine({ signedIn }) {
  const { t } = useTranslation("chat");
  const { limited, credits } = useGuestLimit();
  if (signedIn || limited) return null;
  // px-5 = the composer's own px-4 gutter + Quick Chat's px-1, so the text sits
  // just inside the card's left edge as it does in Quick Chat (user, 2026-12-15).
  const remaining = wholeCredits(credits?.remaining);
  const allowance = wholeCredits(credits?.allowance);
  if (remaining === null || allowance === null || credits?.remaining == null || credits?.allowance == null) {
    return (
      <p className="mx-auto mb-2 w-full max-w-3xl px-5 text-[13px]" aria-hidden="true" data-chat-quota="loading" data-testid="agentic-guest-credits">
        {" "}
      </p>
    );
  }
  return (
    <p className="mx-auto mb-2 w-full max-w-3xl px-5 text-[13px] tabular-nums text-muted" data-chat-quota="credits" data-testid="agentic-guest-credits">
      {t("composer.credits", {
        count: remaining,
        allowance,
        defaultValue_one: "{{count}} of {{allowance}} free credit remaining",
        defaultValue_other: "{{count}} of {{allowance}} free credits remaining",
      })}
    </p>
  );
}
