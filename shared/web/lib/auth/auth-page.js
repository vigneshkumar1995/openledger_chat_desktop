/**
 * The sign-in pages: /login (app/login) and /signup (app/signup).
 * ------------------------------------------------------------------
 * /signup is the SAME page in sign-up wording (team request, 2026-12-21):
 * the same options, because every one of them signs in OR creates the
 * account in one step. Every "Log in" / "Sign in" control leads to
 * /login and every "Sign up" control to /signup (openLoginModal() in
 * ./login-modal.js navigates; `{ mode: "signup" }` picks /signup),
 * carrying where the reader was in `?from=`, so a finished sign-in can
 * take them back there.
 *
 * IMPORT-FREE apart from ./sso-return's path check, so tests, the
 * lockdown allowlist and components can all read the same constants.
 */
import { SIGNIN_PARAM, safeReturnPath } from "./sso-return";

export const LOGIN_PATH = "/login";
/* The sign-up wording of the same page; never a return target either. */
export const SIGNUP_PATH = "/signup";
export const AUTH_PATHS = Object.freeze([LOGIN_PATH, SIGNUP_PATH]);

/** The query parameter that carries the page to return to. */
export const FROM_PARAM = "from";

/** True for /login and /signup (with or without a trailing slash). */
export function isAuthPath(pathname) {
  if (typeof pathname !== "string") return false;
  const path = pathname.replace(/\/+$/, "") || "/";
  return AUTH_PATHS.includes(path);
}

/**
 * Where to go back to: a safe in-app path, never the sign-in pages
 * themselves (that would loop), else null.
 */
export function returnTarget(raw) {
  if (typeof raw !== "string" || !raw) return null;
  const path = safeReturnPath(raw);
  if (path === "/" && raw.trim() !== "/") return null; // rejected, not "home"
  const url = new URL(path, "http://local.invalid");
  if (isAuthPath(url.pathname)) return null;
  /* ⚠️ NEVER CARRY THE CANCEL FLAG. sso-return-handler.jsx sends the reader
     here from `page?signin=returned` before it strips the flag; kept in
     `from`, the finished sign-in would land on the flag and reopen this
     page. */
  url.searchParams.delete(SIGNIN_PARAM);
  return `${url.pathname}${url.search}${url.hash}`;
}

/**
 * /login (or /signup), with `from` when there is somewhere to come back to.
 * @param {string | null} [from]
 * @param {{ signup?: boolean }} [opts]  signup: the sign-up page instead
 */
export function authHref(from = null, { signup = false } = {}) {
  const path = signup ? SIGNUP_PATH : LOGIN_PATH;
  const target = returnTarget(from);
  return target ? `${path}?${FROM_PARAM}=${encodeURIComponent(target)}` : path;
}
