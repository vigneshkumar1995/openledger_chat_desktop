/**
 * What a plan card's button is for the signed-in reader: the one rule
 * Manage Subscription (components/subscription/subscription-plans.jsx)
 * and the landing pricing cards (components/landing/plan-action.jsx)
 * both follow, so the two can never disagree about which plan is yours.
 *
 * A plan is identified by tier AND billing period: Pro Monthly and Pro
 * Yearly are different purchases (see lib/billing/plan-pricing.js).
 * `currentInterval` may be undefined while the subscription loads; then
 * no card claims to be current.
 */
import { planRank } from "./plans";

/**
 * @param {{ plan: object, currentPlanId: string|null, currentInterval?: string, interval: string }} args
 * @returns {{ purchasable: boolean, currentPlan: boolean, switchInterval: boolean, included: boolean, noSwitch: boolean }}
 */
export function planButtonState({ plan, currentPlanId, currentInterval, interval }) {
  // Free is the only plan with no tier, so the only one never bought.
  const purchasable = Boolean(plan.tier) && !plan.contactSales;
  const sameTier = plan.id === currentPlanId;
  // Free is never billed, so it has no period to match: on Free, it is current.
  const currentPlan = sameTier && (!plan.tier || currentInterval === interval);
  const switchInterval = sameTier && !currentPlan && purchasable;
  const included = !sameTier && planRank(plan.id) < planRank(currentPlanId);
  // A yearly subscriber is not offered "Switch to Monthly" (user,
  // 2026-12-18): that card shows "Current Plan (Yearly)", inert.
  // Monthly → yearly still shows.
  const noSwitch = switchInterval && currentInterval === "year" && interval === "month";
  return { purchasable, currentPlan, switchInterval, included, noSwitch };
}
