"use client";

/**
 * The guest's free credit balance, in the browser.
 * ------------------------------------------------------------------
 * ⚠️ THE BROWSER NEVER REQUESTS IT. Like the model catalogue, the balance
 * is read on the server while the page renders (lib/guest/credits-for-
 * request.js) and streamed into the page; components/providers/guest-
 * credits-bridge.jsx hands it here (seedGuestCredits). There is no
 * /api/guest/credits route, and Studio, STUDIO_INTERNAL_API_KEY and the
 * guest key never reach the browser.
 *
 * When it is read — and only then, no polling:
 *  - with every page render (the first paint already has it);
 *  - after every guest request finishes, answered or failed
 *    (refreshGuestCredits from the chat transport, the Soul trial and the
 *    tool-page preview), which calls router.refresh() — the same refresher
 *    the catalogue uses — and the re-rendered layout reads it again;
 *  - a 429 `guest_limit` sets the store directly, no read needed.
 *
 * ⚠️ GUEST MODE IS A SWITCH, NOT A GUESS. The chat transport cannot see the
 * session, so refreshGuestCredits() does nothing unless a mounted screen
 * has said the reader is a guest, and a balance is only put in the store
 * while one has — a signed-in reader must never get the guest card.
 */

import { useEffect } from "react";
import { setGuestCredits } from "@/lib/chat/guest-limit-store";

/** How long a refresh waits for the re-rendered balance before giving up. */
const REFRESH_WAIT_MS = 15_000;

/** How many mounted screens say "this reader is a guest". */
let guestScreens = 0;
/** The last balance the server rendered: a balance, {failed:true}, or null (not a guest). */
let latest = null;
/** A server-rendered balance is on its way (the bridge has a pending promise). */
let seedPending = false;
/** router.refresh(), registered by the bridge. */
let refresher = null;
/** A refresh is running: who is waiting for its balance. */
let waiters = null;
/** A refresh was asked for while one was running: run once more after it. */
let again = false;

const isGuestMode = () => guestScreens > 0;

/** Is a guest screen mounted? The chat transport asks before it applies a
 *  gateway quota frame: guests get no daily count, only credits. */
export const isGuestCreditsMode = isGuestMode;

/** The balance as the callers of refreshGuestCredits see it. */
const balanceOf = (data) =>
  data && Number.isFinite(data.remaining) ? { remaining: data.remaining, allowance: data.allowance ?? null } : null;

function apply(data) {
  if (!data) return;
  if (data.failed || !Number.isFinite(data.remaining)) {
    // DEV CHECK (temporary): a failed read blocks the guest, so say so.
    console.log("[guest-credits] server-rendered balance → failed");
    setGuestCredits({ failed: true });
    return;
  }
  // DEV CHECK (temporary): the balance the server rendered. Counts only, no key.
  console.log("[guest-credits] server-rendered balance →", { remaining: data.remaining, allowance: data.allowance });
  setGuestCredits({ remaining: data.remaining, allowance: data.allowance ?? null, perUsd: data.perUsd ?? null });
}

/** The bridge: a server-rendered balance is on its way. */
export function markGuestCreditsPending() {
  seedPending = true;
}

/** The bridge: router.refresh(), or null when it unmounts. */
export function setGuestCreditsRefresher(fn) {
  refresher = fn;
  return () => {
    if (refresher === fn) refresher = null;
  };
}

/**
 * The bridge: the server-rendered balance arrived.
 * @param {{remaining: number, allowance: number|null} | {failed: true} | null} data
 */
export function seedGuestCredits(data) {
  seedPending = false;
  latest = data;
  if (isGuestMode()) apply(data);
  const done = waiters;
  waiters = null;
  if (done) {
    for (const resolve of done) resolve(balanceOf(data));
    if (again) {
      again = false;
      refreshGuestCredits({ force: true });
    }
  }
}

/**
 * Ask for a fresh balance: re-render the page's server data. Resolves to the
 * balance, or null when it could not be read, the reader is not a guest, or
 * nothing can refresh it.
 *
 * @param {{ force?: boolean }} [opts] force = even with no guest screen
 *   mounted (the tool-page preview, which is guest-only by construction)
 * @returns {Promise<{remaining: number, allowance: number|null}|null>}
 */
export function refreshGuestCredits({ force = false } = {}) {
  if (!force && !isGuestMode()) return Promise.resolve(null);
  if (!refresher) return Promise.resolve(null);
  return new Promise((resolve) => {
    if (waiters) {
      again = true;
      waiters.push(resolve);
      return;
    }
    waiters = [resolve];
    const mine = waiters;
    setTimeout(() => {
      if (waiters !== mine) return;
      waiters = null;
      again = false;
      for (const r of mine) r(null);
    }, REFRESH_WAIT_MS);
    refresher();
  });
}

/**
 * Declare this screen a guest screen while `enabled`, and show the balance
 * the server rendered. With none (the page was rendered for a signed-in
 * reader who has since signed out), ask for one.
 *
 * @param {boolean} enabled  the reader is a guest on a screen that spends credits
 */
export function useGuestCreditsSync(enabled) {
  useEffect(() => {
    if (!enabled) return undefined;
    guestScreens += 1;
    if (latest) apply(latest);
    else if (!seedPending) refreshGuestCredits();
    return () => {
      guestScreens = Math.max(0, guestScreens - 1);
    };
  }, [enabled]);
}

/** Test seam. */
export const guestCreditsTestApi = {
  reset: () => {
    guestScreens = 0;
    latest = null;
    seedPending = false;
    refresher = null;
    waiters = null;
    again = false;
  },
  setGuestScreens: (n) => {
    guestScreens = n;
  },
};
