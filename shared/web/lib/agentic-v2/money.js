/**
 * One way to show a US-dollar amount in Agentic Chat (R11). Five formatters
 * used to disagree on sub-cent amounts: the approval card rounded $0.004 to
 * "$0.00", so a person approving a paid action saw it as free, while the
 * answer footer showed "$0.004" for the same value. Never throws: anything
 * that isn't a finite number is null (the caller shows nothing).
 *
 * Prices are USD (gateway spend); balances are credits at Studio's
 * credits_per_usd. Users see credits, never dollars: formatCreditsFromUsd.
 */

import { tx } from "@/lib/i18n/translate";
import { intlLocale } from "@/lib/i18n/format";

/**
 * @param {unknown} n amount in USD
 * @param {object} [opts]
 * @param {string|null} [opts.free] wording for 0 (e.g. "Free"); default "$0.00"
 * @param {boolean} [opts.subCent] show amounts under a cent as they are ("$0.004"); default true
 * @returns {string|null}
 */
export function formatUsd(n, { free = null, subCent = true } = {}) {
  if (typeof n !== "number" || !Number.isFinite(n)) return null;
  if (n <= 0) {
    if (free !== null) return free;
    // A negative price or cost is not something to show.
    return n === 0 ? "$0.00" : null;
  }
  if (n < 0.01 && subCent) {
    // ⚠️ Never rounded to "$0.00": a paid amount must not read as free.
    if (n < 0.0001) return "under $0.0001";
    return `$${n.toFixed(4).replace(/0+$/, "")}`;
  }
  if (n < 0.01) return "under $0.01";
  return `$${n.toFixed(2)}`;
}

const isRate = (rate) => typeof rate === "number" && Number.isFinite(rate) && rate > 0;

/** USD → credits at Studio's rate; null when either is missing. */
export function usdToCredits(usd, rate) {
  if (typeof usd !== "number" || !Number.isFinite(usd) || !isRate(rate)) return null;
  return usd * rate;
}

/**
 * A credit amount: "0.2 credits", "1 credit", "127.75 credits". Like
 * formatUsd, a paid amount never reads as 0 ("under 0.01 credits").
 * @param {unknown} credits
 * @param {{free?: string|null}} [opts]
 * @returns {string|null}
 */
export function formatCreditAmount(credits, { free = null } = {}) {
  if (typeof credits !== "number" || !Number.isFinite(credits)) return null;
  if (credits <= 0) {
    if (free !== null) return free;
    if (credits < 0) return null;
  }
  if (credits > 0 && credits < 0.01) return tx("agents:lib.money.underCredits", "under 0.01 credits");
  const rounded = Math.round(credits * 100) / 100;
  const amount = rounded.toLocaleString(intlLocale(), { maximumFractionDigits: 2 });
  return tx("agents:lib.money.credits", { count: rounded, amount, defaultValue_one: "{{amount}} credit", defaultValue_other: "{{amount}} credits" });
}

/** Shown in place of a paid amount while Studio's rate is still loading. */
export const CREDITS_PENDING = "…";

/**
 * A USD price or cost shown in credits at `rate` (Studio's credits_per_usd).
 * Users only ever see credits: without a usable rate a paid amount is
 * CREDITS_PENDING, never a dollar figure and never credits at a guessed rate.
 * Zero needs no rate.
 */
export function formatCreditsFromUsd(usd, rate, { free = null } = {}) {
  if (isRate(rate)) return formatCreditAmount(usdToCredits(usd, rate), { free });
  if (usd === 0) return formatCreditAmount(0, { free });
  return typeof usd === "number" && Number.isFinite(usd) && usd > 0 ? CREDITS_PENDING : null;
}

/**
 * Short of credits for `usd` at `rate`? Only a known balance, rate and
 * price can say yes: anything unknown never blocks.
 */
export function shortOfCredits(usd, { remaining, rate } = {}) {
  const need = usdToCredits(usd, rate);
  return need !== null && typeof remaining === "number" && Number.isFinite(remaining) && need > remaining;
}
