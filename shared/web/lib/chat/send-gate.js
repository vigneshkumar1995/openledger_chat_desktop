/**
 * Sign-in gate for sending a message.
 * ------------------------------------------------------------------
 * Guests may send within their daily quota and model allowlist.
 * Signing in is only forced when the caller opts in (upgrade prompts),
 * or when a pending message was saved from an earlier blocked send.
 *
 * WHY THE MESSAGE IS PERSISTED rather than simply left in the input:
 * signing in changes the conversation backend, and `repo` is a dependency
 * of ChatScreen's initial-load effect. That effect re-runs, calls
 * startDraft(), changes `mountKey` and REMOUNTS the runtime — which wipes
 * the composer. A wallet flow that reloads the page (mobile deep links)
 * destroys it too. sessionStorage survives both and dies with the tab, so
 * a pending message can never resurface in a later session.
 */

"use client";

import { useCallback } from "react";
import { useSelector } from "react-redux";
import { useIsClient } from "@/lib/use-is-client";
import { openLoginModal } from "@/lib/auth/login-modal";

const PENDING_KEY = "openchat:pending_send";
/** Older than this and the user has moved on; do not surprise them. */
const PENDING_TTL_MS = 10 * 60_000;

/** Guards against two composer instances resuming the same message. */
let resuming = false;

/** Remember what to send once the user is signed in. */
export function setPendingSend(text) {
  const value = typeof text === "string" ? text.trim() : "";
  if (!value || typeof window === "undefined") return;
  try {
    sessionStorage.setItem(PENDING_KEY, JSON.stringify({ text: value, ts: Date.now() }));
  } catch {
    /* storage unavailable — the text is still in the input */
  }
}

/** The pending message, or null when there is none or it has gone stale. */
export function readPendingSend() {
  if (typeof window === "undefined") return null;
  try {
    const raw = sessionStorage.getItem(PENDING_KEY);
    if (!raw) return null;
    const { text, ts } = JSON.parse(raw);
    if (!text || Date.now() - ts > PENDING_TTL_MS) {
      clearPendingSend();
      return null;
    }
    return text;
  } catch {
    return null;
  }
}

/** Only ever called once the message has actually been sent. */
export function clearPendingSend() {
  if (typeof window === "undefined") return;
  try {
    sessionStorage.removeItem(PENDING_KEY);
  } catch {
    /* nothing to do */
  }
}

export const pendingSendLock = {
  take: () => {
    if (resuming) return false;
    resuming = true;
    return true;
  },
  release: () => {
    resuming = false;
  },
};

/**
 * @returns {{signedIn: boolean, blockIfSignedOut: (text?: string) => boolean}}
 *   `blockIfSignedOut()` returns true when it blocked the send — callers
 *   must stop what they were doing. Pass the message so it can be resumed
 *   after login.
 *
 * Guests are allowed to send (studio enforces quota + models). Callers
 * that still want a hard login wall can check `signedIn` themselves.
 */
export function useSendGate() {
  const isClient = useIsClient();
  // `&& isClient`: authToken is read from a cookie in the browser, so the
  // server always renders "signed out"; letting the first client render
  // disagree makes React keep the server markup.
  const signedIn = Boolean(useSelector((s) => s.auth.authToken)) && isClient;

  const blockIfSignedOut = useCallback(
    (text) => {
      // Guest chat is enabled — do not open the sign-in modal on send.
      if (signedIn) return false;
      void text;
      return false;
    },
    [signedIn],
  );

  /** Force the sign-in modal (upgrade / feature prompts). */
  const requireSignIn = useCallback((text) => {
    setPendingSend(text);
    openLoginModal();
    return true;
  }, []);

  return { signedIn, blockIfSignedOut, requireSignIn };
}
