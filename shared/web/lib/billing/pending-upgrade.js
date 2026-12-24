/**
 * The plan someone picked before they had an account.
 * ------------------------------------------------------------------
 * Pressing a plan while signed out opens the sign-in dialog, and a
 * completed sign-in from the marketing site lands on /chat — a FULL
 * page load, because the landing is on the Pages Router and /chat is
 * not. Everything in memory is gone by the time they arrive, including
 * which plan they were buying. This is the note that survives the trip,
 * so the chat can reopen their checkout instead of asking them to find
 * the plan a second time.
 *
 * ⚠️ sessionStorage, NOT localStorage. The note is about one journey in
 * one tab: it should not outlive the tab, and it must not leak into a
 * second tab where someone never pressed anything. localStorage would
 * do both — and would reopen a checkout days later for a plan the
 * reader has long since forgotten choosing.
 *
 * Every access is wrapped: storage throws in private mode and in
 * embedded webviews, and a failure here must never break a sign-in.
 */

const KEY = "openledger:pending-upgrade";

/** @typedef {{ planId: string, interval: string|null, at: number }} PendingUpgrade */

/**
 * How long the note stays good.
 *
 * ⚠️ A SIGN-IN IS MINUTES, NOT HOURS. Without an expiry, a reader who
 * abandons the sign-in and carries on browsing would have a checkout
 * dialog ambush them the next time they opened the chat in that tab.
 */
const MAX_AGE_MS = 30 * 60 * 1000;

/** Remember what they were buying. Never throws. */
export function rememberPendingUpgrade({ planId, interval = null } = {}) {
  if (typeof window === "undefined" || !planId) return;
  try {
    window.sessionStorage.setItem(
      KEY,
      JSON.stringify({ planId, interval, at: Date.now() }),
    );
  } catch {
    /* storage unavailable — the flow still works, it just forgets */
  }
}

/** Read without consuming. Returns null when absent, stale or unreadable. */
export function peekPendingUpgrade() {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(KEY);
    if (!raw) return null;
    const value = JSON.parse(raw);
    if (!value || typeof value.planId !== "string") return null;
    if (!Number.isFinite(value.at) || Date.now() - value.at > MAX_AGE_MS) {
      clearPendingUpgrade();
      return null;
    }
    return value;
  } catch {
    return null;
  }
}

/** Forget it. Never throws. */
export function clearPendingUpgrade() {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(KEY);
  } catch {
    /* nothing to do */
  }
}

/* ------------------------------------------------------------------ */
/* the resume, as an external store                                   */
/* ------------------------------------------------------------------ */

/**
 * Which note is currently being resumed, if any.
 *
 * ⚠️ A STORE RATHER THAN useState, because the decision to resume is
 * made in an effect — it has to wait for a session — and setting state
 * synchronously inside an effect is what `react-hooks/set-state-in-effect`
 * forbids, with good reason: it schedules a second render pass before
 * the first has painted. Calling a store mutator from the effect and
 * reading it through useSyncExternalStore is the shape the rest of this
 * codebase already uses (see lib/auth/login-modal.js).
 */
let resuming = null;
const listeners = new Set();

export function subscribeResume(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** ⚠️ Returns the SAME object until it changes — a fresh one every call
 *  is the classic useSyncExternalStore infinite loop. */
export function getResumeSnapshot() {
  return resuming;
}

/** Nothing is ever resuming on the server. */
export function getResumeServerSnapshot() {
  return null;
}

export function beginResume(note) {
  if (!note) return;
  resuming = note;
  listeners.forEach((l) => l());
}

export function endResume() {
  if (!resuming) return;
  resuming = null;
  listeners.forEach((l) => l());
}
