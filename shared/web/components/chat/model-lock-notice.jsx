"use client";

/**
 * "That model needs a subscription" — shown above the composer.
 * ------------------------------------------------------------------
 * Raised when someone picks a premium model their plan does not cover.
 * Premium models are listed and clickable for everyone now; this is
 * what happens instead of the row being dead.
 *
 * ⚠️ THE SAME CARD AS THE GUEST DAILY-CAP NOTICE, in the same slot,
 * because it means the same kind of thing: a send that cannot happen
 * yet, with one action that fixes it. Two refusals that look unrelated
 * would read as two unrelated faults.
 *
 * ⚠️ AN INFO PANEL, NOT AN ERROR FRAME. Nothing has gone wrong — a
 * model simply is not included in this plan — so it carries the info
 * mark and tint rather than ErrorNotice's red alert badge. Same
 * reasoning as the cap notice; both now get it from one component,
 * so they cannot drift apart. See components/chat/info-notice.jsx.
 *
 * ⚠️ IT IS NOT A MODAL, AND THAT IS FORCED BY THE PICKER. The picker is
 * itself a modal at z-[200]; a notice rendered here while it was open
 * would sit underneath it. The picker closes on a refused pick, which is
 * also the honest signal that the selection did not take effect.
 */

import { useEffect, useRef } from "react";
import { openSubscriptionPage } from "@/lib/billing/subscription-nav";
import { openLoginModal } from "@/lib/auth/login-modal";
import { useUserPlan } from "@/lib/chat/plan-store";
import { useSendGate } from "@/lib/chat/send-gate";
import { clearModelLockAlert, useModelLockAlert } from "@/lib/chat/model-lock-store";
import { LOCK_ACTION_LABEL, LOCK_ACTION_LABEL_MSGS } from "@/lib/chat/model-lock-message";
import { useTranslation } from "react-i18next";
import { tm } from "@/lib/i18n/msg";
import { InfoNotice, InfoNoticeAction } from "./info-notice";

/**
 * ⚠️ A DIALOG NOW, NOT /subscription. This used to navigate to the
 * plans page — linkable and openable in a tab, which was the stated
 * reason — but it threw away the conversation the reader was in the
 * middle of to answer a question about billing. The popup keeps them
 * where they are, and is the same one Council and the Studio open.
 */

/**
 * @param {object} props
 * @param {() => void} [props.onUpgrade] The host's own upgrade action.
 *   Without one this goes to the plans page (openSubscriptionPage).
 */
export function ModelLockNotice({ onUpgrade }) {
  const { t } = useTranslation("chat");
  const alert = useModelLockAlert();
  const plan = useUserPlan();
  const { signedIn } = useSendGate();

  /**
   * The refusal stops being true when the reader signs in or changes
   * plan, so the notice goes with it.
   *
   * ⚠️ IT SKIPS ITS OWN FIRST RUN. This component is mounted for the
   * whole session and only renders when there is something to say, so an
   * unguarded effect would fire on mount — clearing an alert that had
   * just been raised by the click that caused it, before anyone saw it.
   * Only a CHANGE to these two values means anything here.
   */
  const previous = useRef(null);
  useEffect(() => {
    const now = `${signedIn}:${plan}`;
    if (previous.current !== null && previous.current !== now) {
      clearModelLockAlert();
    }
    previous.current = now;
  }, [signedIn, plan]);

  if (!alert) return null;

  const isGuest = alert.kind === "guest";

  return (
    <InfoNotice
      data-model-lock="true"
      action={
        <InfoNoticeAction
          data-model-lock-action={alert.kind}
          /* A guest signs in FIRST: they have no account, so no
           subscription to upgrade, and checkout would ask for one
           anyway. Signed-in readers go to the plans page. */
        onClick={() =>
          isGuest ? openLoginModal({ mode: "signup" }) : onUpgrade ? onUpgrade() : openSubscriptionPage()
        }
        >
          {LOCK_ACTION_LABEL_MSGS[alert.kind] ? tm(t, LOCK_ACTION_LABEL_MSGS[alert.kind]) : LOCK_ACTION_LABEL[alert.kind]}
        </InfoNoticeAction>
      }
    >
      {alert.message}
    </InfoNotice>
  );
}
