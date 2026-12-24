/**
 * Ending the session in THIS browser — everything that does not need a
 * React hook.
 * ------------------------------------------------------------------
 * ⚠️ ONE LIST, TWO CALLERS. WalletSessionProvider's performLogout and
 * base-axios's 423 ("account locked") handler both end a session. The
 * 423 path used to clear only the token cookie, so the login-method
 * cookie, the cached profile, the persisted wallet connection and Clerk's
 * own session survived — and ClerkSessionBridge, seeing "Clerk signed in,
 * no token", exchanged straight back in to the locked account. Keeping
 * the list here means a new piece of session state is cleared by both.
 *
 * ⚠️ NO IMPORT OF base-axios (or anything that imports it): base-axios
 * imports this file, and a cycle there leaves one side undefined at load.
 */

"use client";

import { endServerSession, removeCookiesByName } from "./cookies";
import { clearLoginMethod, forgetIssuedToken, loginMethod, LOGIN_CLERK } from "./session";
import { clearCachedUser } from "./user-cache";
import { clearHandoffSession } from "./session-handoff";
import { announceAuth, releaseSiweLock } from "./auth-sync";
import { beginLogout, clerkSignOutIfAny, endLogout } from "./clerk-signout";

/**
 * Clear the cookies and caches that make up a session. Everything local
 * is gone when this returns; the promise settles once the server has
 * cleared the HttpOnly cookie, so await it before leaving the page. The
 * caller still owns Redux (`userLogout`) and the wallet `disconnect()`.
 *
 * @param {{ announce?: boolean }} [opts] announce=false when reacting to
 *   another tab's logout, so the same message is not bounced back.
 * @returns {Promise<void>} never rejects
 */
export function clearLocalSession(opts) {
  clearHandoffSession();
  const serverCleared = endServerSession();
  forgetIssuedToken();
  clearLoginMethod();
  // Persisted wagmi connection: without this the wallet reconnects on the
  // next page and auto sign-in asks to sign straight back in.
  removeCookiesByName("wagmi.store");
  // No cached name may outlive the session it belonged to.
  clearCachedUser();
  releaseSiweLock();
  if (opts?.announce !== false) announceAuth("logout");
  return serverCleared;
}

/**
 * End the session from outside React (the 423 handler): Clerk first, as
 * performLogout does, then the local state, then leave for `target`.
 * Returns false if a logout was already under way in this tab.
 *
 * @param {string} [target="/chat"]
 */
export async function forceLogout(target = "/chat") {
  if (!beginLogout()) return false;
  try {
    // Never throws, and bounded — see clerkSignOutIfAny.
    await clerkSignOutIfAny({ waitForClerk: loginMethod() === LOGIN_CLERK });
    // Before the cached user is cleared: it reads whose pending videos to drop.
    // Loaded on demand — its store import must not join base-axios's import graph.
    await import("@/lib/chat/pending-videos").then((m) => m.clearPendingVideosOnSignOut()).catch(() => {});
    await clearLocalSession();
  } catch {
    // Something unexpected: still clear what we can.
    try {
      await clearLocalSession();
    } catch {
      /* nothing sensible left */
    }
  }
  if (typeof window !== "undefined") {
    window.location.href = target;
  } else {
    endLogout();
  }
  return true;
}
