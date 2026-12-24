/**
 * Subscription plans — the single definition used across the app.
 * ------------------------------------------------------------------
 * Before this existed the same plan went by three names depending on
 * where you looked (billing called it "Signature", the account menu
 * called it "Pro Plan", the upgrade modal called it "Signature"), so
 * every surface now reads from here.
 *
 * `tier` is the value the MODEL gateway publishes as `subscription_tier`
 * ("PRO" / "PRO+" / "ENTERPRISE"). Keeping it on the plan is what lets
 * model access be decided by comparing the two, rather than by a second
 * mapping that could drift from this list.
 *
 * Checkout is driven by `tier`, not by a price in this file: the API
 * prices each tier itself (POST /subscriptions/checkout takes only the
 * tier). A plan with no tier — Free — is presentational, as is
 * Enterprise, which stays a sales conversation by choice.
 *
 * ⚠️ `price` here is a FALLBACK, not the source of truth. The cards
 * render what GET /subscriptions/plans reports — see
 * lib/billing/plan-pricing.js — and only fall back to these literals
 * when that request fails, so a card is never blank or priceless.
 *
 * They are literals at all because hand-syncing them failed twice: Pro+
 * once advertised $100 while Stripe charged $40, and the backend was
 * repriced from $20/$40 to $19/$39 inside a single day. Keep them
 * roughly current as a safety net, but the API is what users are shown
 * and what they are actually billed.
 *
 * Free is intentionally a LITERAL, never the API's number: that row is
 * priced at $1.00 with a placeholder `stripe_price_id` of "free_tier"
 * and is not a real charge, so rendering it would advertise a $1 free
 * plan. The literal reads "$0" (it was "Free" until the content review
 * asked for a price), and `tier: null` is what keeps the live-price
 * lookup from ever overwriting it.
 *
 * Enterprise IS self-serve now. It used to carry `contactSales: true`,
 * which routed its card to an enquiry form instead of checkout — the
 * note here said turning that into self-serve would be "a product
 * change, not a price correction", and it was: the product change was
 * asked for on 2026-11-14.
 *
 * Nothing had to be built for it. The backend has sold the tier all
 * along — GET /subscriptions/plans returns ENTERPRISE at $199/month AND
 * $2149/year, both `is_enabled` with real stripe_price_ids, exactly like
 * PRO and PRO+ — so dropping the flag was the whole change and the card
 * now takes the same checkout path as every other paid plan.
 *
 * Re-check whenever the backend repricing lands; that endpoint is the
 * authority and these should eventually be read from it.
 */

import { APP_NAME } from "@/lib/brand";
import { msg } from "@/lib/i18n/msg";

/**
 * The plans page — the one way to the plans, in the web app and from the
 * mobile app. Every in-app Upgrade / See plans control navigates here
 * through openSubscriptionPage() (lib/billing/subscription-nav.js); the
 * subscription popup was removed on 2026-12-21.
 *
 * Named rather than written out at the point of use so the route has one
 * definition to change, and so a search for it finds the page, this
 * constant, and whatever hands it to the mobile client.
 */
export const SUBSCRIPTION_PATH = "/subscription";

/**
 * `subtitle`, `features[].text` and `features[].subtext` are msg()
 * descriptors (lib/i18n/msg.js): render them with tm(t, …), and key a
 * feature by `feature.text.key`; `strong: true` bolds a feature (the
 * "Everything in …, plus:" lead line). `name` is the plan's proper name and
 * `period` is still plain English.
 */
export const PLANS = [
  {
    id: "free",
    name: "Free",
    tier: null, // no gateway tier — the baseline everyone has
    price: "$0",
    subtitle: msg("account:plans.free.subtitle", "Explore HeyOpen with essential AI features."),
    /* The heading above the bullets. Free has no credit allowance. */
    usage: { text: msg("account:plans.usage.limited", "Limited daily usage") },
    features: [
      { text: msg("account:plans.features.limitedConversations", "Limited daily conversations") },
      { text: msg("account:plans.features.limitedToolsAccess", "Limited AI tools access") },
      { text: msg("account:plans.features.exploreSouls", "Explore AI Souls") },
      { text: msg("account:plans.features.webSearch", "Web search") },
    ],
  },
  {
    id: "pro",
    name: "Pro",
    tier: "PRO",
    price: "$12.99",
    currency: "USD",
    period: " per month",
    subtitle: msg("account:plans.pro.subtitle", "More access, more tools, and greater flexibility."),
    /* Paid plans: "N credits / month", N from the API's monthly
       credits_allowance (see planCredits); this is the fallback. */
    usage: { credits: 300 },
    buttonPrimary: true,
    features: [
      { text: msg("account:plans.features.inclFree", "Everything in Free, plus:"), strong: true },
      { text: msg("account:plans.features.videoWithCredits", "Generate video with credits") },
      { text: msg("account:plans.features.imagesPerDay", "1,000 images per day") },
      { text: msg("account:plans.features.frontierModels", "Use frontier image and text models with credits") },
      { text: msg("account:plans.features.soulsConversations", "Access to AI Souls conversations") },
      { text: msg("account:plans.features.toolsCount", "Access to 150+ AI tools for text, images") },
    ],
  },
  {
    id: "pro_plus",
    name: "Pro+",
    tier: "PRO+",
    price: "$49.99",
    currency: "USD",
    period: " per month",
    subtitle: msg("account:plans.proPlus.subtitle", "Higher limits, more power, and priority access."),
    usage: { credits: 4000 },
    buttonPrimary: true,
    highlight: true,
    features: [
      { text: msg("account:plans.features.inclPro", "Everything in Pro, plus:"), strong: true },
      { text: msg("account:plans.features.higherLimits", "Higher platform usage limits") },
      { text: msg("account:plans.features.priorityTools", "Priority access to AI tools") },
      { text: msg("account:plans.features.prioritySouls", "Priority access to new AI Souls") },
      { text: msg("account:plans.features.rollover2", "2-month credit rollover") },
    ],
  },
  {
    /* id and tier stay "enterprise"/ENTERPRISE (what checkout and the
       backend key on); the plan is sold as "Max" (was "Pro Max" until 2026-12-14). */
    id: "enterprise",
    name: "Max",
    tier: "ENTERPRISE",
    price: "$149.99",
    currency: "USD",
    period: " per month",
    subtitle: msg("account:plans.enterprise.subtitle", "Our most advanced plan with the highest limits and early access."),
    usage: { credits: 14000 },
    /* ⚠️ NO `contactSales` HERE ANY MORE — see the note at the top of
       this file. The flag itself still works; no plan sets it today. */
    buttonPrimary: true,
    features: [
      { text: msg("account:plans.features.inclProPlus", "Everything in Pro+, plus:"), strong: true },
      { text: msg("account:plans.features.highestLimits", "Highest platform usage limits") },
      { text: msg("account:plans.features.highestConcurrent", "Highest concurrent generation limits") },
      { text: msg("account:plans.features.earlyModels", "Early access to experimental AI models") },
      { text: msg("account:plans.features.rollover3", "3-month credit rollover") },
    ],
  },
];

/**
 * The usage heading above a plan's bullets, as a msg() descriptor:
 * Free's "Limited daily usage", or "N credits / month" for a paid plan.
 * @param {object} plan - a PLANS entry
 * @param {number|null} [liveCredits] - the API's monthly credits_allowance
 */
export function planUsage(plan, liveCredits = null) {
  if (!plan?.usage) return null;
  if (plan.usage.text) return plan.usage.text;
  const n = Number.isFinite(liveCredits) && liveCredits > 0 ? liveCredits : plan.usage.credits;
  return msg("account:plans.usage.credits", "{{credits}} credits / month", { credits: Number(n).toLocaleString("en-US") });
}

/**
 * The plan a browser starts on.
 *
 * ⚠️ DEVELOPMENT DEFAULT — "pro", not "free", because no model currently
 * publishes a Free `subscription_tier`, so a Free default would show
 * every model locked and leave chat unusable. Put this back to "free"
 * once free-tier models exist, or once a real subscription API reports
 * the user's actual plan (see lib/chat/plan-store.js).
 */
export const DEFAULT_PLAN_ID = "pro";

/**
 * Position in the ladder — PLANS is ordered cheapest first, so this is
 * what tells an upgrade from a plan already included in the current one.
 * @returns {number} -1 for an unknown id
 */
export function planRank(id) {
  return PLANS.findIndex((p) => p.id === id);
}

/** @param {string} [id] @returns {object} the plan, or Free for anything unknown */
export function getPlan(id) {
  return PLANS.find((p) => p.id === id) || PLANS[0];
}

/** Display name for a plan id ("Pro+"). */
export function planName(id) {
  return getPlan(id).name;
}

/**
 * The gateway tier a plan grants, or null for Free.
 * Used by the model picker to decide what is unlocked.
 */
export function planTier(id) {
  return getPlan(id).tier;
}
