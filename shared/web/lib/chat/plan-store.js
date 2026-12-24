"use client";

/**
 * The user's subscription plan (client only).
 * ------------------------------------------------------------------
 * Backed by GET /subscriptions/me — the API is the source of truth. The
 * store holds the answer so the model picker and the billing UI read one
 * value, and so `reconcileSelection` in ./model-store.js can consult it
 * from outside React.
 *
 * SIGNED OUT there is no subscription to fetch, so the plan falls back to
 * DEFAULT_PLAN_ID (see lib/billing/plans.js — currently "pro", a
 * development default that keeps chat usable while no model publishes a
 * Free tier). That fallback is the ONLY plan value not from the API.
 */

import { useSyncExternalStore } from "react";
import { DEFAULT_PLAN_ID, PLANS } from "@/lib/billing/plans";
import { getSubscription } from "@/lib/billing/subscription";

/** Gateway tier -> plan id. */
const PLAN_FOR_TIER = Object.fromEntries(
  PLANS.filter((p) => p.tier).map((p) => [p.tier.toUpperCase(), p.id]),
);

let plan = DEFAULT_PLAN_ID;
let subscription = null;
let status = "idle"; // idle | loading | ready | error
let error = null;
let loadedToken; // the authToken the current answer belongs to
// A failed lookup is retried a few times on its own (a restart of the API,
// a dropped connection), so a page never sits on "couldn't check" for long.
const RETRY_DELAYS_MS = [2000, 5000, 15000, 30000, 60000];
let retries = 0;
let retryTimer = null;
// How many times a failed lookup later succeeded: pages that loaded their
// data while the API was down remount on it (ReloadOnPlanRecovery).
let recoveries = 0;

/**
 * useSyncExternalStore compares snapshots by identity, so this object is
 * rebuilt only when something actually changes. Returning `plan` alone
 * would miss a loading -> ready transition that left the plan the same,
 * and rebuilding on every call would loop forever.
 */
let snap = { plan, subscription, status, error, recoveries, token: loadedToken };
const SERVER_SNAP = { plan: DEFAULT_PLAN_ID, subscription: null, status: "idle", error: null, recoveries: 0, token: undefined };

const listeners = new Set();

function emit() {
  snap = { plan, subscription, status, error, recoveries, token: loadedToken };
  listeners.forEach((l) => l());
}

function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const snapshot = () => snap;

/**
 * Resolve the plan for the current session.
 *
 * @param {string|null|undefined} authToken - Redux auth.authToken
 */
export function loadSubscription(authToken) {
  if (typeof window === "undefined") return;

  // Signed out: nothing to ask for, and asking would 401.
  if (!authToken) {
    if (loadedToken === null && status === "ready") return;
    loadedToken = null;
    subscription = null;
    error = null;
    status = "ready";
    plan = DEFAULT_PLAN_ID;
    emit();
    return;
  }

  if (loadedToken === authToken && (status === "ready" || status === "loading")) return;
  if (loadedToken !== authToken) retries = 0;
  clearTimeout(retryTimer);
  retryTimer = null;
  loadedToken = authToken;
  const recovering = status === "error";
  status = "loading";
  error = null;
  emit();

  getSubscription()
    .then((sub) => {
      subscription = sub;
      // No subscription is a real answer: that account is on Free.
      plan = sub?.tier ? PLAN_FOR_TIER[sub.tier.toUpperCase()] || "free" : "free";
      status = "ready";
      retries = 0;
      if (recovering) recoveries += 1;
      emit();
    })
    .catch((err) => {
      console.error("[billing] Failed to load subscription:", err);
      subscription = null;
      error = err;
      status = "error";
      // Reset rather than keep whatever the last answer was: a stale plan
      // could belong to a different account, and failing open beats
      // locking someone out of models over a transient error — the same
      // convention lib/ai/model-access.js follows.
      plan = DEFAULT_PLAN_ID;
      emit();
      const delay = RETRY_DELAYS_MS[retries];
      if (delay !== undefined) {
        retries += 1;
        retryTimer = setTimeout(() => {
          retryTimer = null;
          if (loadedToken === authToken && status === "error") loadSubscription(authToken);
        }, delay);
      }
    });
}

export const planStore = {
  get: () => plan,
  getSubscription: () => subscription,
  getStatus: () => status,
  getError: () => error,
  getRecoveries: () => recoveries,
  /** Whether the current answer belongs to this token (not a previous session's). */
  isFor: (authToken) => loadedToken === authToken,
  /** Re-read after a change (upgrade, cancel). */
  reload: () => {
    const token = loadedToken;
    retries = 0;
    loadedToken = undefined;
    loadSubscription(token);
  },
  subscribe,
};

/**
 * @returns {{plan: string, displayPlan: string, isUpgraded: boolean,
 *            subscription: object|null, status: string,
 *            error: Error|null, reload: Function, forToken: string|null|undefined}}
 *
 * `forToken` is the authToken the answer belongs to (null: signed out), so a
 * caller acting the instant a sign-in lands can wait for that account's plan.
 *
 * TWO PLAN VALUES, deliberately:
 *
 *   plan         what the user may USE. Falls back to DEFAULT_PLAN_ID
 *                when no subscription is known, so a signed-out visitor
 *                or a failed lookup does not lose access to every model.
 *
 *   displayPlan  what the user actually PAYS FOR, straight from the API.
 *                No subscription means Free, full stop — billing must
 *                never claim a plan the account does not have.
 *
 * `isUpgraded` follows displayPlan, since every caller asks it to decide
 * whether to show paid-account UI.
 */
export function useUserPlan() {
  const current = useSyncExternalStore(subscribe, snapshot, () => SERVER_SNAP);
  const displayPlan = current.subscription ? current.plan : "free";

  return {
    plan: current.plan,
    displayPlan,
    isUpgraded: displayPlan !== "free",
    subscription: current.subscription,
    status: current.status,
    error: current.error,
    recoveries: current.recoveries,
    forToken: current.token,
    reload: planStore.reload,
  };
}
