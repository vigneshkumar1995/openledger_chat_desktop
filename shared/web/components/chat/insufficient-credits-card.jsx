"use client";

/**
 * "You don't have enough credits for this one."
 * ------------------------------------------------------------------
 * Asked for on 2026-11-21 from two screenshots: the red error strip
 * ("Your credits have run out…") replaced, for generations, by a card
 * with a Top Up button in it.
 *
 * ⚠️ THE GENERATION-CARD STANDARD (user, 2026-12-12): the brand
 * artwork frame with the SAME prominent "Not enough credits" panel the
 * Agentic video card shows (GenerationCreditPanel), so running out of
 * credits looks the same everywhere. Image and video get the icon-tile
 * header; a text answer has no generation to name, so it shows the
 * panel alone.
 *
 * ⚠️ TWO ARRIVAL ROUTES, ONE CARD. It is rendered both when the balance
 * was checked BEFORE sending (lib/billing/required-credits.js) and when
 * the backend refused a send we could not price — 8 video and 14 image
 * models publish no price, so the second route is not an edge case, it
 * is the only route those models have. `required`/`available` are
 * therefore optional: the pre-send path knows the numbers and the
 * backend path does not.
 */

import { useState } from "react";
import { Image as ImageIcon, Video } from "lucide-react";

import { UpgradeCreditsModal } from "@/components/modals/upgrade-credits-modal";
import { formatCreditsCompact } from "@/lib/billing/usage";
import { useTopUpAccess } from "@/lib/billing/top-up-access";
import { GenerationCard, GenerationCardHeader, GenerationCreditPanel } from "./generation-card-shell";
import { useTranslation } from "react-i18next";
import { msg, tm } from "@/lib/i18n/msg";

/** Matches the account menu and PlanNotice, so one action has one name. */
const TOP_UP_LABEL = msg("chat:credits.topUp", "Top Up");
/** Free accounts are offered a plan instead (2026-12-11). The click is
 *  unchanged: UpgradeCreditsModal sends Free users to the plans page. */
const UPGRADE_LABEL = msg("chat:credits.upgrade", "Upgrade");

/**
 * What the card says.
 *
 * ⚠️ THE NOUN FOLLOWS THE KIND, because "generate this video" in front
 * of someone whose image was refused is a different claim, not a
 * cosmetic difference.
 */
function heading(t, kind, offerUpgrade) {
  if (offerUpgrade) {
    if (kind === "video") return t("chat:credits.outVideoFree", "Your credits have run out. Upgrade your plan to generate more videos.");
    if (kind === "image") return t("chat:credits.outImageFree", "Your credits have run out. Upgrade your plan to generate more images.");
    return t("chat:credits.outTextFree", "Your credits have run out. Upgrade your plan to continue the conversation.");
  }
  if (kind === "video") return t("chat:credits.outVideo", "Your credits have run out. Top up to generate more videos");
  if (kind === "image") return t("chat:credits.outImage", "Your credits have run out. Top up to generate more images.");
  return t("chat:credits.outText", "Your credits have run out. Top up your balance to continue the conversation.");
}

/**
 * The figures, when the pre-send check knew them.
 *
 * ⚠️ FLOORED THROUGH formatCreditsCompact, the same reader the sidebar
 * and the billing tab use. Rounding up here would print a balance the
 * account does not hold, which is the error that ends in a refused
 * spend — see the note in lib/billing/usage.js.
 */
function detail(t, { required, available }) {
  /**
   * ⚠️ THE REQUIREMENT ROUNDS UP, THE BALANCE ROUNDS DOWN, AND THEY
   * DISAGREE ON PURPOSE. formatCreditsCompact floors — right for a
   * balance, because telling someone they hold a credit they do not is
   * the error that ends in a refused spend. Floored, a real requirement
   * of 0.80 prints as "needs 0 credits", which reads as nonsense beside
   * a refusal. A requirement is a minimum, so it goes the other way.
   */
  const need = formatCreditsCompact(
    Number.isFinite(Number(required)) ? Math.ceil(Number(required)) : required,
  );
  const have = formatCreditsCompact(available);
  if (need === null || have === null) return null;
  return t("chat:credits.needHave", "This needs {{need}} credits and you have {{have}}.", { need, have });
}

/**
 * @param {object} props
 * @param {"image"|"video"|"text"} [props.kind]
 * @param {number|null} [props.required]   known only on the pre-send path
 * @param {number|null} [props.available]
 * @param {() => void} [props.onTopUp]  Opens the HOST's existing
 *   UpgradeCreditsModal. Studio already keeps one for its credits pill,
 *   and a second instance there would be a second portal and a second
 *   checkout for one purchase — the same rule PlanNotice follows.
 */
export function InsufficientCreditsCard({
  kind = "text",
  required = null,
  available = null,
  onTopUp,
}) {
  const { t } = useTranslation("chat");
  const [ownModalOpen, setOwnModalOpen] = useState(false);
  const offerUpgrade = useTopUpAccess() === "upgrade";
  const line = detail(t, { required, available });

  return (
    <>
      <GenerationCard className="mt-1 max-w-xl" role="alert" data-insufficient-credits={kind}>
        {kind === "image" || kind === "video" ? (
          <GenerationCardHeader
            icon={kind === "video" ? Video : ImageIcon}
            title={kind === "video" ? t("chat:generationCard.video", "Video") : t("chat:generationCard.image", "Image")}
          />
        ) : null}
        <GenerationCreditPanel
          title={t("chat:generationCard.notEnough", "Not enough credits")}
          hint={heading(t, kind, offerUpgrade)}
          /* Absent on the backend route, which never learns the numbers. */
          detail={line}
          actionLabel={tm(t, offerUpgrade ? UPGRADE_LABEL : TOP_UP_LABEL)}
          onAction={() => (onTopUp ? onTopUp() : setOwnModalOpen(true))}
        />
      </GenerationCard>

      {/* Only ever mounted when this card owns the modal — see onTopUp. */}
      {onTopUp ? null : (
        <UpgradeCreditsModal isOpen={ownModalOpen} onClose={() => setOwnModalOpen(false)} />
      )}
    </>
  );
}
