/**
 * Guest identity.
 * ------------------------------------------------------------------
 * Conversation history moved to IndexedDB (lib/chat/conversation-store-idb.js)
 * for everyone. All that's left here is the stable per-browser guest id,
 * still used to scope a guest's on-device data (history, agent map,
 * favourites) before they sign in.
 */

"use client";

const GUEST_KEY = "ethos:guestId";

const isBrowser = () => typeof window !== "undefined";

/** Stable per-browser guest identity. Never rotated — a guest who signs
 *  in keeps it, and their conversations are re-keyed to their account
 *  (see conversation-store-idb rekeyScope). */
export function getGuestId() {
  if (!isBrowser()) return "server";
  let id = localStorage.getItem(GUEST_KEY);
  if (!id) {
    id = "guest_" + Math.random().toString(36).slice(2, 10);
    localStorage.setItem(GUEST_KEY, id);
  }
  return id;
}
