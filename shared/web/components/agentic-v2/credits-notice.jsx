"use client";

/**
 * Agentic Chat's "out of credits" notice above the composer (user,
 * 2026-12-15), in Quick Chat's design: the blue upgrade alert of
 * components/chat/plan-notice.jsx / credit-block-notice.jsx, built from the
 * same shared InfoNotice frame (imported, never edited here).
 *
 *   Free plan   "You're on the Free plan. Upgrade to get more credits." + Upgrade Plan
 *   paid plan   "You've run out of credits." + Top Up
 *
 * Both open UpgradeCreditsModal, as Quick Chat's notice does: it sends a
 * Free account to the plans page and shows a paid one the top-up. It loads on
 * the first press (it pulls in the whole checkout), like not-enough-credits.jsx.
 * ✕ is the old banner's Dismiss (clears the run error).
 *
 * Every word is an existing, translated string: Quick Chat's chat:planNotice.*
 * and chat:credits.topUp, and the Agentic error card's own no-credits line.
 */

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { InfoNotice, InfoNoticeAction } from "@/components/chat/info-notice";
import { FREE_PLAN_MESSAGE } from "@/components/chat/plan-notice";
import { useTopUpAccess } from "@/lib/billing/top-up-access";
import { msg, tm } from "@/lib/i18n/msg";

const UPGRADE_LABEL = msg("chat:planNotice.upgrade", "Upgrade Plan");
const TOP_UP_LABEL = msg("chat:credits.topUp", "Top Up");
const OUT_OF_CREDITS = msg("agents:cards.error.noCredits", "You've run out of credits.");

const loadTopUp = () => import("@/components/modals/upgrade-credits-modal").then((m) => m.UpgradeCreditsModal);

export function AgenticCreditsNotice({ onDismiss, loadModal = loadTopUp }) {
  const { t } = useTranslation(["agents", "chat"]);
  const offerUpgrade = useTopUpAccess() === "upgrade";
  const [Modal, setModal] = useState(null);
  const [opening, setOpening] = useState(false);
  async function open() {
    if (opening) return;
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
  // px-4 = the composer's own gutter, so the notice edges line up with the card (user, 2026-12-15).
  return (
    <div className="mx-auto mb-2 w-full max-w-3xl px-4" data-testid="agentic-credits-notice" data-offer={offerUpgrade ? "upgrade" : "top-up"}>
      <InfoNotice
        tone="info"
        data-plan-notice={offerUpgrade ? "upgrade" : undefined}
        onDismiss={onDismiss}
        action={
          <InfoNoticeAction data-credit-block-action={offerUpgrade ? "upgrade" : "top-up"} onClick={open}>
            {tm(t, offerUpgrade ? UPGRADE_LABEL : TOP_UP_LABEL)}
          </InfoNoticeAction>
        }
      >
        {tm(t, offerUpgrade ? FREE_PLAN_MESSAGE : OUT_OF_CREDITS)}
      </InfoNotice>
      {Modal ? <Modal isOpen onClose={() => setModal(null)} /> : null}
    </div>
  );
}
