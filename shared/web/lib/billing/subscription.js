/**
 * The user's subscription — the single source of truth for billing.
 * ------------------------------------------------------------------
 * GET /subscriptions/me ->
 *   { tier, name, is_active,
 *     plan:         { id, name, tier, price_usd, stripe_price_id, … },
 *     subscription: { status, current_period_start, current_period_end,
 *                     cancel_at_period_end, canceled_at,
 *                     stripe_subscription_id, … } }
 *
 * Auth rides on nodeServerAxios, which attaches `Bearer <token>` from the
 * session cookie — no token is passed in by callers or hardcoded.
 *
 * NO SUBSCRIPTION is a normal state, not an error: a free account gets a
 * 404 or an empty payload, and both normalise to `null` so callers treat
 * it as "on the free plan" rather than as a failed request.
 */

import nodeServerAxios from "@/lib/auth/node-server-axios";
import { normaliseInterval } from "./billing-interval";
import { tx } from "@/lib/i18n/translate";

/**
 * @typedef {object} Subscription
 * @property {string} tier          - "PRO" | "PRO+" | "ENTERPRISE"
 * @property {string} planName      - "Pro" / "Pro+" / "Max"
 * @property {string} status        - Stripe status, e.g. "active"
 * @property {boolean} isActive
 * @property {string|null} periodStart
 * @property {string|null} periodEnd
 * @property {boolean} cancelAtPeriodEnd
 * @property {string|null} canceledAt
 * @property {string|null} priceUsd
 * @property {string|null|undefined} stripeSubscriptionId - see stripeId()
 * @property {boolean} ageConfirmed  - the user confirmed they are 18+ (gates uncensored models)
 */

/**
 * THREE states, not two.
 *
 *   undefined  this payload does not publish the key. Nothing is known
 *              about how the plan was paid for.
 *   null       published as "" or null → no Stripe subscription → crypto.
 *   "sub_…"    a Stripe/card subscription.
 *
 * THIS endpoint is the primary source for it: /users/usage does not
 * carry the field, and reading its absence there as "empty" is what hid
 * the Cancel button from every card subscriber.
 *
 * @returns {string|null|undefined}
 */
function stripeId(source, key) {
  if (!source || !(key in source)) return undefined;
  const value = source[key];
  if (typeof value !== "string") return value == null ? null : undefined;
  return value.trim() || null;
}

/** The first source that PUBLISHES the key wins — `null` included. */
function firstPublished(...values) {
  for (const value of values) if (value !== undefined) return value;
  return undefined;
}

/** API payload -> the shape the UI reads. */
function adapt(payload) {
  const data = payload?.data ?? payload;
  if (!data || !data.tier) return null;

  const sub = data.subscription || {};
  return {
    tier: data.tier,
    /**
     * ⚠️ WITHOUT THIS THE UI CANNOT TELL PRO MONTHLY FROM PRO YEARLY,
     * and that was the whole bug. The plans screen compared TIER alone
     * — not because the comparison was careless, but because this
     * object carried nothing else to compare. A Pro Monthly subscriber
     * switching to the Yearly tab saw "Current Plan" on a plan they do
     * not have, with no way to buy it.
     *
     * ⚠️ READ FROM SEVERAL NESTINGS, like stripeSubscriptionId below.
     * The payload hoists some keys and nests others; this is tolerance
     * for where the value lives, NOT a guess at whether it exists.
     * `normaliseInterval` then collapses anything unexpected to
     * "month", so downstream only ever sees the two values it knows —
     * see lib/billing/billing-interval.js.
     */
    /**
     * ⚠️ UNDEFINED WHEN THE API PUBLISHES NOTHING — NOT "month".
     * normaliseInterval() collapses anything it does not recognise to
     * monthly, which is right for a stray value and WRONG for a missing
     * one: an account the backend never described would be asserted to
     * be monthly, and a yearly subscriber would then be told their
     * Yearly card is a switch and their Monthly card is current — the
     * reported bug, inverted. With undefined, no card claims to be the
     * current plan and every card offers its upgrade: redundant for one
     * of them, but never a lie about what somebody is paying for.
     */
    interval: (() => {
      const published = firstPublished(
        data.interval,
        sub.interval,
        data.plan?.billing_interval,
      );
      return published == null ? undefined : normaliseInterval(published);
    })(),
    planName: data.name || data.plan?.name || data.tier,
    status: sub.status || (data.is_active ? "active" : "inactive"),
    isActive: Boolean(data.is_active ?? sub.is_active),
    periodStart: sub.current_period_start || null,
    periodEnd: sub.current_period_end || null,
    cancelAtPeriodEnd: Boolean(sub.cancel_at_period_end),
    canceledAt: sub.canceled_at || null,
    priceUsd: data.plan?.price_usd ?? null,
    ageConfirmed: data.age_confirmed === true,
    // Both nestings, since the payload hoists some keys and nests others.
    stripeSubscriptionId: firstPublished(
      stripeId(sub, "stripe_subscription_id"),
      stripeId(data, "stripe_subscription_id"),
    ),
  };
}

/**
 * The signed-in user's subscription, or null when they have none.
 * @param {{ signal?: AbortSignal }} [opts]
 * @returns {Promise<Subscription|null>}
 */
export async function getSubscription({ signal } = {}) {
  try {
    const res = await nodeServerAxios.get("/subscriptions/me", { signal });
    return adapt(res.data);
  } catch (err) {
    // A free account legitimately has nothing here.
    if (err?.response?.status === 404) return null;
    throw err;
  }
}

/**
 * Cancel the active subscription.
 *
 * Takes no body — the account is identified by the bearer token alone.
 *
 * The response has not been observed (cancelling to see it would end a
 * real subscription), so the return is adapted through the same tolerant
 * path as GET /subscriptions/me and callers refresh from that endpoint
 * afterwards rather than trusting this payload's shape.
 *
 * @returns {Promise<Subscription|null>} the updated subscription, when returned
 */
export async function cancelSubscription() {
  const res = await nodeServerAxios.post("/subscriptions/cancel");
  return adapt(res.data);
}

/** Human-readable reason a billing call failed. */
export function subscriptionErrorMessage(err) {
  const status = err?.response?.status;
  if (status === 401) return tx("account:billing.subscription.errors.signIn", "Sign in to view your subscription.");
  if (status === 404) return tx("account:billing.subscription.errors.notFound", "No subscription found for this account.");
  const apiMessage = err?.response?.data?.message;
  if (typeof apiMessage === "string" && apiMessage) return apiMessage;
  return err?.message || tx("account:billing.subscription.errors.load", "Couldn’t load your subscription.");
}
