/**
 * The subscription purchase in flight, noted just before the tab leaves
 * for Stripe (components/chat/checkout-gate.jsx) and read when it comes
 * back to /payment/success (components/payment/payment-success.jsx).
 * ------------------------------------------------------------------
 * The note says WHAT was bought and WHEN the reader left, so the success
 * page can insist on a payment for that plan made after that moment. It
 * is never proof of payment on its own: only the server's answers
 * (lib/billing/payment-confirmation.js) can confirm one.
 *
 * ⚠️ sessionStorage, NOT localStorage — the same reasoning as
 * ./pending-upgrade.js: one journey in one tab. Stripe's hosted page is
 * a top-level navigation in the same tab, and coming back to this origin
 * finds the tab's sessionStorage intact; a second tab, or tomorrow, must
 * not inherit it.
 */

const KEY = "openledger:pending-checkout";

/** Paid gateway tiers (lib/billing/plans.js). Written out: this module stays import-free. */
const PAID_TIERS = ["PRO", "PRO+", "ENTERPRISE"];
const INTERVALS = ["month", "year"];

/**
 * How long the note stays good. A checkout takes minutes; this is long
 * enough for a slow card check or a crypto/UPI payment that clears late,
 * and short enough that an abandoned checkout is forgotten by the next
 * visit.
 */
export const CHECKOUT_NOTE_TTL_MS = 6 * 60 * 60 * 1000;

function storage() {
  try {
    return typeof window === "undefined" ? null : window.sessionStorage;
  } catch {
    return null; // storage blocked: the success page falls back to its time window
  }
}

/**
 * @param {{ tier: string, interval?: string, method?: string }} purchase
 *   tier: "PRO" | "PRO+" | "ENTERPRISE"; anything else writes nothing.
 * @param {number} [now]
 */
export function rememberCheckout({ tier, interval, method } = {}, now = Date.now()) {
  const store = storage();
  const t = typeof tier === "string" ? tier.toUpperCase() : "";
  if (!store || !PAID_TIERS.includes(t)) return;
  const note = {
    tier: t,
    interval: INTERVALS.includes(interval) ? interval : "month",
    method: typeof method === "string" && method ? method : "card",
    startedAt: now,
  };
  try {
    store.setItem(KEY, JSON.stringify(note));
  } catch {
    /* quota or privacy mode: nothing worse than no note */
  }
}

/**
 * The note, or null when there is none, it is malformed, or it is older
 * than CHECKOUT_NOTE_TTL_MS. A note from the future (a changed clock) is
 * dropped too.
 * @param {number} [now]
 * @returns {{ tier: string, interval: string, method: string, startedAt: number } | null}
 */
export function readCheckout(now = Date.now()) {
  const store = storage();
  if (!store) return null;
  let note;
  try {
    note = JSON.parse(store.getItem(KEY) || "null");
  } catch {
    return null;
  }
  if (!note || typeof note !== "object") return null;
  const { tier, interval, method, startedAt } = note;
  if (!PAID_TIERS.includes(tier) || !INTERVALS.includes(interval)) return null;
  if (!Number.isFinite(startedAt) || startedAt > now || now - startedAt > CHECKOUT_NOTE_TTL_MS) return null;
  return { tier, interval, method: typeof method === "string" ? method : "card", startedAt };
}

export function clearCheckout() {
  try {
    storage()?.removeItem(KEY);
  } catch {
    /* nothing to clear */
  }
}
