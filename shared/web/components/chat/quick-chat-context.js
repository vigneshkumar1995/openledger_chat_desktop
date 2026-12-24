"use client";

/**
 * True only inside Quick Chat (/chat).
 * ------------------------------------------------------------------
 * ChatScreen also serves /agents/chat, and Thread takes no props, so
 * anything in the thread that is Quick-Chat-only reads this. The default
 * is false: a Thread rendered anywhere else (another surface, a test)
 * behaves exactly as it did before.
 *
 * First user: the "couldn't answer this" card for a content-blocked TEXT
 * answer (user, 2026-12-16) — see TextBlockedCard in thread.jsx.
 */
import { createContext, useContext } from "react";

export const QuickChatContext = createContext(false);

export function useIsQuickChat() {
  return useContext(QuickChatContext);
}
