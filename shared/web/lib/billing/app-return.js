/**
 * Mobile checkout return — the hop from Stripe back into the HeyOpen app.
 * ------------------------------------------------------------------
 * Stripe only redirects to http(s) URLs, so a checkout started in the
 * mobile app cannot return to `heyopen://` directly. The app posts
 * `platform: "mobile"` to POST /subscriptions/checkout and the backend
 * then sets the session's return URLs to this site's /checkout/return:
 *
 *   success_url  {WEB}/checkout/return?status=success&app=1&session_id={CHECKOUT_SESSION_ID}
 *   cancel_url   {WEB}/checkout/return?status=cancelled&app=1
 *
 * That page hands the result to the app through the link built here.
 * The plan itself is granted by the backend's Stripe webhook, never by
 * this redirect — the link only brings the user back.
 */

/** Registered by the app on iOS and Android (app.json `scheme`). */
export const MOBILE_APP_SCHEME = "heyopen";
export const MOBILE_APP_NAME = "HeyOpen";

export const CHECKOUT_SUCCESS = "success";
export const CHECKOUT_CANCELLED = "cancelled";

/** "success" | "cancelled" | null — Stripe-side spellings tolerated. */
export function checkoutStatus(value) {
  const v = String(value || "").trim().toLowerCase();
  if (v === "success" || v === "succeeded" || v === "complete") return CHECKOUT_SUCCESS;
  if (v === "cancelled" || v === "canceled" || v === "cancel") return CHECKOUT_CANCELLED;
  return null;
}

/** Only a real Stripe Checkout session id is passed on to the app. */
function sessionIdParam(value) {
  const v = String(value || "").trim();
  return /^cs_(test|live)_[A-Za-z0-9]+$/.test(v) ? v : null;
}

/** heyopen://checkout?status=success&session_id=cs_… */
export function appCheckoutLink({ status, sessionId }) {
  const query = new URLSearchParams({ status });
  const id = sessionIdParam(sessionId);
  if (id) query.set("session_id", id);
  return `${MOBILE_APP_SCHEME}://checkout?${query.toString()}`;
}

export const ACCOUNT_DELETED = "deleted";

export function appAccountDeletedLink() {
  return `${MOBILE_APP_SCHEME}://account?status=${ACCOUNT_DELETED}`;
}
