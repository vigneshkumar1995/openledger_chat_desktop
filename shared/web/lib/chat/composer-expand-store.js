/**
 * Is the composer expanded into its full-screen popup?
 * ------------------------------------------------------------------
 * The composer lives deep inside Thread; the sidebar is owned by
 * AppShell, in a different branch of the tree. This is the seam between
 * them — the same useSyncExternalStore pattern as model-store and
 * plan-store, rather than threading a prop through everything in
 * between.
 *
 * ⚠️ IT PUBLISHES A FACT, IT DOES NOT COMMAND THE SIDEBAR. AppShell
 * DERIVES the rail's width from this and never writes its own state or
 * the saved `ethos:sidebar` preference. That is what makes "restore the
 * previous state" true by construction: nothing was changed to restore.
 */

"use client";

import { useSyncExternalStore } from "react";

let expanded = false;
const listeners = new Set();

const subscribe = (listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** @param {boolean} next */
export function setComposerExpanded(next) {
  const value = Boolean(next);
  if (expanded === value) return;
  expanded = value;
  listeners.forEach((l) => l());
}

export function useComposerExpanded() {
  // Server renders as "not expanded" — the popup is client-only anyway,
  // and claiming otherwise would mismatch hydration.
  return useSyncExternalStore(subscribe, () => expanded, () => false);
}
