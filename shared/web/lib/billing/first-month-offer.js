/**
 * First-month offer: a DISPLAY-ONLY promotional price for monthly plans.
 * ------------------------------------------------------------------
 * ⚠️ TEMPORARY, AND THE BACKEND DOES NOT APPLY IT YET (user, 2026-12-15).
 * The cards show e.g. ~~$12.99~~ $9.99 "23% off your first month", but
 * checkout is untouched: POST /subscriptions/checkout still sends the
 * same { tier } body and Stripe charges the regular price until the
 * payment flow supports the offer. Keep NEXT_PUBLIC_FIRST_MONTH_OFFER_ENABLED
 * off in production until it does.
 *
 * Switched by NEXT_PUBLIC_FIRST_MONTH_OFFER_ENABLED: exactly "true" turns
 * it on; unset, "false" or anything else leaves every price as it was.
 * NEXT_PUBLIC_ because the plans dialog and the Go Pro card run in the
 * browser, so it is fixed at build time.
 *
 * The offer prices and percentages are hard-coded here because the
 * backend sends none. The struck-through "regular" price is still the
 * live one from GET /subscriptions/plans. To remove the offer, delete
 * this file's callers or switch the variable off.
 *
 * Used by: components/subscription/subscription-plans.jsx (dialog and
 * /subscription), components/subscription/billing-cycle-choice.jsx
 * (checkout), components/landing/data.js + sections/pricing.jsx (landing),
 * components/tools-hub/shell/upgrade-flash.jsx (Go Pro card).
 */

import { BILLING_MONTHLY } from "./billing-interval";

/** True when the offer is switched on for this build. */
export function firstMonthOfferEnabled(flag = process.env.NEXT_PUBLIC_FIRST_MONTH_OFFER_ENABLED) {
  return String(flag ?? "").trim().toLowerCase() === "true";
}

/** Gateway tier -> the first month's price (USD) and the advertised saving. */
export const FIRST_MONTH_OFFERS = Object.freeze({
  PRO: Object.freeze({ priceUsd: 9.99, percent: 23 }),
  "PRO+": Object.freeze({ priceUsd: 34.99, percent: 30 }),
  ENTERPRISE: Object.freeze({ priceUsd: 97.99, percent: 35 }),
});

/** "$9.99" (same shape as formatPlanPrice in plan-pricing.js). */
const usd = (n) => (Number.isInteger(n) ? `$${n}` : `$${n.toFixed(2)}`);

/**
 * The offer for one monthly card, or null when the normal price shows.
 *
 * @param {object} args
 * @param {string|null} args.tier      "PRO" | "PRO+" | "ENTERPRISE" (Free: null)
 * @param {string} args.interval       the period the card shows; only monthly gets it
 * @param {string|null} [args.regularPrice]  the price it replaces, as shown ("$12.99")
 * @param {boolean} [args.isCurrentPlan]     the reader already pays for this plan
 * @param {boolean} [args.enabled]     override for tests; defaults to the env switch
 * @returns {{ price: string, priceUsd: number, percent: number, regular: string|null } | null}
 */
export function firstMonthOffer({ tier, interval, regularPrice = null, isCurrentPlan = false, enabled = firstMonthOfferEnabled() } = {}) {
  if (!enabled || interval !== BILLING_MONTHLY || !tier || isCurrentPlan) return null;
  const offer = FIRST_MONTH_OFFERS[String(tier).toUpperCase()];
  if (!offer) return null;
  return { price: usd(offer.priceUsd), priceUsd: offer.priceUsd, percent: offer.percent, regular: regularPrice || null };
}
