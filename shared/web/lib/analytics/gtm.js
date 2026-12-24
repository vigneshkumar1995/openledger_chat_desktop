/**
 * dataLayer events for marketing.
 * ------------------------------------------------------------------
 * Source: "HeyOpen tracking: developer guide" (20 Dec 2026), on top of
 * the 2026-11-27 request. Marketing's GTM setup depends on these exact
 * event and field names — never rename one without telling marketing.
 *
 *   sign_up         { method, user_id, event_id }      new account only
 *   login           { method: 'X' }                    returning X account
 *   begin_checkout  { event_id, plan, billing_period, ecommerce }
 *   purchase        { event_id, plan, billing_period, is_first_month, ecommerce }
 *
 * ⚠️ `sign_up` ONLY WHEN THE BACKEND SAYS SO. /auth/oauth/exchange must
 * return `is_new_user: true`; until it does, no sign_up is pushed at
 * all (decided 2026-12-21: Clerk's own "new to Clerk" would count a
 * wallet user's first Google sign-in as a new account). The moment the
 * response carries the flag, every Clerk method sends it.
 *
 * ⚠️ `login` STAYS X-ONLY AND UNCHANGED ({ method: 'X' }, capital X):
 * live GTM tags may key on it. Other returning logins push nothing.
 *
 * ⚠️ `begin_checkout` value = the PRICE STRIPE CHARGES TODAY, i.e. the
 * live plan price — NOT the first-month offer, which is display-only
 * (lib/billing/first-month-offer.js). Change it when the backend
 * applies the offer.
 *
 * ⚠️ `purchase` FIRES FROM /payment/success ONLY (2026-12-23), once the
 * server has confirmed the payment (lib/billing/payment-confirmation.js)
 * for a checkout THIS TAB started (lib/billing/pending-checkout.js):
 * GET /stripe/invoices lists renewals too, and a renewal must never
 * count. transaction_id is the Stripe invoice id; trackPurchase()
 * pushes each one once per browser. value and currency are the
 * invoice's own: UPI is charged in INR, and GA4 converts.
 *
 * ⚠️ NO PERSONAL DATA in any push: no email, name or phone. user_id is
 * the backend's numeric account id.
 */

import { GTM_ENABLED } from "./gtm-config";

export const LAST_TRACKED_KEY = "heyopen_tracked_login";
export const PURCHASES_KEY = "heyopen_tracked_purchases";
const WAIT_MS = 2000;
const PURCHASES_KEPT = 20;

export function pushDataLayer(entry) {
  if (typeof window === "undefined") return;
  window.dataLayer = window.dataLayer || [];
  window.dataLayer.push(entry);
}

function readStorage(key) {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}
function writeStorage(key, value) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    /* storage blocked: a repeat is possible, nothing worse */
  }
}

/** "su_<uuid>"; falls back where crypto.randomUUID is missing (non-HTTPS). */
export function eventId(prefix) {
  const c = globalThis.crypto;
  const id = typeof c?.randomUUID === "function"
    ? c.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
  return `${prefix}_${id}`;
}

/* ---------------------------------------------------------------- */
/* Sign-in                                                          */
/* ---------------------------------------------------------------- */

/**
 * How a Clerk account signed up: "x", "google", "apple", … from its
 * linked provider; "email" when it has none (email code).
 *
 * Only meaningful for a NEW account, which has exactly the one method it
 * was created with. clerk-js reports the provider bare ("x") and the
 * strategy prefixed ("oauth_x"); both are read.
 */
export function clerkSignUpMethod(clerk) {
  const accounts = clerk?.user?.externalAccounts;
  if (Array.isArray(accounts)) {
    for (const a of accounts) {
      const raw = String(a?.provider || a?.verification?.strategy || "").toLowerCase().replace(/^oauth_/, "");
      if (raw) return raw;
    }
  }
  return "email";
}

/**
 * Push the event for a Clerk login that just completed an exchange, then
 * call `onDone` — after GTM has sent it (eventCallback) or WAIT_MS at
 * most, so a navigation that follows does not cancel the hit. Without
 * `onDone` it just pushes.
 *
 *   isNewUser true          -> sign_up (any method)
 *   otherwise, X session    -> login { method: 'X' }
 *   otherwise               -> nothing
 *
 * ⚠️ ONCE PER LOGIN, NEVER ON A REFRESH. Callers fire this only where an
 * exchange just succeeded (a refresh does not exchange again), and
 * `loginId` (the Clerk session id) is remembered so a Back to
 * /waitlist-finish cannot push the same login twice.
 *
 * @param {{ isNewUser?: boolean|null, userId?: number|string|null, method?: string,
 *           isX?: boolean, referralCode?: string, loginId?: string, onDone?: () => void }} p
 * @returns {boolean} whether an event was pushed
 */
export function trackClerkLogin({ isNewUser = null, userId = null, method = "email", isX = false, referralCode = "", loginId = "", onDone } = {}) {
  let done = false;
  const finish = () => {
    if (done) return;
    done = true;
    onDone?.();
  };
  if (typeof window === "undefined") {
    finish();
    return false;
  }
  if (loginId && readStorage(LAST_TRACKED_KEY) === loginId) {
    finish();
    return false;
  }

  let entry = null;
  if (isNewUser === true) {
    entry = { event: "sign_up", method: String(method || "email").toLowerCase() };
    if (userId !== null && userId !== undefined && userId !== "") entry.user_id = String(userId);
    entry.event_id = eventId("su");
    /* Not in the spec; kept because the X sign_up has always carried it
       and a live GTM variable may read it. */
    if (referralCode) entry.referral_code = referralCode;
  } else if (isX) {
    entry = { event: "login", method: "X" };
  }
  if (!entry) {
    finish();
    return false;
  }

  if (onDone && GTM_ENABLED) {
    entry.eventCallback = finish;
    entry.eventTimeout = WAIT_MS;
    /* GTM blocked or not loaded yet: its callback would never come. */
    setTimeout(finish, WAIT_MS + 100);
  }
  pushDataLayer(entry);
  if (loginId) writeStorage(LAST_TRACKED_KEY, loginId);
  if (!GTM_ENABLED) finish();
  return true;
}

/* ---------------------------------------------------------------- */
/* Checkout                                                         */
/* ---------------------------------------------------------------- */

/** Gateway tier -> marketing's plan value and display name. */
export const MARKETING_PLANS = Object.freeze({
  PRO: Object.freeze({ plan: "pro", name: "Pro" }),
  "PRO+": Object.freeze({ plan: "pro_plus", name: "Pro+" }),
  ENTERPRISE: Object.freeze({ plan: "max", name: "Max" }),
});

/** Our interval ("month" | "year") -> marketing's billing_period. */
const BILLING_PERIODS = Object.freeze({ month: "monthly", year: "yearly" });

/** 12.99 from 12.99, "12.99" or "$12.99"; null when not a positive amount. */
export function amountUsd(price) {
  const n = typeof price === "number" ? price : Number(String(price ?? "").replace(/[^0-9.]/g, ""));
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.round(n * 100) / 100;
}

/**
 * The shared plan fields, or null when the tier, period or amount is
 * unknown — a malformed push would count in marketing's numbers.
 */
function planFields({ tier, interval, price }) {
  const p = MARKETING_PLANS[String(tier || "").toUpperCase()];
  const period = BILLING_PERIODS[interval];
  const value = amountUsd(price);
  if (!p || !period || value === null) return null;
  return {
    plan: p.plan,
    billing_period: period,
    value,
    item: {
      item_id: `${p.plan}_${period}`,
      item_name: p.name,
      item_variant: period,
      price: value,
      quantity: 1,
    },
  };
}

/**
 * begin_checkout — call when the plan checkout dialog opens (Pro, Pro+,
 * Max). Not for credit top-ups. Once per opening: the caller fires it
 * from the open action, not from an effect.
 *
 * @param {{ tier: string, interval: string, price: number|string }} p
 *   interval "month" | "year"; price = what Stripe will charge today
 * @returns {boolean} whether an event was pushed
 */
export function trackBeginCheckout({ tier, interval, price } = {}) {
  if (typeof window === "undefined") return false;
  const f = planFields({ tier, interval, price });
  if (!f) return false;
  pushDataLayer({ ecommerce: null });
  pushDataLayer({
    event: "begin_checkout",
    event_id: eventId("bc"),
    plan: f.plan,
    billing_period: f.billing_period,
    ecommerce: { currency: "USD", value: f.value, items: [f.item] },
  });
  return true;
}

/**
 * purchase — called by components/payment/payment-success.jsx (see the
 * header). Only for a payment the backend has confirmed: first payment,
 * not a renewal. Pushes once per transactionId on this browser, so a
 * reloaded success page adds nothing.
 *
 * @param {{ tier: string, interval: string, amount: number|string,
 *           transactionId: string, currency?: string, isFirstMonth?: boolean }} p
 *   amount = what was actually charged, before tax
 *   currency = the charge's ISO code, any case ("usd", "inr"); USD when
 *     not given. Anything that is not three letters pushes nothing.
 * @returns {boolean} whether an event was pushed
 */
export function trackPurchase({ tier, interval, amount, transactionId, currency, isFirstMonth = false } = {}) {
  if (typeof window === "undefined") return false;
  const id = String(transactionId || "").trim();
  if (!id) return false;
  const code = String(currency || "USD").trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(code)) return false;
  const f = planFields({ tier, interval, price: amount });
  if (!f) return false;

  let seen = [];
  try {
    const parsed = JSON.parse(readStorage(PURCHASES_KEY) || "[]");
    if (Array.isArray(parsed)) seen = parsed;
  } catch {
    /* unreadable: start over */
  }
  if (seen.includes(id)) return false;

  pushDataLayer({ ecommerce: null });
  pushDataLayer({
    event: "purchase",
    event_id: eventId("pu"),
    plan: f.plan,
    billing_period: f.billing_period,
    is_first_month: isFirstMonth === true,
    ecommerce: { transaction_id: id, currency: code, value: f.value, items: [f.item] },
  });
  writeStorage(PURCHASES_KEY, JSON.stringify([...seen, id].slice(-PURCHASES_KEPT)));
  return true;
}
