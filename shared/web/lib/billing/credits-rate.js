/**
 * Studio's credits-per-USD rate, as last seen in this browser.
 * ------------------------------------------------------------------
 * Prices in the app are USD; balances are credits. The rate arrives with
 * /users/usage (usage-store.js publishes it here) or, failing that, from
 * GET /api/agentic/v2/credits-rate (loadCreditsRate in usage-store.js). No React and no
 * "use client", so pure formatters can read it as a default. On the server
 * nothing ever sets it, so it stays null there.
 *
 * ⚠️ null MEANS UNKNOWN. Never substitute a literal rate, and never fall
 * back to dollars: users only see credits, so an unknown rate shows a
 * placeholder (money.js CREDITS_PENDING) until it loads.
 */

let rate = null;
const listeners = new Set();

export const isCreditsRate = (value) => typeof value === "number" && Number.isFinite(value) && value > 0;

/** @returns {number|null} */
export function knownCreditsRate() {
  return rate;
}

/** Keeps the last good rate: an absent or broken value never clears it. */
export function setCreditsRate(next) {
  if (!isCreditsRate(next) || next === rate) return;
  rate = next;
  listeners.forEach((l) => l());
}

export function subscribeCreditsRate(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Test hook. */
export function _resetCreditsRate() {
  rate = null;
}
