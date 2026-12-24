"use client";

/**
 * "That model needs a subscription" — the locked-model alert, as state.
 * ------------------------------------------------------------------
 * Premium models are now LISTED AND CLICKABLE for everyone. The plan is
 * no longer checked when the list is drawn; it is checked when a model
 * is actually chosen, and a refusal lands here rather than silently
 * doing nothing.
 *
 * ⚠️ WHY NOT A MODAL. The picker is itself a modal at z-[200], so a
 * notice rendered beside the composer would open UNDERNEATH it and be
 * invisible until the picker closed. The refusal therefore closes the
 * picker and states itself above the input — the same place, and the
 * same card, as the guest daily-cap notice. Two different refusals that
 * both mean "this send cannot happen yet" look alike on purpose.
 *
 * ⚠️ ONE FROZEN SNAPSHOT, REPLACED ONLY ON CHANGE. useSyncExternalStore
 * compares by identity: a fresh object from getSnapshot re-renders
 * forever, mutating one in place never re-renders at all. Same rule as
 * lib/chat/guest-limit-store.js.
 */

import { useSyncExternalStore } from "react";

const EMPTY = Object.freeze({
  /** null, or the refusal to show. */
  alert: null,
});

/**
 * @typedef {object} ModelLockAlert
 * @property {"guest"|"upgrade"} kind which button to offer
 * @property {string} message the sentence to show
 * @property {string} modelId what was refused, so a repeat is a no-op
 */

let state = EMPTY;
const listeners = new Set();

function commit(next) {
  const frozen = Object.freeze(next);
  const a = frozen.alert;
  const b = state.alert;
  const same =
    a === b ||
    (a && b && a.kind === b.kind && a.message === b.message && a.modelId === b.modelId);
  if (same) return;
  state = frozen;
  for (const listener of listeners) listener();
}

const subscribe = (listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

const getSnapshot = () => state;
/** Never raised on the server: nothing has been clicked yet. */
const getServerSnapshot = () => EMPTY;

/** The current refusal, or null. */
export function useModelLockAlert() {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot).alert;
}

/**
 * Refuse a model, and say why.
 * @param {ModelLockAlert} alert
 */
export function setModelLockAlert(alert) {
  commit({ alert: Object.freeze({ ...alert }) });
}

/**
 * Take the notice down.
 *
 * Called when a model that IS allowed gets picked, and when signing in
 * or changing plan makes the refusal untrue — a reader who has just
 * upgraded must not still be told to upgrade.
 */
export function clearModelLockAlert() {
  commit(EMPTY);
}

/** Test seam. */
export const modelLockTestApi = {
  read: () => state.alert,
  reset: () => {
    state = EMPTY;
    for (const listener of listeners) listener();
  },
};
