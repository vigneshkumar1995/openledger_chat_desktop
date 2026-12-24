/**
 * Subscription checkout.
 * ------------------------------------------------------------------
 * POST /subscriptions/checkout  { tier }   -> a Stripe checkout session
 *
 * `tier` is the gateway's own value and the API validates it as one of
 * [PRO, PRO+, ENTERPRISE], which is exactly what lib/billing/plans.js
 * carries on each plan.
 *
 * ⚠️ A TIER DOES NOT NAME ONE PRICE — `interval` IS WHAT PICKS THE ROW.
 * The backend publishes TWO enabled rows per tier — Pro is $20/month
 * (id 1) and $216/year (id 10) — so `{ tier: "PRO" }` alone is
 * ambiguous and something internal decides which one a bare request
 * gets. A yearly purchase therefore adds `interval: "year"`.
 *
 * ⚠️ THE KEY IS `interval`, NOT `billing_interval`, AND THAT COST A
 * FAILED CHECKOUT TO LEARN. GET /subscriptions/plans publishes the
 * field as `billing_interval`, so that is what this sent first, and on
 * 2026-11-02 a real signed-in attempt came back
 * `Validation error: "billing_interval" is not allowed`. The schema
 * refuses keys outside it, so the wrong name is not ignored — it fails
 * the whole request. The GET's spelling is not the POST's; do not
 * "correct" this back to match the payload it reads.
 *
 * ⚠️ CHECKOUT ONLY, BY REQUEST. /subscriptions/change is deliberately not
 * called from here. The API answers 409 for a user who already
 * subscribes ("Use /subscriptions/change to switch plans"), so an
 * existing paid subscriber CANNOT switch plan through this flow — that
 * 409 surfaces as an error instead. Restoring plan changes means calling
 * /subscriptions/change for that case again.
 *
 * Auth rides on nodeServerAxios, which attaches `Bearer <token>` from
 * the session cookie — no token is passed in by callers or hardcoded.
 *
 * ⚠️ NOT EMBEDDABLE. Stripe's hosted page refuses to run in an iframe
 * ("Stripe Checkout is not able to run in an iFrame"), enforced in
 * Stripe's own JS rather than by headers — so it looks framable until
 * you try. The app therefore sends the whole tab to Stripe
 * (components/chat/checkout-gate.jsx) and relies on the session's
 * success_url / cancel_url to come back. Genuine embedding would need a
 * session created with ui_mode:"embedded".
 *
 * ⚠️ The dev backend has issued LIVE sessions (cs_live_…) in the past,
 * so a completed checkout can charge a real card.
 */

import nodeServerAxios from "@/lib/auth/node-server-axios";
import { PAYMENT_CRYPTO, PAYMENT_UPI } from "./payment-methods";
import { BILLING_YEARLY } from "./billing-interval";
import { tx } from "@/lib/i18n/translate";

/**
 * The checkout URL from a response, whatever the API calls it.
 *
 * Deliberately tolerant: the success payload has not been observed —
 * the only account available for testing already subscribes, so
 * /checkout returns 409 for it and /change could not be called without
 * actually moving that account's plan.
 */
function readCheckoutUrl(payload) {
  const data = payload?.data ?? payload;
  return data?.checkout_url || data?.checkoutUrl || data?.url || null;
}

function readSessionId(payload) {
  const data = payload?.data ?? payload;
  return data?.session_id || data?.sessionId || data?.id || null;
}

/**
 * Create a checkout session for a tier.
 *
 * ⚠️ THE CARD REQUEST MUST STAY `{ tier }` AND NOTHING ELSE. Crypto adds
 * `payment_method: "crypto"` and UPI adds `payment_method: "upi"`; card
 * sends no such key at all — not even `"card"` — so the working card
 * flow keeps posting the exact body it always did. Sending a value the
 * API has not been asked to interpret is how a "harmless" addition
 * breaks a live payment path.
 *
 * Only the literal PAYMENT_CRYPTO / PAYMENT_UPI values add the field.
 * That matters because a click handler wired as `onClick={start}` hands
 * React's event object to the first parameter, and an event must never
 * be able to turn a card payment into another rail.
 *
 * @param {{ tier: string, interval?: string, paymentMethod?: string }} opts
 *   tier: "PRO" | "PRO+" | "ENTERPRISE"
 *   interval: BILLING_YEARLY to buy the annual row; anything else is
 *     monthly and adds no key at all
 *   paymentMethod: PAYMENT_CRYPTO or PAYMENT_UPI; anything else is card
 * @returns {Promise<{ checkoutUrl: string|null, sessionId: string|null }>}
 */
export async function startSubscription({ tier, interval, paymentMethod } = {}) {
  if (!tier) throw new Error("No subscription tier was given.");

  const body = { tier };
  if (paymentMethod === PAYMENT_CRYPTO || paymentMethod === PAYMENT_UPI) {
    body.payment_method = paymentMethod;
  }
  /**
   * ⚠️ ONLY THE YEARLY CASE ADDS THIS KEY, exactly as payment_method
   * does. A monthly purchase keeps posting the byte-identical body it
   * has always posted — no `interval: "month"`, nothing — so the
   * working, live payment path cannot be changed by this feature.
   *
   * ⚠️ `BILLING_YEARLY`, NOT `interval` — THE ARGUMENT IS NEVER THE
   * VALUE. Now that the parameter and the body key share a name,
   * `body.interval = interval` is the line this wants to become, and it
   * must not: a handler wired as `onClick={start}` hands React's event
   * object to the first parameter, and that object would go straight
   * into a billing request. The literal comparison below is what keeps
   * an event from turning a monthly purchase into an annual one, and
   * assigning the constant is what keeps one out of the value.
   *
   * Only the first half is testable: while the comparison is a literal,
   * `interval` IS "year" by the time this line runs, so the two spellings
   * produce identical bodies and no check can tell them apart. The
   * constant is defence-in-depth against someone loosening the
   * comparison later — covered by nothing, kept on purpose.
   */
  if (interval === BILLING_YEARLY) {
    body.interval = BILLING_YEARLY;
  }

  const res = await nodeServerAxios.post("/subscriptions/checkout", body);
  return {
    checkoutUrl: readCheckoutUrl(res.data),
    sessionId: readSessionId(res.data),
  };
}

/** Human-readable reason for a failed checkout. */
export function checkoutErrorMessage(err) {
  const status = err?.response?.status;
  if (status === 401) return tx("account:billing.checkout.errors.signIn", "Sign in to continue with payment.");
  if (status === 409) return tx("account:billing.checkout.errors.alreadySubscribed", "You already have an active subscription.");
  if (status === 429) return tx("account:billing.checkout.errors.tooMany", "Too many attempts — try again in a moment.");
  const apiMessage = err?.response?.data?.message;
  if (typeof apiMessage === "string" && apiMessage) return apiMessage;
  return err?.message || tx("account:billing.checkout.errors.start", "Couldn’t start checkout. Please try again.");
}
