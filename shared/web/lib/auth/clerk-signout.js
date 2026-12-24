/**
 * Ending Clerk's session, from code that cannot use Clerk's hooks.
 * ------------------------------------------------------------------
 * ⚠️ SIGNING OUT OF THIS APP MUST SIGN OUT OF CLERK. Clearing our cookie
 * alone leaves Clerk's own session up, and ClerkSessionBridge would see
 * "Clerk signed in, no app token" on the very next render and sign the
 * reader straight back in. A logout that undoes itself is worse than no
 * logout button at all.
 *
 * ⚠️ A REGISTERED FUNCTION RATHER THAN AN IMPORT, BECAUSE THE CALLER
 * CANNOT HOLD A HOOK. `performLogout` lives in WalletSessionProvider,
 * which mounts whether or not Clerk is configured; `useAuth()` throws
 * outside <ClerkProvider>, so importing it there would crash every
 * build without a Clerk key. The bridge — which is inside the provider
 * — hands its signOut in here, and the wallet provider just calls
 * whatever is registered.
 *
 * ⚠️ A NO-OP IS THE CORRECT DEFAULT. No Clerk, nothing registered,
 * nothing to end: logout behaves exactly as it did before Clerk
 * existed.
 */

"use client";

/** @type {null | ((opts?: { waitMs?: number }) => Promise<void>)} */
let signOutFn = null;

/** Called by ClerkSessionBridge once Clerk has loaded. */
export function registerClerkSignOut(fn) {
  signOutFn = typeof fn === "function" ? fn : null;
}

/* ------------------------------------------------------------------ *
 * A logout in progress
 * ------------------------------------------------------------------ */

let loggingOut = false;
const logoutListeners = new Set();

function notifyLogout() {
  for (const fn of logoutListeners) fn();
}

/**
 * Be told when a logout starts or is abandoned in this tab — AuthGate
 * (components/auth/auth-gate.jsx) swaps the page for the "Signing you
 * out…" screen from the press to the next page, so the page being left
 * is never re-rendered signed out on the way.
 */
export function subscribeLogout(fn) {
  logoutListeners.add(fn);
  return () => logoutListeners.delete(fn);
}

/**
 * Mark this tab as logging out. Returns false if it already is.
 *
 * ⚠️ TWO JOBS. (1) A second press of Log Out while the first is still
 * working must not start a second teardown: two copies of it
 * interleave, and the first one to reach the redirect abandons the
 * other halfway. (2) While this is set, ClerkSessionBridge will not
 * exchange — see isLoggingOut().
 */
export function beginLogout() {
  if (loggingOut) return false;
  loggingOut = true;
  notifyLogout();
  return true;
}

/** Only for a logout that failed before it could leave the page. */
export function endLogout() {
  if (!loggingOut) return;
  loggingOut = false;
  notifyLogout();
}

/**
 * Is THIS TAB deliberately ending the session?
 *
 * ⚠️ THE BRIDGE ASKS BEFORE IT EXCHANGES. Its rule — "Clerk is signed in
 * and we have no token, so sign them in" — is exactly the state a logout
 * passes through on its way out: our cookie is cleared first and Clerk's
 * session may still be up for a moment. Left alone, the bridge re-minted
 * the token in the gap before the browser reached the next page, and the
 * reader was logged straight back in. That is not an accident to be
 * tolerated; it is the bridge undoing what the reader asked for.
 *
 * It is a flag on the PAGE and not on the session, deliberately: the
 * redirect that ends a logout resets it, so a Clerk session that could
 * not be ended is still picked up by the next page rather than being
 * hidden by a flag that outlives the tab.
 */
export function isLoggingOut() {
  return loggingOut;
}

/**
 * How long to wait for clerk-js itself to load, when we KNOW there is a
 * Clerk session to end. Long enough for a slow CDN, short enough that a
 * blocked script does not hold a reader on the page.
 */
const CLERK_LOAD_WAIT_MS = 8000;
/** The most a whole sign-out may take before the logout carries on. */
const SIGN_OUT_BOUND_MS = 15000;

/**
 * End Clerk's session if there is one.
 *
 * ⚠️ IT NEVER THROWS. A logout must complete even when the identity
 * provider is unreachable — our own cookie is what actually signs the
 * reader out, and failing here would leave them signed in to the app
 * because a third party was down.
 *
 * ⚠️ IT IS BOUNDED FOR THE SAME REASON. An unbounded await here is a Log
 * Out button that does nothing, and the reader presses it again.
 *
 * @param {{ waitForClerk?: boolean }} [opts] pass true when the session
 *   is known to have come from Clerk, so a Clerk that is still loading
 *   is waited for rather than skipped. See clerkSignOut.
 */
export async function clerkSignOutIfAny({ waitForClerk = false } = {}) {
  if (!signOutFn) return;
  let timer;
  const bound = new Promise((resolve) => {
    timer = setTimeout(() => {
      console.error("[auth] clerk sign-out did not finish in time; carrying on");
      resolve();
    }, SIGN_OUT_BOUND_MS);
  });
  try {
    await Promise.race([
      signOutFn(waitForClerk ? { waitMs: CLERK_LOAD_WAIT_MS } : undefined),
      bound,
    ]);
  } catch (err) {
    console.error("[auth] clerk sign-out failed:", err?.message || err);
  } finally {
    clearTimeout(timer);
  }
}
