/**
 * The cancellation survey's data: the questions, the cancel and the answers.
 * The page is app/cancellation-survey (components/subscription/cancellation-survey-page.jsx).
 * ------------------------------------------------------------------
 * All three calls are Studio's (NEXT_PUBLIC_AI_STUDIO_NODE_SERVER_URL) and
 * go through nodeServerAxios: signed in, they travel through this app's
 * /api/upstream/studio proxy, which adds `Bearer <token>` on the server
 * (lib/auth/upstream-routes.js lists them).
 *
 *   GET  /subscriptions/cancel-survey  → { success, message, data: <survey> }
 *   POST /subscriptions/cancel         (lib/billing/subscription.js)
 *   POST /subscriptions/cancel-survey  ← buildSubmitBody() (lib/survey/engine.js)
 *
 * ⚠️ THE QUESTIONS COME FROM THE API ONLY (user, 2026-12-22): no local copy,
 * no fallback. A failed load is shown as an error with "Try again".
 *
 * ⚠️ THE CANCEL HAPPENS HERE, NOT IN SETTINGS (user, 2026-12-22). The
 * Settings dialog only sends the reader to the survey; sending the last
 * answer cancels (cancelWithSurvey). Leaving the page cancels nothing.
 */

import nodeServerAxios from "@/lib/auth/node-server-axios";
import { cancelSubscription } from "@/lib/billing/subscription";
import { PLANS } from "@/lib/billing/plans";
import { cleanSurvey } from "@/lib/survey/engine";

export const CANCEL_SURVEY_PATH = "/subscriptions/cancel-survey";
/** The page Settings → Billing sends a reader to, to cancel. */
export const CANCELLATION_SURVEY_PAGE = "/cancellation-survey";

/** GET the questions, cleaned (lib/survey/engine.js). Throws when they can't be loaded or read. */
export async function getCancelSurvey({ signal } = {}) {
  const res = await nodeServerAxios.get(CANCEL_SURVEY_PATH, { signal });
  const survey = res.data?.success === false ? null : cleanSurvey(res.data?.data ?? null);
  if (!survey) throw new Error("The cancellation survey could not be read.");
  return survey;
}

/**
 * POST the answers, retrying once. Resolves true when the backend took
 * them, false when both tries failed. Sent after the cancel worked, so the
 * page shows "cancelled" either way and never an error for this.
 */
export async function submitCancelSurvey(body, { post = (b) => nodeServerAxios.post(CANCEL_SURVEY_PATH, b) } = {}) {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const res = await post(body);
      if (res?.data?.success !== false) return true;
    } catch (err) {
      // A 4xx will fail the same way again (no session, answers refused).
      const status = err?.response?.status;
      if (status && status >= 400 && status < 500) return false;
    }
  }
  return false;
}

/** `/cancellation-survey?plan=PRO&access_until=2027-12-19` — both optional. */
export function cancellationSurveyHref({ plan, accessUntil } = {}) {
  const params = new URLSearchParams();
  if (typeof plan === "string" && plan) params.set("plan", plan);
  const day = typeof accessUntil === "string" ? accessUntil.slice(0, 10) : "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(day)) params.set("access_until", day);
  const query = params.toString();
  return query ? `${CANCELLATION_SURVEY_PAGE}?${query}` : CANCELLATION_SURVEY_PAGE;
}

/**
 * The last step of the survey: cancel the subscription, then send the
 * answers. The cancel decides the result; the answers are best-effort
 * (submitCancelSurvey retries once and never throws), so a cancel that
 * worked is never reported as failed because the survey could not be sent.
 * A failed cancel throws (axios error) and sends nothing.
 *
 * @returns {Promise<{ subscription: object|null, surveySent: boolean }>}
 */
export async function cancelWithSurvey(body, { cancel = cancelSubscription, submit = submitCancelSurvey } = {}) {
  const subscription = await cancel();
  const surveySent = body?.answers?.length ? await submit(body) : false;
  return { subscription, surveySent };
}

const PAID_TIERS = new Set(PLANS.filter((p) => p.tier).map((p) => p.tier.toUpperCase()));

/**
 * Can this subscription be cancelled here? The same three checks as the
 * "Cancel Subscription" row in Settings → Billing (components/modals/
 * billing-tab.jsx: isUpgraded, !isCryptoSubscription, !cancelScheduled,
 * and canCancel's isActive), run by the page itself because it can be
 * opened without that button: a refresh after a cancel, Back, a bookmark,
 * a second tab.
 *
 *   "can-cancel"  a paid card plan, active, not already cancelling
 *   "cancelled"   already set to end at the period end
 *   "none"        no paid plan (Free), a crypto plan (nothing renews), or inactive
 *
 * @param {object|null} subscription  lib/billing/subscription.js getSubscription()
 * @returns {"can-cancel" | "cancelled" | "none"}
 */
export function cancelEligibility(subscription) {
  const tier = typeof subscription?.tier === "string" ? subscription.tier.toUpperCase() : "";
  if (!PAID_TIERS.has(tier)) return "none";
  if (subscription.cancelAtPeriodEnd) return "cancelled";
  // null = no Stripe subscription: paid with crypto (undefined = not published, assume card, as Settings does).
  if (subscription.stripeSubscriptionId === null) return "none";
  if (!subscription.isActive) return "none";
  return "can-cancel";
}
