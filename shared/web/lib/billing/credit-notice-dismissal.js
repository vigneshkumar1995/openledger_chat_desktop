"use client";

/**
 * "I have seen the low-credit warning, hide it for now."
 * ------------------------------------------------------------------
 * One flag for the whole tab, read by every PlanNotice on screen.
 *
 * ⚠️ IN MEMORY ONLY. NOT localStorage, NOT sessionStorage, AND THAT IS
 * THE REQUIREMENT RATHER THAN AN OMISSION. The alert has to come back
 * on refresh; sessionStorage survives a refresh (it lives until the tab
 * closes), so using it would hide the warning across reloads and leave
 * someone running out of credits with nothing on screen saying so. A
 * module variable is cleared by the page load itself, which is exactly
 * the lifetime asked for — and it is a dismissal, not a preference, so
 * there is nothing worth persisting.
 *
 * ⚠️ ONE FLAG, NOT ONE PER SURFACE. The notice renders on Classic Chat,
 * Compare and twice in the Studio, and they are all saying the same
 * thing about the same balance. Closing it in one place closes it in
 * all of them until the next load; otherwise dismissing it in Chat and
 * walking to Studio — a client-side navigation, not a new session —
 * would hand it straight back.
 *
 * ⚠️ THE SNAPSHOT IS A BOOLEAN, DELIBERATELY. useSyncExternalStore
 * compares snapshots by identity: an object rebuilt on every call
 * re-renders forever, and one cached too eagerly never re-renders at
 * all. A primitive has neither failure mode.
 *
 * Module state is per TAB (each tab evaluates its own copy), which is
 * the right scope here — a second tab is a second view of the app and
 * shows the warning on its own terms.
 */

import { useSyncExternalStore } from "react";

let dismissed = false;
const listeners = new Set();

function emit() {
  for (const listener of listeners) listener();
}

/** Hide the low-credit notice until this page is loaded again. */
export function dismissCreditNotice() {
  if (dismissed) return;
  dismissed = true;
  emit();
}

/**
 * Show it again.
 *
 * Called when the reader signs OUT, so that signing back in — which can
 * happen without a page load, through the login modal — starts clean.
 * "Log in again and it is back" is part of the brief, and a wallet or
 * social sign-in does not necessarily reload anything.
 */
export function resetCreditNoticeDismissal() {
  if (!dismissed) return;
  dismissed = false;
  emit();
}

function subscribe(onStoreChange) {
  listeners.add(onStoreChange);
  return () => listeners.delete(onStoreChange);
}

function getSnapshot() {
  return dismissed;
}

/* The server has no tab, and the first client render must agree with
   the HTML it is hydrating: never dismissed. */
function getServerSnapshot() {
  return false;
}

/** @returns {boolean} whether the low-credit notice is hidden for now. */
export function useCreditNoticeDismissed() {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
