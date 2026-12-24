"use client";

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { tx } from "@/lib/i18n/translate";
import { Modal } from "./modal";
import { DIALOG_ACTIONS, DIALOG_BTN_PRIMARY, DIALOG_BTN_SECONDARY } from "@/components/ui/dialog-frame";
import { LogIn, Sparkles } from "lucide-react";
import { GEN_BUTTON, GEN_ON_ART_SOFT, GenerationCard, GenerationCardHeader } from "@/components/chat/generation-card-shell";
import { SUBSCRIPTION_PATH } from "@/lib/billing/plans";
import { openSubscriptionPage } from "@/lib/billing/subscription-nav";
import { resetText } from "@/lib/agentic-v2/allowance";
import { isSoulThreadUpgrade, SOULS_CATALOG_PATH } from "@/lib/agentic-v2/souls";
import { isGuestSignInCode } from "@/lib/agentic-v2/guest-gates";
import { useSendGate } from "@/lib/chat/send-gate";
import { useThreadController } from "./runtime-provider";
import { NotEnoughCredits } from "./cards/not-enough-credits";

export const AGE_URL = "/api/agentic/v2/account/age";

/**
 * "See plans and prices": the plans PAGE, /subscription?from=here
 * (user, 2026-12-21 — the subscription popup is gone).
 */
export function PlansButton({ className, children, ...rest }) {
  return (
    <button type="button" className={className} onClick={() => openSubscriptionPage()} {...rest}>
      {children}
    </button>
  );
}

/** A guest's refusal that a free account fixes: what the in-thread reply says. */
function guestCopy(code) {
  const body = tx("agents:plan.upgrade.guest.body", "Sign in to keep going. It's free.");
  if (code === "no_credits" || code === "allowance_used") return { title: tx("agents:plan.upgrade.guest.creditsUsed", "You've used today's free credits"), body };
  return { title: tx("agents:plan.upgrade.guest.needsAccount", "This needs an account"), body };
}

/** The sheet's words for a refusal: {title, body} or null when it isn't one. */
export function upgradeCopy({ code, details = {}, toolTitle = null, signedIn = true } = {}, now = new Date()) {
  if (!signedIn && isGuestSignInCode(code)) return guestCopy(code);
  if (code === "allowance_used") {
    const { used, limit } = details;
    const reset = resetText(details.resets_at, now);
    const parts = [
      Number.isFinite(limit)
        ? tx("agents:plan.upgrade.allowance.includes", { count: limit, defaultValue_one: "The Free plan includes {{count}} run a day.", defaultValue_other: "The Free plan includes {{count}} runs a day." })
        : tx("agents:plan.upgrade.allowance.includesSome", "The Free plan includes a number of runs a day."),
      Number.isFinite(limit) ? tx("agents:plan.upgrade.allowance.used", "You've used {{used}} of {{limit}} today.", { used: Number.isFinite(used) ? Math.min(used, limit) : limit, limit }) : null,
      reset ? tx("agents:plan.upgrade.allowance.moreAt", "More {{reset}}.", { reset }) : tx("agents:plan.upgrade.allowance.moreTomorrow", "More tomorrow."),
      tx("agents:plan.upgrade.allowance.proNoLimit", "Pro has no daily run limit."),
    ];
    return {
      title: tx("agents:plan.upgrade.allowance.title", "You've used today's free runs"),
      body: parts.filter(Boolean).join(" "),
    };
  }
  if (code === "plan_required" || code === "upgrade_required" || code === "plan_limit") {
    return {
      title: toolTitle ? tx("agents:plan.upgrade.pro.toolTitle", "{{tool}} needs the Pro plan", { tool: toolTitle }) : tx("agents:plan.upgrade.pro.title", "This needs the Pro plan"),
      body: tx("agents:plan.upgrade.pro.body", "Upgrade to Pro to use it, along with every other tool and model here."),
    };
  }
  if (code === "soul_coming_soon") {
    return {
      title: tx("agents:plan.upgrade.soon.title", "Coming soon"),
      body: tx("agents:plan.upgrade.soon.body", "This Soul isn't available to chat yet. Browse the ones that are live, or check back later."),
    };
  }
  if (code === "soul_locked") {
    return {
      title: signedIn ? tx("agents:plan.upgrade.locked.titleUpgrade", "This Soul needs an upgrade") : tx("agents:plan.upgrade.locked.titleAccount", "This Soul needs an account"),
      body: signedIn
        ? tx("agents:plan.upgrade.locked.bodyUpgrade", "Sam, Atlas and Zoe have a 3-chat free preview. Upgrade to talk to the others, and to send pictures.")
        : tx("agents:plan.upgrade.locked.bodyAccount", "Sign in to talk. If you already have credits, this Soul opens for you."),
    };
  }
  if (code === "soul_trial_used" || code === "soul_trial_no_images") {
    const pictures = code === "soul_trial_no_images";
    return {
      title: pictures ? (signedIn ? tx("agents:plan.upgrade.trial.picturesUpgrade", "Pictures need an upgrade") : tx("agents:plan.upgrade.trial.picturesAccount", "Pictures need an account")) : tx("agents:plan.upgrade.trial.usedTitle", "You've used your 3 free Soul chats"),
      body: pictures
        ? signedIn
          ? tx("agents:plan.upgrade.trial.picturesBodyUpgrade", "The free preview is text only. Upgrade to send and receive pictures, and to talk to every Soul.")
          : tx("agents:plan.upgrade.trial.picturesBodyAccount", "Sign in to send pictures. If you already have credits, they work here.")
        : signedIn
          ? tx("agents:plan.upgrade.trial.usedBodyUpgrade", "Upgrade to keep talking to every Soul, with pictures.")
          : tx("agents:plan.upgrade.trial.usedBodyAccount", "Sign in to keep talking. If you already have credits, you continue from here."),
    };
  }
  return null;
}

/** Shown in the thread when a refusal used to be a guest's (they have signed in since): their credits or their plan. */
function signedInCopy(code, details) {
  if (code === "no_credits") return { title: tx("agents:plan.upgrade.noCredits.title", "You're out of credits"), body: tx("agents:plan.upgrade.noCredits.body", "Top up or upgrade to keep going.") };
  return upgradeCopy({ code, details, signedIn: true });
}

/** Does this refusal belong in the thread, as the assistant's reply? (Soul trial/lock; a guest's limits.) */
export const isThreadUpgrade = (code) => isSoulThreadUpgrade(code) || isGuestSignInCode(code);

/** Soul trial/lock copy and a guest's "sign in to keep going", in the thread, as the assistant's reply. */
export function UpgradeReply({ code, details, turnId, pendingText }) {
  const { t } = useTranslation("agents");
  const { signedIn, requireSignIn } = useSendGate();
  const controller = useThreadController();
  const soul = isSoulThreadUpgrade(code);
  const copy = soul || !signedIn ? upgradeCopy({ code, details, signedIn }) : signedInCopy(code, details);
  const [open, setOpen] = useState(true);
  if (!copy || !isThreadUpgrade(code)) return null;
  function signIn() {
    // Only a Soul chat sends the question again after sign-in; elsewhere the words are back in the message box.
    const text = soul ? pendingText || controller?.getSnapshot?.()?.turns?.find((turn) => turn.id === turnId)?.user?.text : undefined;
    requireSignIn(typeof text === "string" ? text : undefined);
  }
  /* The generation-card standard (user, 2026-12-15), as the other Agentic
     cards: brand artwork, icon-tile header, soft body, Not now beside a
     wider brand-orange primary (the media-job card's Skip / Start). Every
     case of this reply wears it, Soul ones included. Copy and behaviour
     are unchanged; upgradeCopy (shared with UpgradeSheet) translates
     through tx(). */
  return (
    <GenerationCard className="max-w-xl" data-testid="soul-upgrade-reply" data-upgrade-code={code} data-signed-in={signedIn ? "1" : "0"}>
      <GenerationCardHeader icon={signedIn ? Sparkles : LogIn} title={copy.title} testId="soul-upgrade-title" />
      <p className={`text-sm leading-relaxed ${GEN_ON_ART_SOFT}`}>{copy.body}</p>
      {open && signedIn && code === "no_credits" ? <NotEnoughCredits /> : null}
      {open && !(signedIn && code === "no_credits") ? (
        <div className="flex flex-col items-center gap-3">
          <div className="grid w-full grid-cols-[minmax(0,1fr)_minmax(0,2fr)] gap-3">
            <button type="button" className={GEN_BUTTON.secondary} onClick={() => setOpen(false)} data-testid="soul-upgrade-dismiss">
              {t("plan.actions.notNow", "Not now")}
            </button>
            {code === "soul_coming_soon" ? (
              <a href={SOULS_CATALOG_PATH} className={GEN_BUTTON.primary} data-testid="soul-upgrade-catalog">
                {t("plan.actions.browseSouls", "Browse Souls")}
              </a>
            ) : signedIn ? (
              <PlansButton className={GEN_BUTTON.primary} data-testid="soul-upgrade-plans">
                {t("plan.actions.seePlansAndPrices", "See plans and prices")}
              </PlansButton>
            ) : (
              <button type="button" className={GEN_BUTTON.primary} onClick={signIn} data-testid="soul-upgrade-signin">
                {t("plan.actions.signIn", "Sign in")}
              </button>
            )}
          </div>
          {signedIn || code === "soul_coming_soon" ? null : (
            <a href={SUBSCRIPTION_PATH} className={`text-sm underline-offset-2 hover:underline ${GEN_ON_ART_SOFT}`} data-testid="soul-upgrade-plans">
              {t("plan.actions.seePlans", "See plans")}
            </a>
          )}
        </div>
      ) : null}
    </GenerationCard>
  );
}

export function UpgradeSheet({ code, details, toolTitle, onClose }) {
  const { t } = useTranslation("agents");
  const { signedIn, requireSignIn } = useSendGate();
  const copy = upgradeCopy({ code, details, toolTitle, signedIn });
  if (!copy) return null;
  // The plans are a page: the sheet closes as the reader leaves for it.
  const openPlans = () => {
    onClose?.();
    openSubscriptionPage();
  };
  const guest = !signedIn && isThreadUpgrade(code);
  return (
    <Modal title={copy.title} onClose={onClose} testId="upgrade-sheet">
      <p className="text-sm text-muted" data-testid="upgrade-sheet-body">
        {copy.body}
      </p>
      <div className={`mt-5 ${DIALOG_ACTIONS}`} data-testid="upgrade-sheet-actions">
        <button type="button" className={DIALOG_BTN_SECONDARY} onClick={onClose}>
          {t("plan.actions.notNow", "Not now")}
        </button>
        {code === "soul_coming_soon" ? (
          <a href={SOULS_CATALOG_PATH} className={DIALOG_BTN_PRIMARY} data-testid="upgrade-sheet-catalog">
            {t("plan.actions.browseSouls", "Browse Souls")}
          </a>
        ) : guest ? (
          <button type="button" className={DIALOG_BTN_PRIMARY} onClick={() => requireSignIn()} data-testid="upgrade-sheet-signin">
            {t("plan.actions.signIn", "Sign in")}
          </button>
        ) : (
          <button type="button" className={DIALOG_BTN_PRIMARY} onClick={openPlans} data-testid="upgrade-sheet-plans">
            {t("plan.actions.seePlansAndPrices", "See plans and prices")}
          </button>
        )}
      </div>
    </Modal>
  );
}

