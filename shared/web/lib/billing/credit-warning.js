/**
 * "Your credits are running low" — the threshold, and who sees it.
 * ------------------------------------------------------------------
 * Pure, so the rule can be tested without a browser and read in one
 * place: the notice component only renders what this decides.
 */

/**
 * ⚠️ A STATIC MEMBER EXPRESSION, NOT `process.env[name]`. Next inlines
 * NEXT_PUBLIC_* into the client bundle by substituting this exact text
 * at BUILD time. A computed lookup is left alone and reads `undefined`
 * in the browser, so the threshold would silently fall back to the
 * default on every page.
 *
 * ⚠️ AND THAT MEANS CHANGING IT NEEDS A REBUILD, not just a restart.
 * The value is baked into the JS that ships. 50 → 20 is an env edit
 * plus a redeploy; it is not a code change, which is what was asked
 * for, but it is not a live knob either.
 */
const RAW = process.env.NEXT_PUBLIC_CREDIT_WARNING_THRESHOLD;

/** What the brief asked to start at. */
export const DEFAULT_CREDIT_WARNING_THRESHOLD = 50;

/**
 * @param {string|number|null|undefined} raw
 * @returns {number} credits; below this the warning shows
 *
 * Unset, blank or unparseable → the default. A deliberate `0` is kept:
 * it is the off switch, since nothing can be below zero credits.
 * Negative is treated as nonsense and falls back, so a stray "-1"
 * cannot silently disable the warning.
 */
export function parseCreditThreshold(raw) {
  if (raw === null || raw === undefined) return DEFAULT_CREDIT_WARNING_THRESHOLD;
  const text = String(raw).trim();
  if (!text) return DEFAULT_CREDIT_WARNING_THRESHOLD;
  const n = Number(text);
  if (!Number.isFinite(n) || n < 0) return DEFAULT_CREDIT_WARNING_THRESHOLD;
  return n;
}

export const CREDIT_WARNING_THRESHOLD = parseCreditThreshold(RAW);

/**
 * Should the low-credit notice be on screen?
 *
 * @param {{usage: object|null, status: string, threshold?: number}} input
 *   `usage` and `status` come straight from useUsage().
 *
 * ⚠️ AN UNKNOWN BALANCE SHOWS NOTHING. `remaining` is null when the API
 * did not publish it, and null is not zero — the same rule the Extra
 * Credits card already follows (lib/billing/usage.js). Warning someone
 * about a balance nobody reported is a confident, wrong statement about
 * their money, and it would fire for every account whose payload shape
 * we have not seen.
 *
 * ⚠️ SIGNED OUT IS ALREADY COVERED, WITHOUT ASKING REDUX. loadUsage(null)
 * clears `usage` on sign-out and leaves status "ready", so a guest and a
 * signed-in reader with an unpublished balance take the same branch
 * above. That keeps this hook-free and usable in Studio, which has no
 * send gate of its own.
 *
 * ⚠️ status MUST BE "ready". On "loading" the previous figure is still
 * in `usage` (deliberately — see the store header), and on "error" it is
 * stale by definition. Neither is a reason to tell someone to pay.
 */
export function shouldWarnLowCredits({ usage, status, threshold = CREDIT_WARNING_THRESHOLD } = {}) {
  if (status !== "ready") return false;
  if (!(threshold > 0)) return false;
  const remaining = usage?.remaining;
  if (typeof remaining !== "number" || !Number.isFinite(remaining)) return false;
  return remaining < threshold;
}
