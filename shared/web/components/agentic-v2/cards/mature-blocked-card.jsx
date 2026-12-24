"use client";

/**
 * A standard-lane refusal while Mature content is off (user, 2026-12-15),
 * in place of the old one-line "declined by the standard models" hint.
 * ------------------------------------------------------------------
 * Drawn on the generation-card standard (components/chat/generation-card-shell.jsx,
 * imported, never edited here) so it matches the other Agentic cards:
 * the brand artwork stands in for a blurred picture, because a refused
 * run stops before anything is generated.
 *
 * Decisions (user, 2026-12-15):
 *   - EVERY standard-lane refusal with Mature content off gets this card,
 *     not only image/video requests: the request type (`intentHint`) is not
 *     stored with the message, so an image-only card would turn back into
 *     a line after a refresh. Hence the neutral "for this request".
 *   - The app's own words ("Mature content"), not "Mature Filter".
 *   - Signed in: the button opens Settings → Privacy, as the link did.
 *     A guest can't turn Mature content on, so they get Sign in instead
 *     (the screen's requireSignIn, through the card actions, so the card
 *     needs no Redux store).
 *     No button where neither exists (the embed surface).
 *   - A signed-in plan below Pro (user, 2026-12-15): Privacy can't turn it
 *     on, so the card says it is part of Pro and offers Upgrade, which goes
 *     to the plans page (/subscription, 2026-12-21). Only when the plan is
 *     KNOWN (`matureAllowed === false`): while it loads, Pro accounts would
 *     otherwise be told to upgrade.
 *   - No model name, timer or image toolbar: Agentic Chat never names its
 *     models, and there is no image for a toolbar to act on.
 *
 * Not used for hard blocks (policy, child safety — PolicyNotice) nor when
 * Mature content is on (the automatic Unfiltered retry and its button).
 */

import { TriangleAlert } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useCardActions } from "./card-actions";
import { openSubscriptionPage } from "@/lib/billing/subscription-nav";
import { GEN_BUTTON, GEN_CENTER, GEN_ON_ART_SOFT, GenerationCard } from "@/components/chat/generation-card-shell";

export function MatureBlockedCard({ openPrivacy }) {
  const { t } = useTranslation("agents");
  const { signedIn, requireSignIn, matureAllowed } = useCardActions();
  // A guest never gets Privacy: they can't turn Mature content on without an account.
  const guest = signedIn === false;
  // A plan below Pro (known, not loading): Upgrade, not a Privacy switch it can't use. Not in the embed (no openPrivacy).
  const needsPro = !guest && matureAllowed === false && typeof openPrivacy === "function";
  const openPlans = () => openSubscriptionPage();
  const action = guest
    ? typeof requireSignIn === "function"
      ? { label: t("answerFooter.matureOff.signIn", "Sign in"), onClick: () => requireSignIn(), testId: "mature-blocked-signin" }
      : null
    : needsPro
      ? { label: t("answerFooter.matureOff.upgrade", "Upgrade"), onClick: openPlans, testId: "mature-blocked-upgrade" }
      : typeof openPrivacy === "function"
      ? { label: t("answerFooter.matureOff.turnOn", "Turn on Mature content"), onClick: openPrivacy, testId: "mature-blocked-open" }
      : null;
  const body = guest
    ? t("answerFooter.matureOff.bodyGuest", "Sign in to turn on Mature content and retry with Unfiltered.")
    : needsPro
      ? t("answerFooter.matureOff.bodyPro", "Mature content is part of the Pro plan. Upgrade to turn it on and retry with Unfiltered.")
      : action
      ? t("answerFooter.matureOff.body", "Turn it on to retry with Unfiltered.")
      : t("answerFooter.matureOff.bodyPlain", "Turn on Mature content in Privacy to retry with Unfiltered.");
  return (
    <GenerationCard className="max-w-xl" role="status" data-testid="mature-blocked" data-signed-in={guest ? "0" : "1"} data-needs-pro={needsPro ? "1" : undefined}>
      <div className={`${GEN_CENTER} py-6`}>
        <TriangleAlert className="h-10 w-10 text-ink" strokeWidth={1.75} aria-hidden />
        <p className="text-base font-medium text-ink" data-testid="mature-blocked-title">
          {t("answerFooter.matureOff.title", "Mature content is off for this request")}
        </p>
        <p className={`text-sm ${GEN_ON_ART_SOFT}`}>{body}</p>
        {action ? (
          <button type="button" onClick={action.onClick} className={`${GEN_BUTTON.primary} sm:w-auto`} data-testid={action.testId}>
            {action.label}
          </button>
        ) : null}
      </div>
    </GenerationCard>
  );
}
