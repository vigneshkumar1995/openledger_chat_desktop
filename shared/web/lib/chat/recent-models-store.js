/**
 * Recently-used models store (client only)
 * ------------------------------------------------------------------
 * Per-user list of model ids, most recent first, persisted to
 * localStorage. Mirrors lib/chat/favourites-store.js — same namespace
 * idea, same external-store shape so the picker re-renders on change.
 *
 * ⚠️ "USED" MEANS A REQUEST WAS SENT WITH IT, not that it was selected.
 * Recording on selection would fill this list by browsing the picker,
 * which is the opposite of what it is for. The two call sites are the
 * chat send path and Consensus's runMember/runJudge.
 *
 * ⚠️ THE NAMESPACE IS SET APP-WIDE, NOT BY THE PICKER. Favourites can
 * only change FROM the picker, so that component can safely own their
 * namespace. A model is used from the SEND path, which happens whether
 * or not the picker has ever been opened — so setting it there would
 * write a signed-in user's history into the "guest" bucket until they
 * first opened the menu. UserInfoFetcher sets it instead.
 */

"use client";

import { useSyncExternalStore } from "react";

const isBrowser = () => typeof window !== "undefined";
const keyFor = (ns) => `ethos:recentmodels:${ns}`;
const EMPTY = [];

/**
 * How many to remember.
 *
 * Five is enough to cover a session's worth of switching without the
 * section competing with the list it sits above.
 */
export const MAX_RECENT = 5;

let namespace = "guest";
let recents = EMPTY;

const listeners = new Set();
const emit = () => listeners.forEach((l) => l());

function load(ns) {
  if (!isBrowser()) return EMPTY;
  try {
    const parsed = JSON.parse(localStorage.getItem(keyFor(ns)) || "[]");
    return Array.isArray(parsed) ? parsed.filter((id) => typeof id === "string").slice(0, MAX_RECENT) : EMPTY;
  } catch {
    return EMPTY;
  }
}

function persist() {
  if (!isBrowser()) return;
  try {
    localStorage.setItem(keyFor(namespace), JSON.stringify(recents));
  } catch {
    /* storage may be unavailable / full — non-fatal */
  }
}

export const recentModelsStore = {
  /** Point the store at a user's history (loads their localStorage list). */
  setUser: (userKey) => {
    const ns = userKey || "guest";
    if (ns === namespace) return;
    namespace = ns;
    recents = load(ns);
    emit();
  },

  /**
   * Note that a request was sent with this model.
   *
   * Moves an id already present to the front rather than adding a second
   * copy, so the list is de-duplicated by construction.
   */
  record: (id) => {
    if (typeof id !== "string" || !id) return;
    if (recents[0] === id) return; // already the most recent — nothing moves
    recents = [id, ...recents.filter((x) => x !== id)].slice(0, MAX_RECENT);
    persist();
    emit();
  },

  clear: () => {
    recents = EMPTY;
    persist();
    emit();
  },

  get: () => recents,
  subscribe: (listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};

/** React hook: model ids, most recently used first. */
export function useRecentModels() {
  return useSyncExternalStore(
    recentModelsStore.subscribe,
    recentModelsStore.get,
    () => EMPTY, // server snapshot
  );
}
