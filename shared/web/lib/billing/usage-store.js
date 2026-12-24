/**
 * Shared usage snapshot for surfaces outside Settings → Usage.
 * ------------------------------------------------------------------
 * The sidebar account row wants the remaining budget alongside the plan
 * name. It could fetch GET /users/usage itself, but the account row is
 * mounted on every page — so a per-component fetch would issue that
 * request on every navigation. This holds ONE answer per token and hands
 * it to every subscriber, the same shape as lib/chat/plan-store.js.
 *
 * Settings → Usage deliberately keeps its own fetch: it needs a retry
 * button, a distinct error panel, and refetch-on-plan-change, none of
 * which belong in a store feeding a one-line summary. The duplicate GET
 * only happens while that tab is open.
 *
 * REFRESHING. The first load is once-per-token, but the figure has to
 * track reality afterwards: it drops when a run costs money and changes
 * outright on an upgrade. `refreshUsage()` re-asks, bypassing the
 * once-per-token guard, and is throttled so the several triggers that
 * call it (run completion, tab focus, plan change) cannot stack up into
 * a request storm. A refresh that FAILS keeps the previous figure rather
 * than blanking it — a balance that vanishes because one poll failed is
 * worse than one a few seconds stale.
 *
 * CREDITS. `remaining` is a credit balance; prices are USD and
 * `creditsPerUsd` (Studio's rate, published to ./credits-rate.js) converts
 * between them.
 *
 * AFTER A PAID RUN, noteSpendUsd() lowers the shown balance at once by the
 * run's cost and schedules forced re-reads. The gateway records the charge
 * about a minute later, so a read before then (a re-read, or a new page
 * load) still has the old balance: the deduction is kept in sessionStorage
 * with the balance it was taken from, and laid over any read that is not yet
 * below that balance. A read below it means the charge landed: the server's
 * figure is shown as is and the deduction is dropped, so nothing is
 * subtracted twice. It also expires after PENDING_SPEND_MS, and on sign-out.
 */

"use client";

import { useEffect, useSyncExternalStore } from "react";
import { getUsage } from "@/lib/billing/usage";
import { knownCreditsRate, setCreditsRate, subscribeCreditsRate } from "./credits-rate";

let usage = null;
let status = "idle"; // idle | loading | ready | error
let loadedToken;

/** Floor between network reads, so many triggers cost at most one GET. */
const MIN_REFETCH_MS = 15_000;
let lastFetchAt = 0;
let inFlight = false;

// useSyncExternalStore compares snapshots by identity, so this is
// rebuilt only when something changes — a fresh object per call is an
// infinite render loop.
let snap = { usage, status };
const SERVER_SNAP = { usage: null, status: "idle" };

const listeners = new Set();
const emit = () => {
  setCreditsRate(usage?.creditsPerUsd);
  snap = { usage, status };
  listeners.forEach((l) => l());
};

const subscribe = (listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/**
 * Fetch usage for this session, once.
 * @param {string|null|undefined} authToken
 */
export function loadUsage(authToken) {
  if (typeof window === "undefined") return;

  // Signed out: nothing to ask for, and asking would 401.
  if (!authToken) {
    writePendingSpend(null);
    serverRemaining = null;
    if (loadedToken === null && status === "ready") return;
    loadedToken = null;
    usage = null;
    status = "ready";
    emit();
    return;
  }

  if (loadedToken === authToken && (status === "ready" || status === "loading")) return;
  loadedToken = authToken;
  status = "loading";
  emit();
  fetchNow();
}

/** The GET itself. Callers decide whether it is allowed to happen. */
function fetchNow() {
  inFlight = true;
  lastFetchAt = Date.now();
  const token = loadedToken;

  return getUsage()
    .then((next) => {
      // A sign-out (or a different account) landed while this was in
      // flight: that answer describes a session we are no longer in.
      if (loadedToken !== token) return;
      usage = withPendingSpend(next);
      status = "ready";
    })
    .catch((err) => {
      if (loadedToken !== token) return;
      console.error("[billing] Failed to load usage:", err);
      status = "error";
      // `usage` is deliberately NOT cleared: on a first load it is
      // already null, and on a refresh the last known figure is better
      // than a blank. See the header.
    })
    .finally(() => {
      inFlight = false;
      emit();
    });
}

/**
 * Re-read usage for the current session.
 *
 * Safe to call from anywhere and often: it no-ops when signed out, when
 * a request is already in flight, and when the last read was under
 * MIN_REFETCH_MS ago. `force` skips only the throttle — used where the
 * figure is known to have changed, such as a plan upgrade.
 */
export function refreshUsage({ force = false } = {}) {
  if (typeof window === "undefined") return;
  if (!loadedToken) return; // signed out, or nothing loaded yet
  if (inFlight) return;
  if (!force && Date.now() - lastFetchAt < MIN_REFETCH_MS) return;
  fetchNow();
}

/** How long a deduction the server has not caught up with is kept over its reads: past the last re-read, so a slow gateway flush never shows the old balance again. */
export const PENDING_SPEND_MS = 120_000;
const PENDING_KEY = "billing:pending-spend";

/** @returns {{credits:number, base:number, at:number}|null} */
function readPendingSpend() {
  try {
    const p = JSON.parse(window.sessionStorage.getItem(PENDING_KEY) || "null");
    const valid = p && [p.credits, p.base, p.at].every(Number.isFinite) && p.credits > 0;
    return valid && Date.now() - p.at < PENDING_SPEND_MS ? p : null;
  } catch {
    return null;
  }
}

function writePendingSpend(p) {
  try {
    if (p) window.sessionStorage.setItem(PENDING_KEY, JSON.stringify(p));
    else window.sessionStorage.removeItem(PENDING_KEY);
  } catch {
    /* storage unavailable: the estimate lasts until the next read only */
  }
}

/** The server's balance last read, before any deduction was laid over it. */
let serverRemaining = null;

/** A server read with the pending deduction laid over it, while the read has not caught up with it. */
function withPendingSpend(next) {
  const remaining = next?.remaining;
  if (typeof remaining !== "number" || !Number.isFinite(remaining)) return next;
  serverRemaining = remaining;
  const pending = readPendingSpend();
  if (!pending || remaining < pending.base - 1e-9) {
    writePendingSpend(null);
    return next;
  }
  return {
    ...next,
    remaining: loweredBalance(remaining, pending.credits),
    spend: typeof next.spend === "number" ? next.spend + pending.credits : next.spend,
  };
}

/** Forced re-reads after a paid run. The gateway batch-writes spend about every 15 s, and a busy one later. */
export const SPEND_REFRESH_DELAYS_MS = [20_000, 45_000, 75_000];
let settleTimers = [];

/** The balance less `credits`, never below 0: no plan's balance is shown negative. */
function loweredBalance(remaining, credits) {
  return Math.max(0, remaining - credits);
}

/**
 * A run or a media job just cost `usd`: show the balance without it now,
 * then re-read from the server at each delay. Signed out (or nothing loaded
 * yet) it does nothing. With no known cost (null) or no rate the figure is
 * left alone and only the re-reads happen.
 */
export function noteSpendUsd(usd, { delays = SPEND_REFRESH_DELAYS_MS, schedule = setTimeout, cancel = clearTimeout } = {}) {
  if (typeof window === "undefined" || !loadedToken) return;
  const rate = usage?.creditsPerUsd ?? knownCreditsRate();
  const credits = typeof usd === "number" && Number.isFinite(usd) && usd > 0 && rate ? usd * rate : 0;
  if (credits > 0 && typeof usage?.remaining === "number") {
    const pending = readPendingSpend();
    const base = pending?.base ?? serverRemaining ?? usage.remaining;
    writePendingSpend({ credits: (pending?.credits ?? 0) + credits, base, at: Date.now() });
    usage = {
      ...usage,
      remaining: loweredBalance(usage.remaining, credits),
      spend: typeof usage.spend === "number" ? usage.spend + credits : usage.spend,
    };
    emit();
  }
  settleTimers.forEach(cancel);
  settleTimers = delays.map((ms) => schedule(() => refreshUsage({ force: true }), ms));
}

export const usageStore = {
  get: () => usage,
  refresh: refreshUsage,
  /**
   * Adopt a snapshot someone else already paid for.
   *
   * Settings → Usage runs its own GET (it needs a retry button and an
   * error panel a one-line subline has no use for). Handing the result
   * here means opening that tab also freshens the sidebar, and the two
   * surfaces cannot sit on screen disagreeing about the same number.
   */
  put: (next) => {
    if (!loadedToken) return;
    usage = withPendingSpend(next);
    status = "ready";
    lastFetchAt = Date.now();
    emit();
  },
  reload: () => {
    const token = loadedToken;
    loadedToken = undefined;
    loadUsage(token);
  },
  subscribe,
};

/** @returns {{usage: object|null, status: string}} */
export function useUsage() {
  return useSyncExternalStore(subscribe, () => snap, () => SERVER_SNAP);
}

/**
 * Studio's credits_per_usd when /users/usage landed without one: GET
 * /api/agentic/v2/credits-rate, one request at a time, retried no sooner
 * than RATE_RETRY_MS after a failure.
 */
const RATE_RETRY_MS = 60_000;
let rateInFlight = null;
let rateFailedAt = -Infinity;

/** @returns {Promise<number|null>} */
export function loadCreditsRate({ fetchImpl = globalThis.fetch, now = Date.now } = {}) {
  if (knownCreditsRate() !== null) return Promise.resolve(knownCreditsRate());
  if (rateInFlight) return rateInFlight;
  if (now() - rateFailedAt < RATE_RETRY_MS || typeof fetchImpl !== "function") return Promise.resolve(null);
  rateInFlight = Promise.resolve()
    .then(() => fetchImpl("/api/agentic/v2/credits-rate", { credentials: "same-origin" }))
    .then(async (res) => (res.ok ? (await res.json())?.credits_per_usd : null))
    .catch(() => null)
    .then((rate) => {
      setCreditsRate(Number(rate));
      if (knownCreditsRate() === null) rateFailedAt = now();
      return knownCreditsRate();
    })
    .finally(() => {
      rateInFlight = null;
    });
  return rateInFlight;
}

/**
 * Studio's credits_per_usd for components, or null while unknown (callers
 * then show a placeholder, never USD). Normally it arrives with /users/usage; only once that has
 * answered without one is the rate route asked.
 */
export function useCreditsRate() {
  const rate = useSyncExternalStore(subscribeCreditsRate, knownCreditsRate, () => null);
  const { usage: current, status: state } = useUsage();
  const settled = state === "error" || (state === "ready" && current !== null);
  useEffect(() => {
    if (rate === null && settled) loadCreditsRate();
  }, [rate, settled]);
  return rate;
}

/** Test hook: forget the rate loader's failure and in-flight request. */
export function _resetCreditsRateLoader() {
  rateInFlight = null;
  rateFailedAt = -Infinity;
}
