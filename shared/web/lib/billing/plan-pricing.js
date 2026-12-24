/**
 * Live plan prices — what Stripe actually charges.
 * ------------------------------------------------------------------
 * GET /subscriptions/plans ->
 *   { data: [{ tier, name, price_usd, stripe_price_id, is_enabled, … }] }
 *
 * PUBLIC: the endpoint answers 200 with no Authorization header (and
 * with a bogus one), so prices render for logged-out visitors too —
 * which matters, because the upgrade modal is reachable before sign-in.
 * Requested with `skipAuth` so a stale cookie cannot turn a public read
 * into a 401.
 *
 * WHY THIS EXISTS: the prices used to be string literals in plans.js and
 * drifted twice — Pro+ once advertised $100 while Stripe charged $40,
 * and the backend was repriced from $20/$40 to $19/$39 inside a single
 * day. A literal that must be hand-synced with a live billing system is
 * a wrong number waiting to happen, so the display now follows the API
 * and plans.js keeps its value only as a fallback.
 *
 * ⚠️ FREE IS DELIBERATELY EXCLUDED. The API prices the FREE tier at
 * "1.00" with a placeholder stripe_price_id of "free_tier"; rendering it
 * would advertise a $1 free plan. Free is presentational and keeps its
 * literal from plans.js, which now reads "$0".
 *
 * ⚠️ KEYED BY TIER **AND** INTERVAL, AND THAT IS A BUG FIX, NOT A
 * REFACTOR. This map used to be keyed by tier alone. The backend then
 * added a yearly row per tier, and because those rows arrive AFTER the
 * monthly ones, last-write-wins quietly replaced every monthly price
 * with its annual one: the live page advertised "$216 USD per month"
 * for Pro against a real charge of $20, and $2149.20 for Enterprise
 * against $199. A tier no longer identifies a price — only a tier plus
 * an interval does.
 *
 * Each entry also carries `listPrice` and `discountPercent`, which the
 * API supplies directly (`list_price_usd` is exactly the monthly rate
 * x12, `discount_percent` is 10.00). They are what the yearly card
 * strikes through and what the toggle's "Save 10%" badge reports, so
 * neither number is ever computed here.
 */

"use client";

import { useSyncExternalStore } from "react";
import nodeServerAxios from "@/lib/auth/node-server-axios";
import { BILLING_MONTHLY, BILLING_YEARLY } from "./billing-interval";

/**
 * "19.00" -> "$19", "19.50" -> "$19.50".
 *
 * Trailing ".00" is noise on a pricing card, but real cents must never
 * be dropped — rounding 19.50 to "$19" would understate the charge.
 */
export function formatPlanPrice(priceUsd) {
  const n = Number(priceUsd);
  if (!Number.isFinite(n)) return null;
  return Number.isInteger(n) ? `$${n}` : `$${n.toFixed(2)}`;
}

/** "10.00" -> 10, and anything that is not a positive number -> null. */
function percent(raw) {
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/**
 * API rows -> { TIER: { month: entry, year: entry } }.
 *
 * An entry is `{ price, listPrice, discountPercent, planId, stripePriceId, credits }`
 * where the two prices are display strings and `listPrice` is present
 * only when it is genuinely higher than what is charged — an equal
 * "list" price is not a discount, and striking through the same number
 * twice would be nonsense.
 *
 * Skips Free, anything unpriced, and any `billing_interval` this build
 * does not know. Ignoring an unknown period is the safe direction: a
 * quarterly row filed under "month" would misprice a card, whereas
 * ignoring it merely leaves a period unoffered.
 */
function adapt(payload) {
  const rows = payload?.data ?? payload;
  if (!Array.isArray(rows)) return {};

  const out = {};
  for (const row of rows) {
    const tier = typeof row?.tier === "string" ? row.tier.toUpperCase() : null;
    if (!tier || tier === "FREE") continue;

    const interval = row?.billing_interval;
    if (interval !== BILLING_MONTHLY && interval !== BILLING_YEARLY) continue;

    const price = formatPlanPrice(row.price_usd);
    if (!price) continue;

    const charged = Number(row.price_usd);
    const list = Number(row.list_price_usd);
    const discounted = Number.isFinite(list) && Number.isFinite(charged) && list > charged;

    out[tier] = out[tier] || {};
    out[tier][interval] = {
      price,
      listPrice: discounted ? formatPlanPrice(row.list_price_usd) : null,
      discountPercent: discounted ? percent(row.discount_percent) : null,
      planId: row.id ?? null,
      stripePriceId: row.stripe_price_id ?? null,
      /* credits_allowance for this period (yearly rows carry the year's total). */
      credits: Number.isFinite(Number(row.credits_allowance)) && Number(row.credits_allowance) > 0 ? Number(row.credits_allowance) : null,
    };
  }
  return out;
}

/**
 * Does the API actually sell anything on this period?
 *
 * The toggle asks before it renders. If the yearly rows are missing — an
 * older backend, a failed fetch, a tier disabled — the control is not
 * shown at all, rather than offering a period that resolves to no price
 * and silently falls back to the monthly literal.
 */
export function hasInterval(prices, interval) {
  return Object.values(prices || {}).some((byInterval) => byInterval?.[interval]);
}

/**
 * The saving the toggle advertises, as a whole number, or null.
 *
 * ⚠️ THE LARGEST ON OFFER, NOT AN AVERAGE. Every tier currently
 * discounts by the same 10%, but if they ever diverge, "Save 10%" beside
 * a plan that saves 16% understates the better deal, and claiming the
 * mean would be a number no customer can actually get. The badge is a
 * headline, so it quotes the best real one.
 */
export function bestDiscount(prices, interval) {
  let best = null;
  for (const byInterval of Object.values(prices || {})) {
    const pct = byInterval?.[interval]?.discountPercent;
    if (pct != null && (best === null || pct > best)) best = pct;
  }
  return best === null ? null : Math.round(best);
}

/**
 * The signed-in-or-not user's plan prices, keyed by gateway tier and
 * then by billing interval.
 * @param {{ signal?: AbortSignal }} [opts]
 * @returns {Promise<Record<string, Record<string, object>>>}
 */
export async function getPlanPrices({ signal } = {}) {
  const res = await nodeServerAxios.get("/subscriptions/plans", {
    signal,
    skipAuth: true,
  });
  return adapt(res.data);
}

/* ---- store: one fetch shared by every card ----------------------- */

let prices = {};
let status = "idle"; // idle | loading | ready | error
let loaded = false;

// useSyncExternalStore compares snapshots by identity, so this is
// rebuilt only when something actually changes — returning a fresh
// object each call is an infinite render loop, not a style choice.
let snap = { prices, status };
const SERVER_SNAP = { prices: {}, status: "idle" };

const listeners = new Set();
const emit = () => {
  snap = { prices, status };
  listeners.forEach((l) => l());
};

function subscribe(listener) {
  listeners.add(listener);
  // Lazily kick off the single fetch on first subscriber, so nothing
  // requests prices on a screen that never shows them.
  if (!loaded) {
    loaded = true;
    status = "loading";
    getPlanPrices()
      .then((next) => {
        prices = next;
        status = "ready";
        emit();
      })
      .catch((err) => {
        console.error("[billing] Failed to load plan prices:", err);
        status = "error";
        emit();
      });
  }
  return () => listeners.delete(listener);
}

/**
 * @returns {{prices: Record<string,Record<string,object>>, status: string}}
 *   `prices` is empty until the fetch resolves; callers fall back to the
 *   literal in lib/billing/plans.js so a card is never blank.
 */
export function usePlanPrices() {
  return useSyncExternalStore(subscribe, () => snap, () => SERVER_SNAP);
}
