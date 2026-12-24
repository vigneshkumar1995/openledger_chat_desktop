"use client";

/**
 * "Your credits are running low" / "this needs a paid plan".
 * ------------------------------------------------------------------
 * One strip above the composer for the two things that stop a reader
 * getting an answer for reasons of money: the balance is nearly gone,
 * or the feature is not in their plan. Shown on Classic Chat, Council
 * and the Image/Audio Studio.
 *
 * ⚠️ WARNING TONE, NOT INFO, AND NOT AN ERROR. Both of these are about
 * to stop something working, which is what warning means here — see the
 * TONES note in info-notice.jsx. ModelLockNotice stays info because a
 * model outside the plan is a fact about the catalogue, not a thing
 * running out. A failed request is still ErrorNotice.
 *
 * ⚠️ THE PLAN BRANCH COMES FIRST, AND THAT IS THE WHOLE BRIEF. On
 * Council and Studio a Free reader cannot use the feature at all, so
 * telling them their credits are low is advice about the wrong
 * problem — topping up would not let them in. They get the upgrade ask
 * instead. On Classic Chat there is no plan requirement, so the credit
 * line is the only thing this can say.
 *
 * ⚠️ IT DOES NOT POLL. useUsage() is a useSyncExternalStore over one
 * shared snapshot, and refreshUsage() is already called after every
 * chat reply, every Council run, every tool generation, on tab focus,
 * on plan change and on return from a top-up. Subscribing IS "updates
 * when the balance changes"; a timer here would add requests for an
 * answer the store is already handed.
 *
 * ⚠️ THE LOCK NOTICE OUTRANKS BOTH, same rule the daily cap follows: a
 * lock was raised by the reader's LAST ACTION, these are standing
 * conditions. Hidden, not cleared — nothing here touches either store.
 */

import { useEffect, useState } from "react";
import { UpgradeCreditsModal } from "@/components/modals/upgrade-credits-modal";
import { openSubscriptionPage } from "@/lib/billing/subscription-nav";
import { useTopUpAccess } from "@/lib/billing/top-up-access";
import { exactCreditsText, formatCreditsCompact } from "@/lib/billing/usage";
import { shouldWarnLowCredits } from "@/lib/billing/credit-warning";
import {
  dismissCreditNotice,
  resetCreditNoticeDismissal,
  useCreditNoticeDismissed,
} from "@/lib/billing/credit-notice-dismissal";
import { useUsage } from "@/lib/billing/usage-store";
import { useModelLockAlert } from "@/lib/chat/model-lock-store";
import { useUserPlan } from "@/lib/chat/plan-store";
import { useSendGate } from "@/lib/chat/send-gate";
import { InfoNotice, InfoNoticeAction } from "./info-notice";
import { Trans, useTranslation } from "react-i18next";
import { msg, tm } from "@/lib/i18n/msg";

/** Matches the account menu's own entry ("Top up credits"), shortened
 *  to fit a pill beside a sentence. */
const TOP_UP_LABEL = msg("chat:credits.topUp", "Top Up");
/** The same words as the Studio header's own button. */
const UPGRADE_LABEL = msg("chat:planNotice.upgrade", "Upgrade Plan");
/** What a Free account is told when its credits run low — the upgrade
 *  alert's own sentence, not a credit one (2026-12-11). Also appended by
 *  CreditBlockNotice for Free accounts. */
export const FREE_PLAN_MESSAGE = msg("chat:planNotice.freePlan", "You're on the Free plan. Upgrade to get more credits.");

/**
 * THE UPGRADE ALERT — one frame for every "this needs a plan" moment a
 * Free account meets: Compare, Studio, and (since 2026-12-11) a low
 * balance in Classic Chat, which used to offer a top-up.
 *
 * ⚠️ BLUE AND FULL SIZE, BY INSTRUCTION (2026-12-11): the owner asked
 * for the low-credit alert's look (tone "info", default size) on the
 * upgrade alert, so the two read as one design. It was amber "sm" —
 * the warning taxonomy in info-notice.jsx is overridden here the same
 * way the credit alert's own note records. Studio still passes
 * `compact` for its narrow columns.
 */
function UpgradeAlert({ message, onUpgrade, onDismiss = null, compact }) {
  const { t } = useTranslation("chat");
  return (
    <InfoNotice
      tone="info"
      compact={compact}
      data-plan-notice="upgrade"
      onDismiss={onDismiss}
      action={
        <InfoNoticeAction data-plan-notice-action="upgrade" onClick={onUpgrade}>
          {tm(t, UPGRADE_LABEL)}
        </InfoNoticeAction>
      }
    >
      {message}
    </InfoNotice>
  );
}

/**
 * @param {object} props
 * @param {boolean} [props.requiresPlan] This surface is Pro-and-above.
 *   A Free reader then gets the upgrade ask instead of the credit line.
 * @param {string} [props.upgradeMessage] What to say when they are not
 *   covered. Named by the caller because only the caller knows which
 *   feature is being refused.
 * @param {() => void} [props.onUpgrade] The host's own upgrade action.
 *   Without one this goes to the plans page (openSubscriptionPage).
 * @param {boolean} [props.compact] Narrow-column layout — see
 *   InfoNotice. Studio mounts it this way above each Generate button.
 * @param {() => void} [props.onTopUp] Opens an EXISTING
 *   UpgradeCreditsModal instead of the one this mounts. Studio already
 *   keeps one for its credits pill; a second instance there would be a
 *   second portal and a second checkout for one purchase.
 */
export function PlanNotice({ requiresPlan = false, upgradeMessage, onUpgrade, onTopUp, compact = false }) {
  const { t } = useTranslation("chat");
  const { signedIn } = useSendGate();
  const { isUpgraded, status: planStatus } = useUserPlan();
  const { usage, status: usageStatus } = useUsage();
  const lock = useModelLockAlert();
  const creditNoticeDismissed = useCreditNoticeDismissed();
  const [ownModalOpen, setOwnModalOpen] = useState(false);
  const topUpAccess = useTopUpAccess();

  /**
   * Signing out clears the dismissal, so signing back in shows the
   * warning again.
   *
   * ⚠️ ON SIGN-OUT, NOT ON SIGN-IN, AND NOT JUST ON LOAD. "Log in again
   * and it is back" cannot rely on a page load: the login modal
   * authenticates in place, so a reader who dismissed the notice,
   * logged out and logged back in would otherwise still be looking at a
   * hidden warning in the same tab. Resetting on the way out leaves the
   * flag clean for whoever signs in next — which also covers signing in
   * as a DIFFERENT account, whose balance is nothing to do with the one
   * that was dismissed.
   *
   * Runs on every mount of every PlanNotice; the store ignores a reset
   * when nothing is dismissed, so repeats cost nothing.
   */
  useEffect(() => {
    if (!signedIn) resetCreditNoticeDismissal();
  }, [signedIn]);

  if (lock) return null;
  /**
   * ⚠️ GUESTS GET NOTHING, ON ANY SURFACE. Studio is deliberately open
   * to them — they browse and configure, and the gate is at Generate —
   * so an upgrade banner before they have even signed in would refuse
   * something they have not been offered. They have no balance either.
   */
  if (!signedIn) return null;

  if (requiresPlan) {
    /* Still being told what the plan is. Rendering now would accuse a
       paying customer of being on Free because a fetch is in flight —
       the same reason the account menu waits before printing a plan
       name, and the same reason Studio's Generate lets the run through
       while status is not "ready". */
    if (planStatus !== "ready") return null;
    if (!isUpgraded) {
      return <UpgradeAlert message={upgradeMessage} onUpgrade={onUpgrade} compact={compact} />;
    }
  }

  /* ⚠️ FREE ACCOUNTS ARE OFFERED A PLAN, NOT A TOP-UP (2026-12-11):
     they get the upgrade alert below, never the credit one. "pending"
     keeps Top Up — a plan still loading is not Free. */
  const offerUpgrade = topUpAccess === "upgrade";
  const openTopUp = () => (onTopUp ? onTopUp() : setOwnModalOpen(true));
  /* The plans are a page (/subscription), not a popup: nothing to mount. */
  const openPlans = () => (onUpgrade ? onUpgrade() : openSubscriptionPage());
  const ownModal = offerUpgrade
    ? null
    : (!onTopUp ? <UpgradeCreditsModal isOpen={ownModalOpen} onClose={() => setOwnModalOpen(false)} /> : null);

  /* Closed by hand for this page load. Checked AFTER the plan branch
     above on purpose: the upgrade ask is not dismissable, so hiding it
     here would silence the wrong notice. */
  if (creditNoticeDismissed) return null;

  if (!shouldWarnLowCredits({ usage, status: usageStatus })) return null;

  /* Same trigger as the credit alert (a low balance) and still
     dismissable like it — the reader asked to be able to close the
     low-credit nag — but the upgrade alert's words and button. */
  if (offerUpgrade) {
    return (
      <>
        <UpgradeAlert message={tm(t, FREE_PLAN_MESSAGE)} onUpgrade={openPlans} onDismiss={dismissCreditNotice} compact={compact} />
        {ownModal}
      </>
    );
  }

  const remaining = usage.remaining;
  /* Floored, like every other credit figure in the app — never tell
     someone they hold a credit they cannot spend. The exact value goes
     on `title`, which is where the sidebar and billing tab put it. */
  const shown = formatCreditsCompact(remaining);
  const amount = t("planNotice.amount", {
    count: Math.floor(remaining),
    shown,
    defaultValue_one: "{{shown}} credit",
    defaultValue_other: "{{shown}} credits",
  });

  return (
    <>
      {/**
        * ⚠️ TONE "info" AND THE DEFAULT SIZE, BY INSTRUCTION — AND THAT
        * OVERRIDES THIS FRAME'S OWN TAXONOMY. The TONES note in
        * info-notice.jsx reserves "warning" for something ABOUT TO STOP
        * WORKING and names *this exact card* as the example ("the
        * credits are nearly gone"). A brief on 2026-11-23 asked for the
        * blue informational card instead, matching the guest-cap panel,
        * so appearance won. Recorded here rather than quietly lost: if
        * a later reader wonders why the canonical warning is blue, this
        * is why, and restoring amber is a two-token change.
        *
        * ⚠️ `size` IS GONE, NOT SET TO "md". The reference panel passes
        * no size at all, and the whole point of matching it is to take
        * its spacing and type — 15px at px-4 py-3.5, not the 13px strip
        * this used to draw.
        *
        * ⚠️ onDismiss STAYS. It is the one notice whose own header
        * sanctions an X — "a standing nag the reader may reasonably want
        * out of the way" — and the brief asked about appearance, not
        * about taking the control away.
        */}
      <InfoNotice
        tone="info"
        compact={compact}
        data-plan-notice="credits"
        data-credit-warning="true"
        onDismiss={dismissCreditNotice}
        action={
          <InfoNoticeAction
            data-credit-warning-action="top-up"
            onClick={openTopUp}
          >
            {tm(t, TOP_UP_LABEL)}
          </InfoNoticeAction>
        }
      >
        <Trans
          t={t}
          i18nKey="planNotice.low"
          defaults="Your credit balance is running low — <amount>{{amount}}</amount> remaining. Top up to avoid interruptions."
          values={{ amount }}
          components={{ amount: <span title={exactCreditsText(remaining)} className="tabular-nums" /> }}
        />
      </InfoNotice>
      {/* Only when this component owns the dialog. Cheap either way: it
          renders null while closed and fetches the pack catalogue only
          once opened (see ensureTopUpOptions). */}
      {ownModal}
    </>
  );
}
