/**
 * Storage notices — surfaces on-device history problems to the UI.
 * ------------------------------------------------------------------
 * Local persistence is best-effort: the store wraps writes in a
 * try/catch, so a browser refusing them (quota, private mode) would
 * otherwise fail silently and history would just stop saving.
 *
 * The store records what happened; the sidebar renders it. Same
 * external-store pattern as lib/chat/favourites-store.js.
 */

"use client";

import { useSyncExternalStore } from "react";

/**
 * `not-saved` is Tools': one result the store refused, for a reason the
 * other three kinds do not name — most often that no scope could be
 * resolved because /users/me never produced a user id. Before it
 * existed that case was entirely silent, and the reader learned about
 * it by refreshing and finding their history gone.
 *
 * @typedef {{ kind: "evicted" | "full" | "unavailable" | "not-saved", count?: number }} StorageNotice
 */

let notice = null;
const listeners = new Set();
const emit = () => listeners.forEach((l) => l());

export const storageNotice = {
  get: () => notice,
  /** @param {StorageNotice | null} next */
  set: (next) => {
    // Same notice twice running shouldn't re-render the tree.
    if (notice?.kind === next?.kind && notice?.count === next?.count) return;
    notice = next;
    emit();
  },
  clear: () => {
    if (notice === null) return;
    notice = null;
    emit();
  },
  subscribe: (listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};

/** React hook: the current storage notice, or null. */
export function useStorageNotice() {
  return useSyncExternalStore(
    storageNotice.subscribe,
    storageNotice.get,
    () => null, // server snapshot (stable)
  );
}
