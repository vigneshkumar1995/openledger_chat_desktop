/**
 * Favourite-models store (client only)
 * ------------------------------------------------------------------
 * Per-user set of favourited model ids, persisted to localStorage.
 * The namespace (user id / wallet / guest) is set by the component that
 * has Redux access, via `setUser`. Mirrors the external-store pattern in
 * lib/chat/model-store.js so the picker re-renders on change.
 */

"use client";

import { useSyncExternalStore } from "react";

const isBrowser = () => typeof window !== "undefined";
const keyFor = (ns) => `ethos:favmodels:${ns}`;
const EMPTY = new Set();

let namespace = "guest";
let favs = EMPTY;

const listeners = new Set();
const emit = () => listeners.forEach((l) => l());

function load(ns) {
  if (!isBrowser()) return EMPTY;
  try {
    return new Set(JSON.parse(localStorage.getItem(keyFor(ns)) || "[]"));
  } catch {
    return new Set();
  }
}

function persist() {
  if (!isBrowser()) return;
  try {
    localStorage.setItem(keyFor(namespace), JSON.stringify([...favs]));
  } catch {
    /* storage may be unavailable / full — non-fatal */
  }
}

export const favouritesStore = {
  /** Point the store at a user's favourites (loads their localStorage set). */
  setUser: (userKey) => {
    const ns = userKey || "guest";
    if (ns === namespace) return;
    namespace = ns;
    favs = load(ns);
    emit();
  },
  toggle: (id) => {
    const next = new Set(favs);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    favs = next; // new ref so useSyncExternalStore sees the change
    persist();
    emit();
  },
  has: (id) => favs.has(id),
  get: () => favs,
  subscribe: (listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};

/** React hook: the current Set of favourited model ids. */
export function useFavourites() {
  return useSyncExternalStore(
    favouritesStore.subscribe,
    favouritesStore.get,
    () => EMPTY, // server snapshot
  );
}
