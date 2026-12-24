/**
 * Monthly or yearly — the billing period a plan is bought on.
 * ------------------------------------------------------------------
 * The values are the API's own, not ours: GET /subscriptions/plans
 * reports `billing_interval` as "month", "year", or null, and those
 * strings are what this module hands around. Inventing a second
 * vocabulary ("monthly"/"annual") would mean translating at every
 * boundary, and a translation that is missed somewhere is a plan priced
 * one way and billed another.
 *
 * ⚠️ null IS NOT A THIRD PERIOD. Only the Free row carries it, and Free
 * is presentational here (see lib/billing/plan-pricing.js — the API
 * prices it at $1.00 with a placeholder `stripe_price_id` of
 * "free_tier"). Nothing should branch on null; it is simply skipped.
 */

import { msg } from "@/lib/i18n/msg";

/** @typedef {"month"|"year"} BillingInterval */

export const BILLING_MONTHLY = "month";
export const BILLING_YEARLY = "year";

/** The two periods a plan can be bought on, in the order they are shown. */
export const BILLING_INTERVALS = [BILLING_MONTHLY, BILLING_YEARLY];

/** Segment labels for the toggle — msg() descriptors: render with tm(t, label). */
export const INTERVAL_LABELS = {
  [BILLING_MONTHLY]: msg("account:billing.interval.monthly", "Monthly"),
  [BILLING_YEARLY]: msg("account:billing.interval.yearly", "Yearly"),
};

/**
 * What goes after the price on a card.
 *
 * ⚠️ THE CURRENCY CODE IS NOT PART OF THIS, AND NO LONGER RENDERED AT
 * ALL. The card used to print `{currency}{period}` — "USD per month" —
 * and these labels replaced the whole of that string, so the price line
 * in components/subscription/subscription-plans.jsx dropped its
 * `{currency}` token in the same change. Re-adding one here would
 * produce "USD/Month"; re-adding the token there would produce the
 * same. `currency` survives in lib/billing/plans.js as plan metadata
 * that nothing currently reads.
 */
export const INTERVAL_PERIOD_SUFFIX = {
  [BILLING_MONTHLY]: msg("account:billing.interval.perMonth", "/Month"),
  [BILLING_YEARLY]: msg("account:billing.interval.perYear", "/Year"),
};

/** @param {string} [value] @returns {BillingInterval} month for anything unknown */
export function normaliseInterval(value) {
  return value === BILLING_YEARLY ? BILLING_YEARLY : BILLING_MONTHLY;
}
