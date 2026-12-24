/**
 * Which models a plan unlocks.
 * ------------------------------------------------------------------
 * The gateway publishes a `subscription_tier` per model; the user's plan
 * carries the tier it grants (lib/billing/plans.js). Access is the
 * comparison of those two, so nothing here knows about individual
 * models — a new model or a new tier needs no code change.
 *
 * ⚠️ THIS IS PRESENTATION ONLY. The gateway serves whatever model id the
 * client sends and has no idea what the user pays for, so a locked model
 * is unreachable through the picker but not actually protected. Real
 * enforcement has to happen server-side.
 */

import { getPlan, planTier } from "@/lib/billing/plans";

/**
 * The free-tier chat model: what a guest or a Free-plan user starts on.
 *
 * ⚠️ NAMED HERE, UNLIKE EVERYTHING ELSE IN THIS FILE. Access is derived
 * from the published tier and knows no individual models — and that is
 * still true of who may SEE this one. But a viewer with no stored choice
 * has to land on a specific model, and "which model" cannot be read off
 * a tier. So the id is named once, here beside the rule that reveals it,
 * rather than in the three places that need a default.
 */
export const FREE_TIER_MODEL_ID = "qwen3-vl-32b-instruct-free";

/**
 * Fallback id when the guest allowlist has not been loaded yet.
 * Studio's GUEST_MODEL_IDS is the source of truth after guest-session.
 */
export const PRE_LOGIN_MODEL_ID = FREE_TIER_MODEL_ID;

/** Mutable allowlist — replaced when /proxyllm/guest-session answers. */
let guestAllowlist = new Set([PRE_LOGIN_MODEL_ID]);

/**
 * Replace the guest model allowlist (short list from studio).
 * @param {string[]} ids
 */
export function setGuestModelAllowlist(ids) {
  const next = (Array.isArray(ids) ? ids : [])
    .map((id) => String(id || "").trim())
    .filter(Boolean);
  guestAllowlist = new Set(next.length > 0 ? next : [PRE_LOGIN_MODEL_ID]);
}

/** @returns {string[]} */
export function getGuestModelAllowlist() {
  return [...guestAllowlist];
}

/** @param {string} modelId */
export function isGuestModelAllowed(modelId) {
  return guestAllowlist.has(modelId);
}

/**
 * Tier ladder, lowest first. A plan unlocks its own tier and everything
 * below it — an Enterprise subscriber can obviously use a Pro model.
 *
 * The gateway publishes `Free` on two models and spells it differently
 * on each — "Free" on qwen3-vl-32b-instruct-free, "FREE" on
 * text-embedding-3-small. tierKey() below is what lands both on rank 0;
 * matching the string would have caught only one of them.
 */
const TIER_RANK = {
  free: 0,
  pro: 1,
  "pro+": 2,
  enterprise: 3,
};

/** Normalise a published tier ("PRO+", " pro plus ") to a rank key. */
function tierKey(tier) {
  return String(tier ?? "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "");
}

/**
 * The rank a tier name maps to, or null when it is missing or unknown.
 * Null is what makes the checks below FAIL OPEN — a tier the backend
 * renames should not lock every user out of that model.
 */
function rankOf(tier) {
  const key = tierKey(tier);
  return key in TIER_RANK ? TIER_RANK[key] : null;
}

/** The rank a plan grants. Free grants rank 0, not "nothing". */
export function rankForPlan(planId) {
  const tier = planTier(planId);
  return tier === null ? TIER_RANK.free : (rankOf(tier) ?? TIER_RANK.free);
}

/**
 * Is this model out of reach on the given plan?
 *
 * @param {{subscriptionTier?: string, id?: string}} model
 * @param {string} planId - a plan id from lib/billing/plans.js
 * @param {{signedIn?: boolean}} [opts] - `signedIn` defaults to TRUE, so a
 *   caller that does not know (the server, which has no session here)
 *   keeps the plan-only behaviour it has always had.
 * @returns {boolean} false whenever the answer is not clearly "yes"
 */
export function isModelLocked(model, planId, { signedIn = true } = {}) {
  // Checked first: a guest's plan is a fallback, not a fact, so the tier
  // ladder below would happily unlock Pro models for them.
  if (!signedIn) return !guestAllowlist.has(model?.id);

  const required = rankOf(model?.subscriptionTier);
  if (required === null) return false; // no tier published, or unknown → open
  return required > rankForPlan(planId);
}

/**
 * Is this model free-tier — reachable WITHOUT paying, and so (see
 * isModelHidden) not offered to anyone who has?
 *
 * Fails open like the rest of the file: a tier the backend renames reads
 * as "not free" and the model keeps being listed for everyone, which is
 * the harmless direction.
 *
 * @param {{subscriptionTier?: string}} model
 */
export function isFreeTierOnly(model) {
  return rankOf(model?.subscriptionTier) === TIER_RANK.free;
}

/**
 * Does this viewer live on the free tier — a guest, or a Free plan?
 *
 * @param {string} planId
 * @param {{signedIn?: boolean}} [opts]
 */
export function isFreeTierViewer(planId, { signedIn = true } = {}) {
  // A guest has no plan, so rankForPlan would answer from a fallback.
  if (!signedIn) return true;
  return rankForPlan(planId) === TIER_RANK.free;
}

/**
 * Should this model be left OUT of the catalogue entirely for this
 * viewer? Free-tier models are, for anyone on a paid plan.
 *
 * ⚠️ HIDDEN, NOT LOCKED, AND THAT IS THE WHOLE POINT. isModelLocked only
 * ever locks UPWARD (`required > granted`), so a free-tier model is
 * reachable from every plan and would be listed to everybody. Routing
 * this through the lock instead would have shown a Pro subscriber a
 * greyed-out row inviting them to upgrade — to reach a model their plan
 * already covers. There is no upgrade to offer, so there is no row.
 *
 * ⚠️ `planKnown` DEFAULTS TO FALSE, WHICH ERRS TOWARDS SHOWING. The
 * store's plan starts at DEFAULT_PLAN_ID ("pro") — a PAID guess — and
 * lib/chat/plan-store.js reports that same guess when the subscription
 * lookup fails, so a plan id of "pro" alone does not mean the user pays
 * for anything. Hiding on the guess would mean a Free user whose plan
 * call is slow watches their one model vanish, and a Free user whose
 * plan call FAILS never sees it at all — stranded on a catalogue where
 * every visible model is one the gateway will refuse them. Showing on
 * the guess costs a paid subscriber one extra row for one render, so the
 * caller passes `planKnown` from the plan store's `status`.
 *
 * @param {{subscriptionTier?: string}} model
 * @param {string} planId
 * @param {{signedIn?: boolean, planKnown?: boolean}} [opts]
 * @returns {boolean}
 */
export function isModelHidden(
  model,
  planId,
  { signedIn = true, planKnown = false } = {},
) {
  if (!isFreeTierOnly(model)) return false;
  if (!signedIn || !planKnown) return false;
  return !isFreeTierViewer(planId, { signedIn });
}

/**
 * The cheapest plan that unlocks this model, for the picker's lock
 * label. Null when the model needs no upgrade or its tier is unknown.
 *
 * @returns {{id: string, name: string}|null}
 */
export function requiredPlanFor(model) {
  const required = rankOf(model?.subscriptionTier);
  if (required === null) return null;

  // The plan whose granted rank first covers the model's requirement.
  const match = ["free", "pro", "pro_plus", "enterprise"].find(
    (id) => rankForPlan(id) >= required,
  );
  return match ? { id: match, name: getPlan(match).name } : null;
}

/**
 * Sort group for the picker: the user's own tier first, then anything
 * else they can use, then what their plan does not cover.
 *
 *   0  tier is exactly what this plan grants  ("your plan's models")
 *   1  usable but from a lower tier, or no tier published
 *   2  locked — needs a higher plan
 *
 * Derived from the published tier and the plan alone, so a new tier or
 * model orders itself with no change here.
 *
 * @param {{subscriptionTier?: string}} model
 * @param {string} planId
 * @param {{signedIn?: boolean}} [opts]
 * @returns {0|1|2}
 */
export function tierPriority(model, planId, opts) {
  if (isModelLocked(model, planId, opts)) return 2;

  const required = rankOf(model?.subscriptionTier);
  return required !== null && required === rankForPlan(planId) ? 0 : 1;
}
