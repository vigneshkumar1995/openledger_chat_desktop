"use client";

/**
 * "You're out of messages for today" — the guest daily cap, as state.
 * ------------------------------------------------------------------
 * Guests get a per-IP daily message allowance (10/day at the time of
 * writing). This holds whether it has run out, and the sentence the
 * backend gave for saying so.
 *
 * ⚠️ IT REPLACED A FAKE ASSISTANT TURN. The cap used to be delivered by
 * streaming the notice as a normal assistant message, so the apology
 * sat in the conversation, saved to IndexedDB, looking like something
 * the model had said. It is a property of the SESSION, not of any one
 * turn, which is why it lives in a store and renders beside the input.
 *
 * ⚠️ THE SNAPSHOT IS ONE FROZEN OBJECT, REPLACED ONLY ON CHANGE.
 * useSyncExternalStore compares by identity: building a fresh object
 * inside getSnapshot re-renders forever, and mutating one in place
 * never re-renders at all. Both failure modes are silent.
 *
 * ⚠️ PER TAB, AND KNOWINGLY SO. This is a module singleton, so a second
 * tab starts with its own copy and does not learn about the first tab's
 * refusal until its own send is refused. The quota is enforced per IP by
 * the backend, which is what makes that safe: the worst case is one
 * wasted request that comes back 429 and sets this immediately. Sharing
 * it across tabs would mean storage, and a cap written to storage
 * outlives the day it applied to.
 */

import { useSyncExternalStore } from "react";
import { planStore } from "@/lib/chat/plan-store";
import { rankForPlan } from "@/lib/ai/model-access";
import { tx } from "@/lib/i18n/translate";

/**
 * Used when the 429 carries no message of its own.
 *
 * Kept identical to GUEST_LIMIT_MESSAGE in lib/guest/server.js: one is
 * the server's fallback, this is the client's, and a reader must not be
 * able to tell which path produced the sentence they are looking at.
 */
export const GUEST_LIMIT_FALLBACK =
  "You\u2019ve reached the maximum number of requests allowed for today. " +
  "Please try again tomorrow, or create an account to access a higher " +
  "daily request limit.";

const EMPTY = Object.freeze({
  limited: false,
  message: "",
  /** True only when `message` is the BACKEND's sentence, not one we
   *  composed — see guestLimitMessage and setGuestLimit. */
  fromBackend: false,
  /** null = not known yet; a number = messages left today. */
  remaining: null,
  perDay: null,
  /**
   * Why `limited` is set: null (not limited, or the signed-in daily cap),
   * "credits" — the GUEST's free credits are spent or could not be read —
   * "insufficient" — some left, fewer than the last request needed
   * (setGuestInsufficient) — or "gateway" (setGuestBlocked). Only guests
   * ever get these; see setGuestCredits.
   */
  reason: null,
  /** The guest's balance, {remaining, allowance}; null = not known (or not a guest). */
  credits: null,
});

let state = EMPTY;
const listeners = new Set();

function commit(next) {
  const frozen = Object.freeze(next);
  /* Nothing changed: keep the same object so no reader re-renders. */
  if (
    frozen.limited === state.limited &&
    frozen.message === state.message &&
    frozen.remaining === state.remaining &&
    frozen.perDay === state.perDay &&
    frozen.reason === state.reason &&
    frozen.credits?.remaining === state.credits?.remaining &&
    frozen.credits?.allowance === state.credits?.allowance &&
    frozen.credits?.perUsd === state.credits?.perUsd
  ) {
    return;
  }
  state = frozen;
  for (const listener of listeners) listener();
}

function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const getSnapshot = () => state;
/** Never limited on the server: the cap is discovered in the browser. */
const getServerSnapshot = () => EMPTY;

/** The guest cap's current state. Re-renders the caller when it moves. */
export function useGuestLimit() {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}

/** Read it outside React — the send gate runs in an event handler. */
export const readGuestLimit = () => state;

/**
 * Notice for a spent guest allowance. Uses the backend sentence when it
 * sent one (that sentence includes chats remaining). Otherwise builds the
 * same shape from the numbers the session reported.
 */
/**
 * The sentence to show when the BACKEND SENT NONE.
 *
 * ⚠️ THIS USED TO SAY "for guest access" AND "Sign in" TO EVERYONE,
 * INCLUDING SIGNED-IN READERS. The wording is composed here, not by
 * Studio, so a Free account that hit its cap was told it had run out of
 * *guest* access and advised to sign in — while the button beside it
 * correctly offered Upgrade. Reported from a live screenshot; the text
 * matched this template byte for byte at perDay=10, left=0.
 *
 * `audience` is what the reader actually is. It is resolved at the
 * RENDER point (components/chat/thread.jsx), because only React knows
 * the session and plan — this module is a plain store and must not
 * start reaching for them.
 *
 * @param {{message?: string, remaining?: number, perDay?: number,
 *          audience?: {kind: "guest"|"upgradable"|"top", planName?: string}}} args
 */
export function guestLimitMessage({ message, remaining, perDay, audience } = {}) {
  const text = typeof message === "string" ? message.trim() : "";
  if (text) return text;
  const left = Number.isFinite(remaining) ? Math.max(0, remaining) : 0;
  const noun = left === 1 ? "chat" : "chats";
  /* GUEST_LIMIT_FALLBACK stays the English constant; the reader sees it
     in their language. */
  if (!Number.isFinite(perDay)) {
    return tx(
      "chat:guestLimit.fallback",
      "You\u2019ve reached the maximum number of requests allowed for today. Please try again tomorrow, or create an account to access a higher daily request limit.",
    );
  }

  const kind = audience?.kind || "guest";
  const scope =
    kind === "guest"
      ? tx("chat:guestLimit.scope.guest", "for guest access")
      : tx("chat:guestLimit.scope.plan", "on the {{plan}} plan", {
        plan: audience?.planName || tx("chat:guestLimit.scope.currentPlan", "current"),
      });
  /* The top tier has nothing above it to buy, so it is told what
     happened and not pointed at a page with nothing on it for them. */
  const cta =
    kind === "guest"
      ? " Sign in for a higher daily limit."
      : kind === "upgradable"
        ? " Upgrade for a higher daily limit."
        : "";
  // return (
  //   `Daily text chat limit reached (${perDay}/day) ${scope}. ` +
  //   `${left} ${noun} remaining.${cta}`
  // );
  return tx(
    "chat:guestLimit.reached",
    "You\u2019ve reached the maximum number of requests allowed for today ({{perDay}}/day) {{scope}}.. Please try again tomorrow, or create an account to access a higher daily request limit",
    { perDay, scope },
  );
}

/**
 * The cap has been reached. `message` is the backend's own wording when
 * it sent one, so a change of copy on their side needs no release here.
 */
export function setGuestLimit(message, { remaining, perDay } = {}) {
  const left = Number.isFinite(remaining) ? remaining : 0;
  /**
   * ⚠️ ONLY THE BACKEND'S WORDS ARE STORED. Composing our fallback here
   * froze a guest-flavoured sentence into state before anything knew
   * who was reading it. The renderer composes it instead, and
   * `fromBackend` is how it tells the two apart.
   */
  const fromBackend = typeof message === "string" && Boolean(message.trim());
  commit({
    ...state,
    limited: true,
    message: fromBackend ? message.trim() : "",
    fromBackend,
    remaining: left,
    perDay: Number.isFinite(perDay) ? perDay : state.perDay,
  });
}

/**
 * The plan the account PAYS FOR — never the one it may USE.
 *
 * ⚠️ `planStore.get()` IS THE WRONG READ HERE, AND EXPENSIVELY SO.
 * DEFAULT_PLAN_ID is "pro" (lib/billing/plans.js) — a deliberate
 * fail-open so a failed lookup never locks anyone out of a model. Used
 * for THIS decision it would hand an uncapped allowance to every guest,
 * every signed-out visitor and every transient network error. The paid
 * plan is `subscription ? plan : "free"`, the same rule useUserPlan
 * applies for `displayPlan`: billing must never claim a plan the
 * account does not have.
 */
const paidPlan = () => (planStore.getSubscription() ? planStore.get() : "free");

/**
 * Does `limit: 0` mean "no cap" for whoever is reading?
 *
 * The gateway sends {limit: 0, remaining: 0} to plans that have no
 * daily cap at all. Read as a spent allowance — which is what
 * `remaining <= 0` alone did — it put "usage limit exceeded" in front
 * of Pro, Pro+ and Enterprise readers on a fresh session.
 *
 * ⚠️ IT KEYS ON `limit`, NEVER ON `remaining`. A real cap that has
 * run out is {limit: 50, remaining: 0}, and that must still bite on
 * every plan including Enterprise. Keying on `remaining` would turn
 * this exemption into "paid accounts are never capped", which is a
 * different and much larger claim than the one being made.
 *
 * ⚠️ AN UNANSWERED PLAN COUNTS AS UNCAPPED. The quota frame can
 * arrive before /subscriptions/me does, and plan-store resets to the
 * default when that lookup fails — so demanding an answer would put the
 * very notice this removes back in front of a paying reader on a slow
 * network. Nothing is released by being wrong this way: a Free
 * account's real cap arrives as a POSITIVE limit, so it is judged by
 * the branch below and never by this one. The verdict is revisited the
 * moment the plan lands — see watchPlan.
 */
function zeroMeansUncapped() {
  if (planStore.getStatus() !== "ready") return true;
  return rankForPlan(paidPlan()) > rankForPlan("free");
}

/**
 * The last frame the gateway sent, kept so a LATE plan can re-judge it.
 *
 * Without this the decision would be frozen at the instant the frame
 * arrived, and the two orders — plan first, quota first — would give
 * the same reader different answers. It also covers an upgrade made
 * mid-session: the notice clears when the new plan lands rather than on
 * the next reload.
 */
let lastQuota = null;
let planWatch = null;

function watchPlan() {
  if (planWatch) return;
  planWatch = planStore.subscribe(() => applyChatQuota());
}

function applyChatQuota() {
  if (!lastQuota) return;
  const cap = lastQuota.limit;
  const left = lastQuota.remaining;

  if (cap <= 0 && zeroMeansUncapped()) {
    /**
     * No cap on this plan. NOTHING IS COMMITTED, on purpose.
     *
     * ⚠️ CLEARING `limited` WOULD NOT HAVE BEEN ENOUGH. perDay and
     * remaining would then hold 0 and 0, and ChatQuotaStatus renders
     * whenever both are finite and the reader is not limited — so the
     * alert would have been swapped for "0 of 0 free chats remaining today"
     * under the composer. Three readers share this state; the fix has
     * to be right for all of them, not just the one in the report.
     */
    return;
  }

  if (left <= 0) {
    /**
     * ⚠️ ZERO IS THE CAP HERE TOO. This used to commit `remaining: 0`
     * WITHOUT setting `limited`, unlike setGuestQuota directly below —
     * so a reader who ran out through this path saw the counter read
     * "0 of N free chats remaining today" with no notice beside it, and
     * learned there was a cap only when the next send was refused.
     *
     * The message comes from guestLimitMessage so it reads the same
     * whichever path spent the allowance.
     */
    commit({
      ...state,
      limited: true,
      /* Left empty unless the backend spoke — see setGuestLimit. */
      message: state.fromBackend ? state.message : "",
      remaining: 0,
      perDay: cap,
    });
    return;
  }
  commit({
    ...state,
    limited: false,
    message: "",
    remaining: left,
    perDay: cap,
  });
}

/**
 * The allowance the gateway reported for a SIGNED-IN reader.
 *
 * Guests never reach here: their cap arrives from the session endpoint
 * (setGuestQuota) and from a 429 (setGuestLimit), which is why this
 * change cannot touch them.
 */
export function setChatQuota({ limit, remaining }) {
  const cap = Number(limit);
  const left = Number(remaining);
  if (!Number.isFinite(cap) || !Number.isFinite(left)) return;
  lastQuota = { limit: cap, remaining: left };
  watchPlan();
  applyChatQuota();
}

/**
 * What the guest session reported on load.
 *
 * ⚠️ ZERO REMAINING IS THE CAP, WITHOUT WAITING FOR A REFUSED SEND.
 * This is what lets a returning guest see the notice on an empty
 * composer rather than having to type a message and have it bounced.
 * These two fields were previously fetched and discarded.
 */
export function setGuestQuota({ remaining, perDay }) {
  const left = Number.isFinite(remaining) ? remaining : null;
  const cap = Number.isFinite(perDay) ? perDay : state.perDay;
  if (left !== null && left <= 0) {
    commit({
      ...state,
      limited: true,
      /* Left empty unless the backend spoke — see setGuestLimit. */
      message: state.fromBackend ? state.message : "",
      remaining: 0,
      perDay: cap,
    });
    return;
  }
  commit({
    ...state,
    remaining: left,
    perDay: Number.isFinite(perDay) ? perDay : state.perDay,
  });
}

/**
 * The guest's credit balance — the guest allowance since 2026-12-15.
 * ------------------------------------------------------------------
 * Replaces the daily message count for guests (setGuestQuota is no longer
 * fed). Fed by lib/guest/credits.js with the server-rendered balance
 * (lib/guest/credits-for-request.js), and by a
 * 429 `guest_limit` refusal from /api/chat or the Soul trial.
 *
 * ⚠️ GUESTS ONLY. The signed-in Free cap shares this store through
 * setChatQuota; nothing here touches that path, and lib/guest/credits.js
 * only calls this while the reader is a guest.
 *
 * ⚠️ `failed` BLOCKS, AS ASKED. A balance that cannot be read puts the
 * same card up as an empty one (brief: "the credit validation fails").
 * The counts are kept as they were so the line under the composer does
 * not invent a number.
 *
 * `perUsd` is Studio's credits_per_usd: what turns a model's price into
 * credits for the "not enough credits" check before a send.
 *
 * @param {{remaining?: number, allowance?: number|null, perUsd?: number|null, failed?: boolean}} args
 */
export function setGuestCredits({ remaining, allowance, perUsd, failed = false } = {}) {
  const left = Number.isFinite(remaining) ? remaining : null;
  const credits =
    left === null
      ? state.credits
      : {
          remaining: Math.max(0, left),
          allowance: Number.isFinite(allowance) ? allowance : (state.credits?.allowance ?? null),
          perUsd: Number.isFinite(perUsd) && perUsd > 0 ? perUsd : (state.credits?.perUsd ?? null),
        };
  if (failed || (left !== null && left <= 0)) {
    commit({ ...state, limited: true, message: "", fromBackend: false, reason: "credits", credits });
    return;
  }
  if (left === null) return;
  /* Credits left — but a refusal the gateway already gave this guest still
     stands (setGuestBlocked): its cap does not reset because we re-read. */
  if (state.reason === "gateway") {
    commit({ ...state, limited: true, message: "", fromBackend: false, credits });
    return;
  }
  /* "Not enough for that request" stands until the balance GROWS: a re-read
     of the same (or a smaller) balance would let the same send fail again. */
  if (state.reason === "insufficient" && left <= (state.credits?.remaining ?? 0)) {
    commit({ ...state, limited: true, message: "", fromBackend: false, credits });
    return;
  }
  commit({ ...state, limited: false, message: "", fromBackend: false, reason: null, credits });
}

/**
 * The guest has credits left, but fewer than the request they just tried
 * is estimated to need (2026-12-15). Puts up the "not enough credits" card
 * with the same Sign in / Sign up button; nothing was sent. An empty
 * balance is not this — that is setGuestCredits({remaining: 0}).
 *
 * @param {{remaining?: number, allowance?: number|null}} [args] the balance, when known
 */
export function setGuestInsufficient({ remaining, allowance } = {}) {
  const left = Number.isFinite(remaining) ? remaining : null;
  if (left !== null && left <= 0) {
    setGuestCredits({ remaining: 0, allowance });
    return;
  }
  const credits =
    left === null
      ? state.credits
      : { ...(state.credits || {}), remaining: left, allowance: Number.isFinite(allowance) ? allowance : (state.credits?.allowance ?? null) };
  commit({ ...state, limited: true, message: "", fromBackend: false, reason: "insufficient", credits });
}

/**
 * The gateway refused this GUEST outright (its own cap on guest keys —
 * see isGuestGatewayCap in lib/guest/server.js). No count is kept or
 * shown for it: the refusal itself is the signal, and it puts up the same
 * Sign in card as spent credits. Cleared by signing in (clearGuestLimit).
 */
export function setGuestBlocked() {
  commit({ ...state, limited: true, message: "", fromBackend: false, reason: "gateway" });
}

/**
 * Signing in ends the guest session, so the cap stops applying — and the
 * notice must go with it, or a signed-in reader is told they are out of
 * guest messages.
 */
export function clearGuestLimit() {
  commit(EMPTY);
}

/** Test seam. */
export const guestLimitTestApi = {
  read: () => state,
  reset: () => {
    state = EMPTY;
    for (const listener of listeners) listener();
  },
};
