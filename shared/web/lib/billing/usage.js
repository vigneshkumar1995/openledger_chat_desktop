/**
 * Account usage + budget — the Settings → Usage source of truth.
 * ------------------------------------------------------------------
 * GET /users/usage ->
 *   { spend, max_budget, remaining, percent_used, budget_reset_at,
 *     tier, name, status,
 *     plan:         { … },
 *     subscription: { status, current_period_start, current_period_end,
 *                     cancel_at_period_end, … } }
 *
 * Auth rides on nodeServerAxios, which attaches `Bearer <token>` from the
 * session cookie — no token is passed in by callers or hardcoded.
 *
 * ⚠️ THE LIVE PAYLOAD HAS NOT BEEN OBSERVED. The endpoint answers 401
 * without a user token, and the only credential available here is the
 * gateway key, which it does not accept. Every read below is therefore
 * written to tolerate more than one plausible shape — a `{data:{…}}`
 * envelope or a flat body, and fields nested under `subscription`/`plan`
 * or hoisted to the top level. Tighten this once a real response is in
 * hand; the adapter is the only place that has to change.
 *
 * NO USAGE is a normal state, not an error: an account with no budget
 * configured gets a 404 or an empty payload, and both normalise to
 * `null` so callers can say "nothing to show" rather than "request
 * failed".
 */

import nodeServerAxios from "@/lib/auth/node-server-axios";
import { tx } from "@/lib/i18n/translate";
import { intlLocale } from "@/lib/i18n/format";

/**
 * @typedef {object} Usage
 * @property {number|null} spend         - money spent this period
 * @property {number|null} maxBudget     - ceiling for the period
 * @property {number|null} remaining     - budget left, never below 0 (see creditBalance)
 * @property {number|null} creditsPerUsd - Studio's rate; prices are USD, the balance is credits
 * @property {number|null} topupCredits  - top-up credits left, never below 0
 * @property {number|null} percentUsed   - 0–100
 * @property {string|null} budgetResetAt - ISO timestamp
 * @property {string|null} tier          - "PRO" | "PRO+" | …
 * @property {string|null} planLabel     - human plan name
 * @property {string|null} status        - subscription status
 * @property {string|null} periodStart
 * @property {string|null} periodEnd
 * @property {boolean} cancelAtPeriodEnd
 * @property {string|null|undefined} stripeSubscriptionId - see stripeId()
 */

/**
 * THREE states, not two — this distinction is load-bearing.
 *
 *   undefined  this payload does not publish the key at all. We know
 *              NOTHING about how the plan was paid for.
 *   null       published as "" or null → no Stripe subscription → crypto.
 *   "sub_…"    a Stripe/card subscription.
 *
 * Collapsing the first two into one value is exactly the bug this
 * replaces: stripe_subscription_id lives on /subscriptions/me, so
 * /users/usage omits it, and reading that absence as "empty" told the
 * billing tab every card subscriber was paying in crypto and hid their
 * Cancel button.
 *
 * @param {object} source
 * @param {string} key
 * @returns {string|null|undefined}
 */
function stripeId(source, key) {
  if (!source || !(key in source)) return undefined;
  const value = source[key];
  if (typeof value !== "string") return value == null ? null : undefined;
  return value.trim() || null;
}

/**
 * The first source that PUBLISHES the key wins — `null` included.
 *
 * ⚠️ NOT `a ?? b`. Nullish coalescing treats null and undefined alike, so
 * a published-empty id (null → crypto) would fall through to an absent
 * one (undefined → unknown) and lose the very distinction stripeId()
 * exists to make.
 */
function firstPublished(...values) {
  for (const value of values) if (value !== undefined) return value;
  return undefined;
}

/** Number, or null for anything not finite (the API sends decimal strings). */
function num(value) {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/**
 * The first of several aliases that carries a real number.
 *
 * ⚠️ NOT firstPublished(num(a), num(b), …). That one skips only
 * `undefined`, and num() reports a missing key as NULL — so the pair
 * returns the first alias every time, which is to say null whenever the
 * payload happens to spell the field differently. Separate helpers
 * because they answer different questions: "did anyone publish this?"
 * versus "did anyone publish a NUMBER for this?".
 */
function firstNumber(...values) {
  for (const value of values) {
    const n = num(value);
    if (n !== null) return n;
  }
  return null;
}

/**
 * Percentage of budget consumed, 0–100.
 *
 * DERIVED from spend/maxBudget in preference to the published
 * `percent_used`, because that field's scale is ambiguous and cannot be
 * resolved from a single sample: a value of `1` reads equally as "1%" or
 * "100%", and guessing wrong paints a full bar for a barely-used account
 * or an empty one for an exhausted budget. Two known numbers beat one
 * ambiguous one. `percent_used` is used only when the ratio cannot be
 * computed, and is then clamped rather than trusted.
 */
function percentOf(spend, maxBudget, published) {
  if (maxBudget !== null && maxBudget > 0 && spend !== null) {
    return clampPercent((spend / maxBudget) * 100);
  }
  const p = num(published);
  if (p === null) return null;
  // A lone fraction is the one case where the scale is unambiguous.
  return clampPercent(p <= 1 ? p * 100 : p);
}

function clampPercent(n) {
  return Math.max(0, Math.min(100, n));
}

/* ------------------------------------------------------------------ *
 * Finding a purchased-credit balance in a payload nobody documented
 * ------------------------------------------------------------------ *
 * \u26a0\ufe0f A FIXED LIST OF NAMES WAS NOT ENOUGH. Nine spellings were
 * tried against a live account that had just bought credits twice, and
 * the card still read "unknown" \u2014 so whatever the backend calls this,
 * it is not `extra_credits` or any of its obvious siblings at the top
 * level. Rather than keep guessing one name per round trip, this looks
 * for the SHAPE: a number, under a key that mentions credits, qualified
 * as bought rather than spent.
 *
 * \u26a0\ufe0f IT WOULD RATHER FIND NOTHING THAN FIND THE WRONG NUMBER. A
 * payload is full of credit-ish numbers that are emphatically not a
 * balance \u2014 `credits_per_usd` is a RATE, `credits_used` is spend,
 * `credits_allowance` is the plan's. Showing any of those as "Extra
 * Credits" would be the original bug again with extra steps: a
 * confident, wrong statement about someone's money. Hence both a deny
 * list and a REQUIRED qualifier; an unqualified `credits` is ambiguous
 * (plan or purchase?) and is deliberately not accepted.
 */

/**
 * The path must mention credits, a wallet or a top-up somewhere.
 *
 * \u26a0\ufe0f `topup` IS IN HERE BECAUSE THE LIVE FIELD DOES NOT SAY
 * "credit" AT ALL. The account that reported this publishes
 * `topup_balance` / `topup_remaining`, which the first version of this
 * scan walked straight past \u2014 it insisted on the word "credit". Read
 * explicitly below now; kept here so a rename stays findable.
 */
const CREDIT_KEY = /credit|wallet|top[_-]?up/i;

/** \u2026and must say these are BOUGHT credits, not just any credits. */
const CREDIT_QUALIFIER = /extra|top[_-]?up|purchas|add[_-]?on|bonus|balance|wallet|bought|granted/i;

/** \u2026and must not be a rate, a consumption figure or an allowance. */
const NOT_A_BALANCE = /per[_-]?usd|per[_-]?credit|rate|price|cost|used|usage|spend|spent|consum|allowance|limit|max|percent|remaining|total/i;

/** Every number in the payload, with the path it was found at. */
function numbersIn(node, path = [], depth = 0, out = []) {
  if (!node || typeof node !== "object" || Array.isArray(node) || depth > 3) return out;
  for (const [key, value] of Object.entries(node)) {
    const full = [...path, key];
    if (value && typeof value === "object") {
      numbersIn(value, full, depth + 1, out);
      continue;
    }
    const n = num(value);
    if (n !== null) out.push({ path: full, value: n });
  }
  return out;
}

/**
 * The purchased-credit balance, wherever and whatever it is called.
 *
 * @param {object} payload the raw API body
 * @returns {number|null} null when nothing in it qualifies
 */
export function findCreditBalance(payload) {
  const root = payload?.data ?? payload;
  for (const { path, value } of numbersIn(root)) {
    if (path.some((part) => NOT_A_BALANCE.test(part))) continue;
    if (!path.some((part) => CREDIT_KEY.test(part))) continue;
    if (!path.some((part) => CREDIT_QUALIFIER.test(part))) continue;
    return value;
  }
  return null;
}

/**
 * What the last usage response actually contained, as dotted paths.
 *
 * \u26a0\ufe0f FOR THE DEBUG TOOLTIP ONLY (NEXT_PUBLIC_DEBUG_BILLING). It
 * exists so "the API does not publish this" can be SHOWN rather than
 * asserted \u2014 the reader hovers the dash and reads the field names their
 * own account came back with, with no devtools and no token handling.
 * Kept out of the adapted object so the shape the UI reads stays about
 * billing rather than about diagnostics.
 */
let lastFields = [];
export function lastUsageFields() {
  return lastFields;
}

/** API payload -> the shape the UI reads. */
function adapt(payload) {
  const data = payload?.data ?? payload;
  if (!data || typeof data !== "object") return null;

  const sub = data.subscription || {};
  const plan = data.plan || {};

  lastFields = numbersIn(data)
    .map(({ path }) => path.join("."))
    .slice(0, 40);

  const spend = num(data.spend);
  const maxBudget = num(data.max_budget);

  // An account the API knows nothing about is not usage data.
  const hasAnything =
    spend !== null || maxBudget !== null || data.tier || sub.status || data.status;
  if (!hasAnything) return null;

  return {
    spend,
    maxBudget,
    // Prefer the server's own figure; fall back to the arithmetic so the
    // tile is never blank when both inputs are known.
    remaining: creditBalance(
      num(data.remaining) ??
        num(data.credits_remaining) ??
        (maxBudget !== null && spend !== null ? maxBudget - spend : null),
    ),
    /**
     * Credits bought on top of the plan — the "Extra Credits" card.
     *
     * ⚠️ null MEANS "THE API DID NOT SAY", AND THAT IS NOT ZERO. The
     * card used to print a hardcoded "0 credits", which reads as a
     * statement about someone's money and was wrong the moment they
     * bought any. A figure nobody published is unknown, and the card
     * says so rather than inventing the most alarming possible value.
     *
     * ⚠️ SEVERAL NAMES, LIKE EVERY OTHER FIELD HERE. The payload's
     * spelling for this is not pinned down — the endpoint 401s without a
     * token, so it could not be read before writing this — and both
     * nestings are checked because the response hoists some keys and
     * nests others. The moment the backend publishes any of these, the
     * card fills itself in with no client change.
     */
    /**
     * What was bought, and what is left of it.
     *
     * Live shape, confirmed from the network tab on 2026-10-24:
     *   credits_allowance 199 + topup_balance 15 = max_budget 214
     *   subscription_remaining 181.0822 + topup_remaining 15 = remaining 196.0822
     *
     * \u26a0\ufe0f SO A TOP-UP IS ALREADY INSIDE `remaining`. The sidebar's
     * credits line and this card are not two pots to be added up \u2014 the
     * card is a breakdown of the same figure, which is why it says so
     * in its tooltip.
     */
    /** Top-up credits left to spend, as Settings → Usage shows them (Studio's topup_credits). */
    topupCredits: creditBalance(num(data.topup_credits)),
    /** The plan's own allowance and what is left of it, top-up excluded (Studio's credits_allowance / subscription_remaining). */
    planAllowance: num(data.credits_allowance),
    planRemaining: num(data.subscription_remaining),
    topupBalance: firstNumber(data.topup_balance, data.topupBalance, sub.topup_balance),
    topupRemaining: creditBalance(firstNumber(data.topup_remaining, data.topupRemaining, sub.topup_remaining)),

    /**
     * The headline on the Extra Credits card.
     *
     * \u26a0\ufe0f REMAINING, NOT PURCHASED. A "balance" is what is left to
     * spend; showing the lifetime purchase there would keep reading 15
     * after every one of those credits had been used. The purchased
     * figure is still carried, and the card shows it beside this one
     * once the two diverge.
     */
    extraCredits: creditBalance(
      firstNumber(
        data.topup_remaining,
        data.topupRemaining,
        sub.topup_remaining,
        data.topup_balance,
        data.topupBalance,
        sub.topup_balance,
      ) ??
      firstNumber(
        data.extra_credits,
        data.extraCredits,
        data.topup_credits,
        data.top_up_credits,
        data.purchased_credits,
        data.credit_balance,
        data.extra_credit_balance,
        sub.extra_credits,
        sub.credit_balance,
      ) ??
      /* Nothing under a name we know \u2014 look for the shape instead. */
      findCreditBalance(payload),
    ),
    /** Studio's credits per USD: what turns a USD price into the unit `remaining` is in. */
    creditsPerUsd: num(data.credits_per_usd) > 0 ? num(data.credits_per_usd) : null,
    percentUsed: percentOf(spend, maxBudget, data.percent_used),
    budgetResetAt: data.budget_reset_at || null,
    tier: data.tier || plan.tier || null,
    planLabel: data.name || plan.name || data.tier || null,
    status: sub.status || data.status || null,
    periodStart: sub.current_period_start || data.current_period_start || null,
    periodEnd: sub.current_period_end || data.current_period_end || null,
    cancelAtPeriodEnd: Boolean(sub.cancel_at_period_end ?? data.cancel_at_period_end),
    /**
     * WHICH RAIL PAID FOR THIS — when this endpoint says so at all.
     *
     * Usually it does NOT: the field belongs to /subscriptions/me, and
     * lib/billing/subscription.js is the primary source. This stays as a
     * fallback for the case where usage carries it too, and correctly
     * reports `undefined` when it does not.
     *
     * Both nestings are checked, like every other field here: the
     * payload hoists some keys to the top level and nests others under
     * `subscription`.
     */
    stripeSubscriptionId: firstPublished(
      stripeId(sub, "stripe_subscription_id"),
      stripeId(data, "stripe_subscription_id"),
    ),
  };
}

/**
 * A credit balance as the app holds and shows it: never below 0, for any plan
 * (owner rule, 2026-12-10). Null stays null, because an unpublished balance is
 * unknown, not empty.
 * @param {number|null} n
 * @returns {number|null}
 */
export function creditBalance(n) {
  return n === null ? null : Math.max(0, n);
}

/**
 * The signed-in user's usage, or null when the account has none.
 * @param {{ signal?: AbortSignal }} [opts]
 * @returns {Promise<Usage|null>}
 */
export async function getUsage({ signal } = {}) {
  try {
    const res = await nodeServerAxios.get("/users/usage", { signal });
    return adapt(res.data);
  } catch (err) {
    // An account with no budget legitimately has nothing here.
    if (err?.response?.status === 404) return null;
    throw err;
  }
}

/** Human-readable reason a usage fetch failed. */
export function usageErrorMessage(err) {
  const status = err?.response?.status;
  if (status === 401) return tx("account:billing.usage.errors.signIn", "Sign in to view your usage.");
  if (status === 403) return tx("account:billing.usage.errors.unavailable", "Usage data isn’t available for this account.");
  const apiMessage = err?.response?.data?.message;
  if (typeof apiMessage === "string" && apiMessage) return apiMessage;
  return err?.message || tx("account:billing.usage.errors.load", "Couldn’t load your usage.");
}

/** "US$12.34" — the API reports money, not credits. */
export function formatMoney(value) {
  if (value === null || value === undefined) return "—";
  return new Intl.NumberFormat(intlLocale(), {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 2,
  }).format(value);
}

/**
 * "1,234": a credit balance in WHOLE credits with thousands separators,
 * for the sidebar subline that labels it "Credits". No currency symbol,
 * because the value is credits, not money; formatMoney above is the one
 * for figures shown as USD.
 *
 * ⚠️ WHOLE CREDITS ARE THE PRODUCT OWNER'S DECISION (2026-10-30, restored
 * 2026-12-15): "Pro 24.99 credits" in the sidebar was the complaint. This
 * has flipped between whole and two decimals before — ask before changing.
 *
 * Floored, never rounded: rounding 24.99 up to "25" would show a balance
 * the account cannot spend. A negative figure shows as "0": no credit
 * figure is ever shown below zero. exactCreditsText() carries the
 * unrounded figure for a tooltip.
 */
export function formatCreditsCompact(value) {
  if (value === null || value === undefined) return null;
  const n = Math.max(0, Number(value));
  if (!Number.isFinite(n)) return null;
  // Rounded to 1e-6 first so float noise (2.9999999 from 0.1 * 30) cannot floor away a real credit.
  const whole = Math.floor(Math.round(n * 1e6) / 1e6);
  return (whole + 0).toLocaleString(intlLocale(), { maximumFractionDigits: 0 });
}

/**
 * The raw number, for a tooltip beside a rounded one.
 *
 * Deliberately NOT formatted: the point is to show exactly what the API
 * sent, so a reader reconciling the screen against their own records
 * sees the same digits.
 */
export function exactCredits(value) {
  if (value === null || value === undefined) return undefined;
  const n = Math.max(0, Number(value));
  return Number.isFinite(n) ? String(n) : undefined;
}

/**
 * The same raw figure with its unit, for a captioned tooltip:
 * "9945.1068839 credits".
 *
 * Undefined when there is no number, so the tooltip stays away entirely
 * rather than announcing "undefined credits".
 */
export function exactCreditsText(value) {
  const exact = exactCredits(value);
  return exact ? tx("account:billing.credits.exact", "{{value}} credits", { value: exact }) : undefined;
}
