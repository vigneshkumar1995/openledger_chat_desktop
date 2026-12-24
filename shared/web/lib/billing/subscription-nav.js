/**
 * Every "Upgrade" / "See plans" control in the app leads to the PAGE.
 * ------------------------------------------------------------------
 * The plans used to open as a popup (subscription-modal.jsx, deleted
 * 2026-12-21 on the user's request). Now there is one way in, the
 * /subscription route, and the reader's place travels in `?from=` so the
 * page can offer a Back link to exactly where they were.
 *
 *   openSubscriptionPage()                         → /subscription?from=<here>
 *   openSubscriptionPage({ plan: "pro" })          → …&plan=pro (checkout opens)
 *   openSubscriptionPage({ interval: "year" })     → …&interval=year
 *   openSubscriptionPage({ returnTo: "/chat" })    → Back goes to /chat
 *
 * ⚠️ THE ARGUMENT IS OPTIONAL AND OFTEN AN EVENT. Callers pass this
 * straight to onClick, so only real strings are read from it.
 *
 * It navigates through the same App Router push the sign-in page uses
 * (lib/auth/login-modal.js), so the session and in-memory stores survive.
 */
import { returnTarget } from "@/lib/auth/auth-page";
import { herePath, navigateInApp } from "@/lib/auth/login-modal";
import { BILLING_MONTHLY, BILLING_YEARLY } from "./billing-interval";
import { SUBSCRIPTION_PATH } from "./plans";

export const PLAN_PARAM = "plan";
export const INTERVAL_PARAM = "interval";
export const FROM_PARAM = "from";

const PLAN_ID = /^[a-z0-9_-]{1,40}$/i;

function pathOf(href) {
  return new URL(href, "http://local.invalid").pathname.replace(/\/+$/, "") || "/";
}

/** True on /subscription itself. */
export function isSubscriptionPath(pathname) {
  return typeof pathname === "string" && (pathname.replace(/\/+$/, "") || "/") === SUBSCRIPTION_PATH;
}

/** A safe in-app page to return to: never off-site, a sign-in page or /subscription. */
export function subscriptionReturnTarget(raw) {
  const target = returnTarget(raw);
  if (!target || isSubscriptionPath(pathOf(target))) return null;
  return target;
}

/** "month" / "year", else null. */
export function readInterval(raw) {
  return raw === BILLING_MONTHLY || raw === BILLING_YEARLY ? raw : null;
}

/** A plan id shaped like ours ("pro", "pro_plus"), else null. */
export function readPlanId(raw) {
  return typeof raw === "string" && PLAN_ID.test(raw) ? raw : null;
}

/** /subscription with whichever of plan, interval and from are valid. */
export function subscriptionHref({ plan = null, interval = null, from = null } = {}) {
  const params = new URLSearchParams();
  const planId = readPlanId(plan);
  const period = readInterval(interval);
  const back = subscriptionReturnTarget(from);
  if (back) params.set(FROM_PARAM, back);
  if (planId) params.set(PLAN_PARAM, planId);
  if (period) params.set(INTERVAL_PARAM, period);
  const query = params.toString();
  return query ? `${SUBSCRIPTION_PATH}?${query}` : SUBSCRIPTION_PATH;
}

/**
 * Go to the plans page.
 * @param {{ plan?: string, interval?: string, returnTo?: string }} [opts]
 */
export function openSubscriptionPage(opts) {
  const plan = typeof opts?.plan === "string" ? opts.plan : null;
  const interval = typeof opts?.interval === "string" ? opts.interval : null;
  /* Already there with nothing new to ask for: stay, so the Back link
     keeps pointing where the reader came from. */
  const here = typeof window !== "undefined" && isSubscriptionPath(window.location.pathname);
  if (here && !plan) return;
  const from =
    typeof opts?.returnTo === "string"
      ? opts.returnTo
      : here
        ? new URLSearchParams(window.location.search).get(FROM_PARAM)
        : herePath();
  navigateInApp(subscriptionHref({ plan, interval, from }));
}
