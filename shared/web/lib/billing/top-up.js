/**
 * Extra-credit top-ups.
 * ------------------------------------------------------------------
 * POST /stripe/create-checkout-session  { amount_usd } -> Stripe session
 *
 * DELIBERATELY SEPARATE FROM SUBSCRIPTIONS. lib/billing/stripe.js owns
 * /subscriptions/checkout and is not touched by this file — a top-up is
 * a one-off payment for credits, a subscription is a recurring plan, and
 * the two endpoints take different bodies. Only `checkoutErrorMessage`
 * is borrowed, which reads an error and changes nothing.
 *
 * Auth rides on nodeServerAxios, whose interceptor attaches
 * `Bearer <token>` from the session cookie — no token is passed in by
 * callers and none is hardcoded. Its baseURL is already
 * NEXT_PUBLIC_AI_STUDIO_NODE_SERVER_URL
 * (https://studioapidn.openledger.dev/api/v1), so the path below is the
 * whole of what this flow adds.
 *
 * ⚠️ NOT EMBEDDABLE — see stripe.js. Stripe's hosted page refuses to run
 * in an iframe, so this sends the whole tab and relies on the session's
 * success_url / cancel_url to come back.
 *
 * ⚠️ The dev backend has issued LIVE sessions (cs_live_…) in the past, so
 * a completed checkout can charge a real card. Everything about the
 * amount below is therefore explicit rather than computed from a rate.
 */

"use client";

import { useCallback, useRef, useState, useSyncExternalStore } from "react";
import { sessionMarker } from "@/lib/auth/cookies";
import nodeServerAxios from "@/lib/auth/node-server-axios";
import { checkoutErrorMessage } from "./stripe";
import { PAYMENT_CRYPTO, PAYMENT_UPI } from "./payment-methods";
import { tx } from "@/lib/i18n/translate";
import { intlLocale } from "@/lib/i18n/format";

/** Money is sent and shown in whole cents, never in float dust. */
const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

/* ---- the catalogue: GET /stripe/topup-options -------------------- *
 * The packs used to be a literal in this file, derived from the INR
 * figures in the design. They are now the backend's to decide.          */

/**
 * One API row -> { id, credits, amountUsd }.
 *
 * ⚠️ TOLERANT ON PURPOSE, AND STRICT ABOUT MONEY. The payload's field
 * names were never pinned down (the endpoint 401s without a token, so
 * the shape could not be read before writing this), hence the aliases.
 * What is NOT tolerated is a row that fails to yield a positive price
 * AND a positive credit count: that row is dropped rather than rendered
 * at $0, because a pack that charges nothing is worse than a pack that
 * is missing.
 */
export function adaptTopUpOption(raw, index = 0) {
  if (!raw || typeof raw !== "object") return null;

  const credits = Number(raw.credits ?? raw.credit ?? raw.amount_credits ?? raw.tokens);
  const amountUsd = Number(
    raw.amount_usd ?? raw.amountUsd ?? raw.price_usd ?? raw.priceUsd ?? raw.amount ?? raw.price,
  );
  if (!Number.isFinite(credits) || credits <= 0) return null;
  if (!Number.isFinite(amountUsd) || amountUsd <= 0) return null;

  return {
    // The row's own id when it has one; the credit count is a stable
    // fallback, and the index only breaks a tie between duplicates.
    id: String(raw.id ?? raw.option_id ?? raw.price_id ?? `${credits}-${index}`),
    credits,
    amountUsd: round2(amountUsd),
  };
}

/**
 * The array of packs, wherever the payload keeps it.
 *
 * ⚠️ THE LIVE RESPONSE NESTS IT. It is
 *   { success, message, data: { amounts: [...], credits_per_usd } }
 * so `data` is an OBJECT, not the list. An earlier version of this
 * reader took `payload.data` and gave up when it was not an array,
 * which rendered "No credit packs are available right now" against a
 * perfectly good 200.
 */
function readRows(payload) {
  const candidates = [
    payload?.data?.amounts,
    payload?.amounts,
    payload?.data?.options,
    payload?.options,
    payload?.data,
    payload,
  ];
  return candidates.find(Array.isArray) ?? [];
}

/**
 * How many credits one dollar buys, when the API says.
 *
 * Live shape: `data.credits_per_usd`. It is what prices a CUSTOM amount,
 * so it beats inferring a rate from the packs.
 */
function readCreditsPerUsd(payload) {
  const n = Number(payload?.data?.credits_per_usd ?? payload?.credits_per_usd);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/**
 * The biggest order the backend will accept, in DOLLARS, when it says.
 *
 * ⚠️ IT DOES NOT SAY TODAY — and the aliases are the point. The cap
 * exists (a $50,001 order comes back "Maximum top-up amount is
 * $10,000.00"), but it is only ever stated in that rejection, so the
 * client has to carry MAX_TOPUP_USD to keep the reader off that path.
 * Reading it here means the moment the payload starts carrying one,
 * theirs wins and the constant stops mattering — no code change, and no
 * window where the two disagree.
 */
function readMaxUsd(payload) {
  const d = payload?.data ?? {};
  const n = Number(
    d.max_amount_usd ?? d.maxAmountUsd ?? d.max_topup_usd ?? d.maximum_amount_usd ??
      payload?.max_amount_usd ?? payload?.maxAmountUsd ?? payload?.max_topup_usd,
  );
  return Number.isFinite(n) && n > 0 ? round2(n) : null;
}

/** Rows the UI can render, cheapest first, plus the custom rate and cap. */
export function adaptTopUpOptions(payload) {
  const options = readRows(payload)
    .map(adaptTopUpOption)
    .filter(Boolean)
    .sort((a, b) => a.credits - b.credits);
  return {
    options,
    creditsPerUsd: readCreditsPerUsd(payload),
    maxUsd: readMaxUsd(payload),
  };
}

/**
 * The packs available to buy.
 *
 * Auth rides on nodeServerAxios (Bearer, from the session cookie) — no
 * token is passed in and none is hardcoded.
 */
export async function getTopUpOptions({ signal } = {}) {
  const res = await nodeServerAxios.get("/stripe/topup-options", { signal });
  return adaptTopUpOptions(res.data);
}

/* ---- store: one fetch shared by every mount ---------------------- */

let options = [];
let creditsPerUsd = null;
let maxUsd = null;
let status = "idle"; // idle | loading | ready | error
let started = false;
let snap = { options, creditsPerUsd, maxUsd, status };
const SERVER_SNAP = { options: [], creditsPerUsd: null, maxUsd: null, status: "idle" };
const listeners = new Set();

function emit() {
  snap = { options, creditsPerUsd, maxUsd, status };
  listeners.forEach((l) => l());
}

/**
 * Studio's own rate (GET /api/agentic/v2/credits-rate), for when the
 * top-up options leave it out. Null when it can't be read.
 */
export async function liveCreditsPerUsd({ fetchImpl = fetch } = {}) {
  try {
    const res = await fetchImpl("/api/agentic/v2/credits-rate", { credentials: "same-origin" });
    return res.ok ? readCreditsPerUsd(await res.json()) : null;
  } catch {
    return null;
  }
}

function load() {
  status = "loading";
  emit();
  getTopUpOptions()
    .then(async (next) => ({ ...next, creditsPerUsd: next.creditsPerUsd ?? (await liveCreditsPerUsd()) }))
    .then((next) => {
      options = next.options;
      creditsPerUsd = next.creditsPerUsd;
      maxUsd = next.maxUsd;
      status = "ready";
      emit();
    })
    .catch((err) => {
      console.error("[billing] Failed to load top-up options:", err);
      options = [];
      creditsPerUsd = null;
      maxUsd = null;
      status = "error";
      emit();
    });
}

/**
 * Is there a session at all?
 *
 * ⚠️ THE COOKIE, NOT REDUX. This has to answer outside React — the
 * store is read by a plain function — and the cookie is what
 * nodeServerAxios itself attaches, so asking it is asking the same
 * question the request would ask.
 */
function hasSession() {
  try {
    return Boolean(sessionMarker());
  } catch {
    return false;
  }
}

/**
 * ⚠️ SUBSCRIBING NO LONGER FETCHES, AND THAT WAS THE BUG. This used to
 * call load() for its first subscriber, which tied a network request to
 * a COMPONENT MOUNTING rather than to anyone wanting the data.
 * UpgradeCreditsModal is mounted unconditionally by the account menu
 * and only returns null once it is closed — so every page load, signed
 * in or not, open or not, fetched the packs and a signed-out reader got
 * a 401 in the console before they had done anything.
 *
 * Wanting the data is now said out loud: see ensureTopUpOptions.
 */
function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * Load the packs, once, if there is someone to load them for.
 *
 * Called when the top-up panel actually opens. Safe to call repeatedly:
 * `started` makes every call after the first a no-op.
 *
 * ⚠️ THE SESSION CHECK IS NOT REDUNDANT WITH THE CALLER. The panel is
 * reachable only from a signed-in menu today, which is exactly the kind
 * of guarantee that quietly stops being true — and the cost of it being
 * wrong is a payment screen built from a 401. `started` is left FALSE
 * when there is no session, so the first call after signing in still
 * loads.
 */
export function ensureTopUpOptions() {
  if (started || status === "loading") return;
  if (!hasSession()) return;
  started = true;
  load();
}

/** Lets the error state offer a retry. */
export function reloadTopUpOptions() {
  if (status === "loading") return;
  if (!hasSession()) return;
  started = true;
  load();
}

/**
 * @returns {{options: {id:string,credits:number,amountUsd:number}[],
 *            creditsPerUsd: number|null, maxUsd: number|null,
 *            status: string}}
 *
 * ⚠️ THERE IS DELIBERATELY NO FALLBACK TO A LITERAL. Plan prices fall
 * back because a blank price card is worse than a stale one; a stale
 * PACK is different, because it would sell a number of credits at a
 * price the backend no longer offers. An error is the honest outcome.
 */
export function useTopUpOptions() {
  return useSyncExternalStore(subscribe, () => snap, () => SERVER_SNAP);
}

/**
 * What a custom amount costs per credit.
 *
 * Taken from the API's `credits_per_usd` when it sends one, else Studio's
 * live rate (liveCreditsPerUsd). Failing both it falls back to the
 * DEAREST per-credit pack rate, so a custom
 * order is never better value than a pack of the same size; the literal
 * is only the last resort for when nothing loaded at all.
 */
export const CUSTOM_USD_PER_CREDIT_FALLBACK = 0.00125;

/**
 * The largest top-up the backend accepts, in dollars.
 *
 * ⚠️ THE SERVER IS STILL THE AUTHORITY — this only keeps the reader
 * away from its rejection. Asking for 50,001 credits used to be accepted
 * by every screen in the flow and refused at the very last step, under
 * the Pay button, by "Maximum top-up amount is $10,000.00". Nothing in
 * the client knew that number, so nothing could say so earlier.
 *
 * Overridable without a deploy (NEXT_PUBLIC_MAX_TOPUP_USD in .env.local),
 * and superseded entirely by a cap the API publishes — see readMaxUsd.
 */
export const MAX_TOPUP_USD =
  Number(process.env.NEXT_PUBLIC_MAX_TOPUP_USD) > 0
    ? Number(process.env.NEXT_PUBLIC_MAX_TOPUP_USD)
    : 10000;

/**
 * The fewest credits a custom order may ask for (owner, 2026-12-15).
 * The custom-amount dialog will not confirm less; see minCustomCredits.
 */
export const MIN_CUSTOM_CREDITS = 500;

/**
 * The minimum the dialog enforces: MIN_CUSTOM_CREDITS, unless the
 * maximum is ever lower — then the maximum, so the dialog can never
 * ask for a range nobody can enter.
 * @param {number} max maxCustomCredits()
 * @returns {number}
 */
export function minCustomCredits(max) {
  return Number.isFinite(max) && max > 0 ? Math.min(MIN_CUSTOM_CREDITS, max) : MIN_CUSTOM_CREDITS;
}

/**
 * The most credits a custom order may ask for.
 *
 * ⚠️ DERIVED FROM THE DOLLAR CAP, NOT A CREDIT LITERAL, because the
 * cap the server enforces is in dollars. At today's rate (the API sends
 * credits_per_usd: 1) that is exactly 10,000 credits; if the rate ever
 * moves, this moves with it instead of silently allowing an order the
 * server will refuse — or refusing one it would have taken.
 *
 * Floored: a fractional credit is not a thing anyone can buy, and
 * rounding UP would land a hair over the cap.
 *
 * @param {number} rate dollars per credit (customRatePerCredit)
 * @param {number|null} [maxUsd] the API's cap, when it publishes one
 * @returns {number} a whole number of credits, at least 1
 */
export function maxCustomCredits(rate, maxUsd = null) {
  const cap = Number.isFinite(maxUsd) && maxUsd > 0 ? maxUsd : MAX_TOPUP_USD;
  const perCredit = Number.isFinite(rate) && rate > 0 ? rate : CUSTOM_USD_PER_CREDIT_FALLBACK;
  return Math.max(1, Math.floor(cap / perCredit));
}

export function customRatePerCredit(list, creditsPerUsd = null) {
  // The API's own rate wins: `credits_per_usd` is what the backend
  // charges, so inverting it is exact where inferring is a guess.
  if (Number.isFinite(creditsPerUsd) && creditsPerUsd > 0) return 1 / creditsPerUsd;

  const dearest = Array.isArray(list)
    ? list.reduce(
        (best, o) => (best === null || o.amountUsd / o.credits > best ? o.amountUsd / o.credits : best),
        null,
      )
    : null;
  return dearest && Number.isFinite(dearest) ? dearest : CUSTOM_USD_PER_CREDIT_FALLBACK;
}

/**
 * Dollars for a selection.
 *
 * ⚠️ NO TAX. The screen used to add 18% and call the result "Charged
 * today", while the Stripe popup paid the pre-tax figure — two different
 * numbers for one purchase. Tax is Stripe's to compute on its own page.
 */
export function amountFor({ option, customCredits = 0, quantity = 1, rate }) {
  const unit = option
    ? option.amountUsd
    : Math.max(0, Number(customCredits) || 0) * (rate ?? CUSTOM_USD_PER_CREDIT_FALLBACK);
  return round2(unit * Math.max(1, Number(quantity) || 1));
}

/**
 * Session key: "a top-up redirect left this tab".
 *
 * ⚠️ THE PURCHASE FINISHES SOMEWHERE ELSE. Paying navigates away to
 * Stripe, so nothing in this app is running when the card clears, and
 * the credits are granted by a webhook that lands a moment after the
 * reader is sent back. The page they return to therefore reads the
 * balance too early — once — and then sits on it. This note survives
 * the round trip (sessionStorage is per tab and outlives the
 * navigation), and whoever reads it knows to keep asking for a few
 * seconds. See consumeTopUpReturn.
 */
const TOP_UP_RETURN_KEY = "ethos:topup-return";

/** How long a note stays meaningful. Longer than any webhook, short
 *  enough that a tab reopened an hour later does not poll for nothing. */
const TOP_UP_RETURN_TTL_MS = 10 * 60 * 1000;

function noteTopUpRedirect() {
  try {
    sessionStorage.setItem(TOP_UP_RETURN_KEY, String(Date.now()));
  } catch {
    /* private mode, or storage disabled — the balance still settles on
       the next ordinary refresh, it simply takes longer to notice. */
  }
}

/**
 * Did this tab just come back from a top-up? Reading CLEARS the note,
 * so a reload an hour later does not start polling again.
 *
 * @returns {boolean}
 */
export function consumeTopUpReturn() {
  try {
    const at = Number(sessionStorage.getItem(TOP_UP_RETURN_KEY));
    sessionStorage.removeItem(TOP_UP_RETURN_KEY);
    return Number.isFinite(at) && at > 0 && Date.now() - at < TOP_UP_RETURN_TTL_MS;
  } catch {
    return false;
  }
}

/** 33.75 -> "$33.75", 1000 -> "$1,000.00" */
export function formatUsd(amount) {
  const n = Number(amount);
  if (!Number.isFinite(n)) return "$0.00";
  return `$${n.toLocaleString(intlLocale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/**
 * The checkout URL from a response, whatever the API calls it — the same
 * tolerance stripe.js applies, for the same reason: the success payload
 * is described by a sample, not pinned by a contract.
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
 * Create a Stripe checkout session for a top-up.
 *
 * ⚠️ THE CARD REQUEST STAYS `{ amount_usd }` AND NOTHING ELSE — the exact
 * body this endpoint was specified with. UPI adds
 * `payment_method: "upi"` and crypto adds `payment_method: "crypto"`,
 * the same vocabulary /subscriptions/checkout already uses, so the two
 * flows cannot drift on what a rail is called. Card sends no such key at
 * all, not even "card".
 *
 * Only the literal PAYMENT_UPI / PAYMENT_CRYPTO values add the field.
 * That matters because a handler wired `onClick={start}` hands React's
 * event to the first parameter, and an event must never be able to turn
 * a card payment into another rail.
 *
 * ⚠️ UNCONFIRMED BY THE BACKEND. The endpoint was specified with
 * `amount_usd` alone. Stripe fixes `payment_method_types` when the
 * session is created, so if the API ignores this field the user gets a
 * CARD-ONLY Stripe page after choosing UPI or crypto — charged the right
 * amount through the wrong rail, and nothing here can detect it. Confirm
 * the field is honoured before relying on those two tabs.
 *
 * @param {{ amountUsd: number, paymentMethod?: string }} opts
 *   amountUsd: dollars, BEFORE tax
 *   paymentMethod: PAYMENT_UPI or PAYMENT_CRYPTO; anything else is card
 * @returns {Promise<{ checkoutUrl: string|null, sessionId: string|null }>}
 */
export async function startTopUp({ amountUsd, paymentMethod } = {}) {
  const amount = round2(amountUsd);
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new Error("No top-up amount was given.");
  }

  const body = { amount_usd: amount };
  if (paymentMethod === PAYMENT_CRYPTO || paymentMethod === PAYMENT_UPI) {
    body.payment_method = paymentMethod;
  }

  const res = await nodeServerAxios.post("/stripe/create-checkout-session", body);
  return {
    checkoutUrl: readCheckoutUrl(res.data),
    sessionId: readSessionId(res.data),
  };
}

/**
 * Top-up checkout state, shaped EXACTLY like useStripeCheckout's result
 * ({ status, error, checkoutUrl, start, reset }) so CheckoutModal can
 * drive either one without knowing which it has. That duck-typing is
 * what lets the popup be reused without a line of its payment logic
 * changing.
 *
 * @param {{ amountUsd: number }} opts
 */
export function useTopUpCheckout({ amountUsd }) {
  // idle | creating | redirecting | error
  const [status, setStatus] = useState("idle");
  const [error, setError] = useState(null);
  const [checkoutUrl, setCheckoutUrl] = useState(null);

  /**
   * A ref, not `status`: two clicks landing in the same tick both read
   * the pre-update state, and the thing being guarded is a payment.
   * The Pay button's `disabled` is the other half of this.
   */
  const inFlight = useRef(false);

  /**
   * @param {string} [paymentMethod] PAYMENT_UPI or PAYMENT_CRYPTO. Omit
   *   for card, which posts the body the endpoint was specified with.
   *   Normalised in startTopUp, not here, so every caller gets the same
   *   guarantee.
   */
  const start = useCallback(async (paymentMethod) => {
    if (inFlight.current) return;
    if (!(round2(amountUsd) > 0)) {
      setError(tx("account:billing.topUp.errors.chooseAmount", "Choose how many credits to buy."));
      setStatus("error");
      return;
    }

    inFlight.current = true;
    setError(null);
    setStatus("creating");

    try {
      const { checkoutUrl: url } = await startTopUp({ amountUsd, paymentMethod });

      if (!url) {
        setError(tx("account:billing.topUp.errors.noLink", "Checkout did not return a payment link."));
        setStatus("error");
        inFlight.current = false;
        return;
      }

      setCheckoutUrl(url);
      setStatus("redirecting");
      noteTopUpRedirect();
      window.location.assign(url);
      // The lock is deliberately NOT released here: this tab is leaving
      // for Stripe, and a second session must not be created on the way
      // out. reset() is the only way back to idle.
    } catch (err) {
      console.error("[billing] Top-up checkout failed:", err);
      setError(checkoutErrorMessage(err));
      setStatus("error");
      inFlight.current = false;
    }
  }, [amountUsd]);

  const reset = useCallback(() => {
    inFlight.current = false;
    setStatus("idle");
    setError(null);
    setCheckoutUrl(null);
  }, []);

  return { status, error, checkoutUrl, start, reset };
}
