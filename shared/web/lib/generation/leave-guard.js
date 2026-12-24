/**
 * Ask before leaving while something is generating.
 * ------------------------------------------------------------------
 *   if (await confirmLeave()) router.push(href);
 *
 * Resolves true at once when nothing is generating, so a guarded
 * navigation costs nothing in the normal case. Otherwise it opens the
 * one leave warning (components/generation/leave-warning.jsx) and
 * resolves with the choice: true for "It's Okay", false for Cancel.
 *
 * ⚠️ TWO SCOPES (2026-12-11). Navigation asks only about a generation
 * that would be LOST by leaving the page (Tools — `holdsNavigation`);
 * chat generations carry on in the background, so moving between pages
 * and chats is never interrupted. Log out asks about EVERY generation
 * (whenLogoutAllowed), because signing out ends them all.
 *
 * ⚠️ ONE QUESTION AT A TIME. A second confirmLeave() while the popup is
 * open does not stack a second popup: it shares the first answer. Two
 * triggers for one click (a link inside a guarded button) must never
 * ask twice.
 */

import { useSyncExternalStore } from "react";
import { currentGeneration, navigationGeneration, subscribeGenerations } from "./active-generations";

/** { kind, waiters: [resolve] } while the popup is open, else null. */
let pending = null;
/**
 * The user already said "It's Okay" in our popup. A navigation that then
 * reloads the page must not be asked about AGAIN by the browser's own
 * dialog (beforeunload). A NEW generation withdraws it, so an old answer
 * never covers a new generation.
 *
 * ⚠️ ONLY A NEW ONE, NOT AN ENDING ONE. Log out awaits its sign-out calls
 * and then reloads the page; a background answer finishing in that gap
 * used to withdraw the approval, and the browser asked a second time.
 */
let approved = false;
let lastCount = 0;
subscribeGenerations(() => {
  const count = currentGeneration()?.count || 0;
  if (count > lastCount) approved = false;
  lastCount = count;
});
const listeners = new Set();

function emit() {
  for (const fn of [...listeners]) {
    try {
      fn();
    } catch {
      /* ignore */
    }
  }
}

/** "navigation" (the default) or "logout". */
const generationFor = (scope) => (scope === "logout" ? currentGeneration() : navigationGeneration());

export function confirmLeave({ scope = "navigation" } = {}) {
  const gen = generationFor(scope);
  if (!gen) return Promise.resolve(true);
  return new Promise((resolve) => {
    if (pending) {
      pending.waiters.push(resolve);
      return;
    }
    pending = { kind: gen.kind, waiters: [resolve] };
    emit();
  });
}

/** The popup's answer. */
export function answerLeave(leave) {
  if (!pending) return;
  const { waiters } = pending;
  pending = null;
  approved = Boolean(leave);
  emit();
  for (const resolve of waiters) resolve(Boolean(leave));
}

/**
 * Run `fn` now if nothing is generating, otherwise once the user agrees.
 * ⚠️ SYNCHRONOUS IN THE NORMAL CASE: with nothing generating, `fn` runs in
 * the same tick as the click, exactly as it did before this guard existed.
 */
export function whenLeaveAllowed(fn, { scope = "navigation" } = {}) {
  if (!generationFor(scope)) return fn();
  confirmLeave({ scope }).then((ok) => {
    if (ok) fn();
  });
  return undefined;
}

/** Log out: asks about ANY generation, chat ones included (see the header). */
export function whenLogoutAllowed(fn) {
  return whenLeaveAllowed(fn, { scope: "logout" });
}

/** Wrap a navigation handler with whenLeaveAllowed. */
export function guarded(fn) {
  if (typeof fn !== "function") return fn;
  return (...args) => whenLeaveAllowed(() => fn(...args));
}

/** Has the user already agreed to leave (see `approved`)? */
export function leaveApproved() {
  return approved;
}

export function pendingLeave() {
  return pending;
}

export function subscribeLeave(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function usePendingLeave() {
  return useSyncExternalStore(subscribeLeave, pendingLeave, () => null);
}

export function __resetLeaveForTests() {
  pending = null;
  approved = false;
  lastCount = 0;
}
