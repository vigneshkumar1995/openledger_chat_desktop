/**
 * Does Enter send the message, or start a new line? (user, 2026-12-18)
 * ------------------------------------------------------------------
 * Desktop: Enter sends, Shift+Enter is a new line — unchanged.
 * Mobile: Enter is a new line, and the Send button sends. A phone
 * keyboard has no Shift+Enter, so without this a multi-line message
 * could not be typed at all.
 *
 * "Mobile" is a device whose PRIMARY input is touch with no hover —
 * phones and tablets. A touchscreen laptop still has a mouse or
 * trackpad as its primary pointer, so it stays a desktop.
 *
 * Used by every chat input that sends on Enter: Quick Chat
 * (components/chat/thread.jsx), Agentic Chat (components/agentic-v2/
 * composer.jsx, components/agentic-chat/agentic-chat-screen.jsx),
 * Compare (components/council/council-screen.jsx) and the edit-a-sent-
 * message boxes (components/chat/edit-request.jsx, thread.jsx).
 *
 * The server and the first (hydration) render answer "desktop", so
 * desktop markup never changes; a phone switches right after.
 */

"use client";

import { useSyncExternalStore } from "react";

export const MOBILE_INPUT_QUERY = "(hover: none) and (pointer: coarse)";

const query = () => (typeof window !== "undefined" && typeof window.matchMedia === "function" ? window.matchMedia(MOBILE_INPUT_QUERY) : null);

/** True on a touch-first device, where Enter should start a new line. Read at event time. */
export function enterInsertsNewline() {
  return Boolean(query()?.matches);
}

function subscribe(onChange) {
  const mq = query();
  if (!mq || typeof mq.addEventListener !== "function") return () => {};
  mq.addEventListener("change", onChange);
  return () => mq.removeEventListener("change", onChange);
}

/** The same answer as a hook, for render-time props (assistant-ui's submitMode). */
export function useEnterInsertsNewline() {
  return useSyncExternalStore(subscribe, enterInsertsNewline, () => false);
}
