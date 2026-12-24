"use client";

/**
 * "That send was refused because the balance could not cover it."
 * ------------------------------------------------------------------
 * A property of the LAST ATTEMPT, not of the session — which is why it
 * is a store and not a prop. The send paths run in event handlers and
 * the notice renders above the composer; nothing connects the two but
 * this.
 *
 * ⚠️ IT IS NOT "THE BALANCE IS LOW". PlanNotice already warns about
 * that from the balance alone, standing. This is raised by a refusal
 * the reader just caused, and it clears the moment they change the
 * thing that caused it — the same rule the model-lock alert follows.
 *
 * ⚠️ THE SNAPSHOT IS ONE FROZEN OBJECT, REPLACED ONLY ON CHANGE.
 * useSyncExternalStore compares by identity: a fresh object from
 * getSnapshot re-renders forever, a mutated one never re-renders. Both
 * failures are silent.
 */

import { useSyncExternalStore } from "react";

const EMPTY = Object.freeze({ blocked: false, required: null, available: null });

let state = EMPTY;
const listeners = new Set();

function commit(next) {
  const frozen = Object.freeze(next);
  if (
    frozen.blocked === state.blocked &&
    frozen.required === state.required &&
    frozen.available === state.available
  ) {
    return;
  }
  state = frozen;
  for (const l of listeners) l();
}

function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const getSnapshot = () => state;
/** Never blocked on the server: the balance is read in the browser. */
const getServerSnapshot = () => EMPTY;

export function useCreditBlock() {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}

/** Read it outside React — the send gate runs in an event handler. */
export const readCreditBlock = () => state;

/** @param {{required: number|null, available: number|null}} figures */
export function setCreditBlock({ required = null, available = null } = {}) {
  commit({ blocked: true, required, available });
}

/**
 * Cleared when the reader changes what they are sending — a different
 * model, or a sent message — so the notice never outlives the attempt
 * that raised it.
 */
export function clearCreditBlock() {
  commit(EMPTY);
}

/** Test seam. */
export const creditBlockTestApi = {
  read: () => state,
  reset: () => {
    state = EMPTY;
    for (const l of listeners) l();
  },
};
