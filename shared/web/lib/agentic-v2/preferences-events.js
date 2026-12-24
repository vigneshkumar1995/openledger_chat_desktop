"use client";

/**
 * Agentic preferences changed outside the chat screen (Settings): the
 * screen applies the patch so Mature content and the approval limit take
 * effect without a reload.
 */

export const AGENTIC_PREFS_EVENT = "agentic-v2:preferences";

export function announcePreferences(patch) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(AGENTIC_PREFS_EVENT, { detail: patch }));
}
