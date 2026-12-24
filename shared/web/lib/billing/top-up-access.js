"use client";

/**
 * Who may buy a credit top-up (owner request 2026-12-11).
 * ------------------------------------------------------------------
 * Free accounts are offered a plan, never a top-up: the Top Up buttons
 * become Upgrade (opening the plans dialog), the account menu's "Top up
 * credits" row and Settings → Billing's Extra Credits card are hidden.
 * Paid accounts are unchanged.
 *
 *   "top-up"   paid plan, confirmed by GET /subscriptions/me
 *   "upgrade"  Free, confirmed — offer plans instead
 *   "pending"  the plan is still loading or the lookup failed
 *
 * ⚠️ "pending" IS NOT FREE. Treating it as Free would tell a paying
 * customer to upgrade while a fetch is in flight — the same trap the
 * account menu and Studio's Generate guard. Buttons keep their old
 * Top Up behaviour while pending; rows and cards that only exist for
 * paid accounts (menu row, Extra Credits) wait for "top-up".
 *
 * The /credits page (the mobile app's checkout handoff) is deliberately
 * NOT gated — owner decision, same day.
 */

import { useUserPlan } from "@/lib/chat/plan-store";

/** @returns {"top-up"|"upgrade"|"pending"} */
export function topUpAccess({ status, isUpgraded }) {
  if (status !== "ready") return "pending";
  return isUpgraded ? "top-up" : "upgrade";
}

export function useTopUpAccess() {
  const { status, isUpgraded } = useUserPlan();
  return topUpAccess({ status, isUpgraded });
}
