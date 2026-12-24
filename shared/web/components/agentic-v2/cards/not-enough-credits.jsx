"use client";

import { useState } from "react";
import { TriangleAlert } from "lucide-react";
import { useTranslation } from "react-i18next";
import { shortOfCredits } from "@/lib/agentic-v2/money";
import { useCreditsRate, useUsage } from "@/lib/billing/usage-store";
import { useTopUpAccess } from "@/lib/billing/top-up-access";
import { CARD_BUTTON } from "./card-shell";
import { openSubscriptionPage } from "@/lib/billing/subscription-nav";
import { GEN_BUTTON, GEN_CENTER, GEN_ON_ART_SOFT, GenerationCard, GenerationCreditPanel } from "@/components/chat/generation-card-shell";

/** Is the balance short of this USD price in credits? False whenever the balance, the rate or the price is unknown. */
export function useShortOfCredits(usd) {
  const rate = useCreditsRate();
  const { usage } = useUsage();
  return shortOfCredits(usd, { remaining: usage?.remaining, rate });
}

/* The top-up panel pulls in the whole checkout (wallets included), so it loads on first click, not with the card. */
const loadTopUp = () => import("@/components/modals/upgrade-credits-modal").then((m) => m.UpgradeCreditsModal);

/** "Not enough credits" under a card whose price is over the balance, with Top up (the account menu's top-up panel).
 *  Free accounts see Upgrade instead, which goes to the plans page, /subscription (2026-12-21).
 *  `variant="prominent"` (the video card, which then hides its own buttons): the generation-card standard's
 *  credit panel (components/chat/generation-card-shell.jsx) — a red mark, a bold title, one line saying what
 *  to do, and a full-width brand Top up. The default inline line is unchanged (the approval card).
 *  `variant="card"` (a run that ended in no_credits): the whole card in the Mature card's look (user,
 *  2026-12-15) — the generation-card frame, centred warning mark, `title`, `hint` (else the top-up /
 *  upgrade line) and one brand-orange Top up / Upgrade.
 *  `upgradeOnly` (a picture refused for credits inside a run, 2026-12-15): always Upgrade, whatever the
 *  plan, to the plans page. */
export function NotEnoughCredits({ loadModal = loadTopUp, variant = "inline", title = null, hint = null, upgradeOnly = false }) {
  const { t } = useTranslation("agents");
  const [Modal, setModal] = useState(null);
  const [opening, setOpening] = useState(false);
  const access = useTopUpAccess();
  const offerUpgrade = upgradeOnly || access === "upgrade";
  async function open() {
    /* An upgrade is the plans PAGE, not a panel: nothing to load. */
    if (offerUpgrade) {
      openSubscriptionPage();
      return;
    }
    setOpening(true);
    try {
      const Loaded = await loadModal();
      setModal(() => Loaded);
    } catch (err) {
      console.error("[credits] could not open top-up:", err);
    } finally {
      setOpening(false);
    }
  }
  const action = offerUpgrade ? t("cards.credits.upgrade", "Upgrade") : t("cards.credits.topUp", "Top up");
  const actionHint = offerUpgrade ? t("cards.credits.upgradeHint", "Upgrade your plan to continue.") : t("cards.credits.topUpHint", "Top up your credits to continue.");
  if (variant === "card") {
    return (
      <GenerationCard className="max-w-xl" role="alert" data-testid="not-enough-credits" data-variant="card" data-offer={offerUpgrade ? "upgrade" : "top-up"}>
        <div className={`${GEN_CENTER} py-6`}>
          <TriangleAlert className="h-10 w-10 text-ink" strokeWidth={1.75} aria-hidden />
          <p className="text-base font-medium text-ink" data-testid="not-enough-credits-title">
            {title || t("cards.credits.notEnough", "Not enough credits")}
          </p>
          <p className={`text-sm ${GEN_ON_ART_SOFT}`}>{hint || actionHint}</p>
          <button type="button" onClick={open} disabled={opening} className={`${GEN_BUTTON.primary} sm:w-auto`} data-testid="top-up">
            {action}
          </button>
        </div>
        {Modal ? <Modal isOpen onClose={() => setModal(null)} /> : null}
      </GenerationCard>
    );
  }
  if (variant === "prominent") {
    return (
      <GenerationCreditPanel
        role="status"
        data-testid="not-enough-credits"
        data-variant="prominent"
        title={t("cards.credits.notEnough", "Not enough credits")}
        hint={actionHint}
        actionLabel={action}
        onAction={open}
        disabled={opening}
        buttonProps={{ "data-testid": "top-up" }}
      >
        {Modal ? <Modal isOpen onClose={() => setModal(null)} /> : null}
      </GenerationCreditPanel>
    );
  }
  return (
    <div role="status" className="mt-2 flex flex-wrap items-center gap-2 text-sm text-danger" data-testid="not-enough-credits">
      <span>{t("cards.credits.notEnough", "Not enough credits")}</span>
      <button type="button" className={CARD_BUTTON.secondary} onClick={open} disabled={opening} data-testid="top-up">
        {action}
      </button>
      {Modal ? <Modal isOpen onClose={() => setModal(null)} /> : null}
    </div>
  );
}
