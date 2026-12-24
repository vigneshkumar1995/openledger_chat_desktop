"use client";

/**
 * "Not enough credits for that message."
 * ------------------------------------------------------------------
 * The TEXT half of the insufficient-credits work. Image and video show
 * a card in the thread, where generation cards already live; a text
 * send that never happened has no row to hang a card on, so it reports
 * here — beside the composer, where PlanNotice and the guest daily cap
 * already report.
 *
 * ⚠️ DELIBERATELY NOT THE CARD. Putting a large card in the message
 * list for a turn that was never sent is the "limit as a chat reply"
 * pattern this codebase moved away from once already — see the header
 * of lib/chat/guest-limit-store.js.
 *
 * ⚠️ warning, NOT error. Nothing failed: the send was declined, and
 * there is a thing the reader can do about it in the notice itself.
 * Same tone as PlanNotice, whose low-balance warning this follows.
 */

import { useState } from "react";

import { UpgradeCreditsModal } from "@/components/modals/upgrade-credits-modal";
import { useCreditBlock } from "@/lib/billing/credit-block-store";
import { useTopUpAccess } from "@/lib/billing/top-up-access";
import { formatCreditsCompact } from "@/lib/billing/usage";
import { InfoNotice, InfoNoticeAction } from "./info-notice";
import { FREE_PLAN_MESSAGE } from "./plan-notice";
import { useTranslation } from "react-i18next";
import { msg, tm } from "@/lib/i18n/msg";

/** The same word PlanNotice and the account menu use. */
const TOP_UP_LABEL = msg("chat:credits.topUp", "Top Up");
/** Free accounts get the upgrade alert instead (2026-12-11): its blue
 *  frame, its "Upgrade Plan" button and its sentence after this one's.
 *  The click is unchanged — UpgradeCreditsModal sends Free users to the
 *  plans page. Same label as PlanNotice's upgrade alert. */
const UPGRADE_LABEL = msg("chat:planNotice.upgrade", "Upgrade Plan");

export function CreditBlockNotice({ onTopUp, compact = false }) {
  const { t } = useTranslation("chat");
  const { blocked, required, available } = useCreditBlock();
  const [ownModalOpen, setOwnModalOpen] = useState(false);
  const offerUpgrade = useTopUpAccess() === "upgrade";

  if (!blocked) return null;

  /* Floored, like every other credit figure in the app — never print a
     credit the account does not hold. */
  const need = formatCreditsCompact(required);
  const have = formatCreditsCompact(available);

  return (
    <>
      <InfoNotice
        tone="info"
        size={offerUpgrade ? "md" : "sm"}
        compact={compact}
        data-credit-block="true"
        data-plan-notice={offerUpgrade ? "upgrade" : undefined}
        action={
          <InfoNoticeAction
            data-credit-block-action={offerUpgrade ? "upgrade" : "top-up"}
            onClick={() => (onTopUp ? onTopUp() : setOwnModalOpen(true))}
          >
            {tm(t, offerUpgrade ? UPGRADE_LABEL : TOP_UP_LABEL)}
          </InfoNoticeAction>
        }
      >
        {need !== null && have !== null
          ? t("creditBlock.needHave", "More credits are needed to send this — it needs {{need}} and you have {{have}}.", { need, have })
          : t("creditBlock.generic", "More credits are needed to send this message.")}
        {offerUpgrade ? ` ${tm(t, FREE_PLAN_MESSAGE)}` : null}
      </InfoNotice>
      {onTopUp ? null : (
        <UpgradeCreditsModal isOpen={ownModalOpen} onClose={() => setOwnModalOpen(false)} />
      )}
    </>
  );
}
