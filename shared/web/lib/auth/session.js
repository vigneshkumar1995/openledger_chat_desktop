/**
 * What "signed in" means — in one place.
 * ------------------------------------------------------------------
 * Both login paths end here: SIWE (wallet-session-provider.jsx) and
 * username + password (components/auth/login-modal.jsx). Keeping it in
 * one function is the point — the cookie and the Redux marker must never
 * be set by one path and forgotten by the other, since the cookie is
 * what survives a reload and Redux is what the UI renders from.
 *
 * Nothing in the token step is wallet-specific, and nothing else is
 * needed: every step downstream keys off the token alone. UserInfoFetcher
 * reacts to it by resolving /users/me, adopting the guest's conversations
 * into the account scope, and loading the plan, usage and catalogue.
 *
 * WHY THE METHOD IS RECORDED TOO: WalletSessionProvider tears down any
 * session whose wallet has been disconnected for 2s. A credential
 * session has no wallet, so AppKit reports it as `disconnected` from the
 * first render and that teardown would delete the cookie and bounce the
 * user to "/" two seconds after signing in. The method has to survive a
 * reload and a new tab, so it is a cookie rather than Redux (empty on
 * reload) or sessionStorage (empty in a new tab). An ABSENT value keeps
 * today's behaviour, so sessions created before this existed, and any
 * future path that forgets to pass one, are still torn down as before.
 */

import { startServerSession, setCookiesByName, getCookiesByName, removeCookiesByName } from "./cookies";
import { setUserDetails } from "@/lib/redux/auth-slice";
import { announceAuth } from "./auth-sync";
import { tx } from "@/lib/i18n/translate";

/* Exported for the handoff boot script, which must write the same
   cookie this module reads back. */
export const LOGIN_METHOD_COOKIE = "ethos_login_method";

export const LOGIN_WALLET = "wallet";
export const LOGIN_CREDENTIALS = "credentials";
/**
 * Signed in through Clerk (Google, Apple, Discord, email OTP).
 *
 * ⚠️ A THIRD VALUE RATHER THAN REUSING "credentials", because the two
 * are undone differently: a credential session needs only our cookie
 * cleared, a Clerk one must also end Clerk's own session or the next
 * visit silently signs itself back in.
 */
export const LOGIN_CLERK = "clerk";

/**
 * Is this session one that has NO WALLET behind it?
 *
 * ⚠️ ONE FUNCTION BECAUSE THE RULE WAS WRITTEN TWICE AND IS ABOUT TO BE
 * WRITTEN A THIRD TIME. WalletSessionProvider tears down any session
 * whose wallet has been disconnected for 2s; two separate lines there
 * exempted `credentials` from it, and a Clerk session that missed
 * either one would be deleted two seconds after the reader signed in —
 * a failure that looks like the backend rejecting them.
 *
 * @param {string|null} method  what loginMethod() returned
 */
export function isNonWalletSession(method) {
  return method === LOGIN_CREDENTIALS || method === LOGIN_CLERK;
}

/**
 * The token handed to completeLogin in this page, for the one flow that
 * must pass it on (the mobile app's email sign-in returns it to the app).
 * Memory only, never persisted; the cookie that keeps the session is HttpOnly.
 */
let issued = null;

/** @returns {string|null} */
export function issuedToken() {
  return issued;
}

export function forgetIssuedToken() {
  issued = null;
}

/**
 * The session's HttpOnly cookie is set by the server (POST /api/auth/session)
 * before anything else happens; Redux keeps the non-secret marker it
 * returns, under the historical name `authToken`.
 *
 * @param {string} token the token FROM THE API RESPONSE — never a literal
 * @param {Function} dispatch Redux dispatch
 * @param {"wallet"|"credentials"|"clerk"} method how the user signed in
 * @returns {Promise<string>} the session marker
 * @throws {Error} when the response carried no token, or the server refused it
 */
export async function completeLogin(token, dispatch, method) {
  if (!token) throw new Error(tx("auth:loginFailed", "Login failed"));
  let marker;
  try {
    marker = await startServerSession(token);
  } catch {
    throw new Error(tx("auth:loginFailed", "Login failed"));
  }
  issued = token;
  adoptSession(marker, dispatch, method);
  return marker;
}

/**
 * Put an already-set session (its marker) into this page's state, the way
 * completeLogin does once the cookie exists.
 */
export function adoptSession(marker, dispatch, method) {
  // Before the dispatch: the marker landing in Redux is what re-runs the
  // teardown effect, which reads this.
  setCookiesByName(LOGIN_METHOD_COOKIE, method);
  dispatch(setUserDetails({ authToken: marker }));
  // Last, so the cookies a listening tab re-reads are already written.
  announceAuth("login");
}

/** @returns {string|null} "wallet", "credentials", or null if unknown. */
export function loginMethod() {
  return getCookiesByName(LOGIN_METHOD_COOKIE) ?? null;
}

export function clearLoginMethod() {
  removeCookiesByName(LOGIN_METHOD_COOKIE);
}
