/**
 * Where a social sign-in that does NOT finish should land: the page the
 * reader started it on.
 * ------------------------------------------------------------------
 * Pressing Cancel on a provider's consent screen (X, Google, Apple,
 * Discord) sends `error=access_denied` back through Clerk to
 * /sso-callback. Clerk's <AuthenticateWithRedirectCallback> finds no
 * identity there and falls through to `signInUrl` / `signUpUrl`; unset,
 * that is Clerk's hosted accounts.dev sign-in page — a page from a
 * service the reader never chose. The waitlist had the same hole and the
 * same fix (/waitlist-callback); this is the app's login modal.
 *
 * The success path is untouched: it still force-redirects to
 * CLERK_AFTER_SIGN_IN.
 *
 * ⚠️ ONLY A SAME-SITE PATH IS EVER RETURNED. `from` arrives in the URL,
 * so anything that is not a plain "/path" (a scheme, "//host", a
 * backslash trick, the callback itself) becomes "/".
 */

import { CLERK_SSO_CALLBACK } from "./clerk";

const MAX_LEN = 2048;

/** A safe in-app path from `raw`, else "/". */
export function safeReturnPath(raw) {
  if (typeof raw !== "string") return "/";
  const path = raw.trim();
  if (!path || path.length > MAX_LEN) return "/";
  if (!path.startsWith("/") || path.startsWith("//") || path.startsWith("/\\")) return "/";
  if (/[\u0000-\u001f\\]/.test(path)) return "/";
  if (path === CLERK_SSO_CALLBACK || path.startsWith(`${CLERK_SSO_CALLBACK}?`) || path.startsWith(`${CLERK_SSO_CALLBACK}/`)) return "/";
  return path;
}

/** Query flag: a finished sign-in goes back to `from` too (lib/auth/return-here.js). */
export const BACK_PARAM = "back";

/**
 * The callback URL handed to the provider, carrying where we started.
 * `back: true` asks /sso-callback to finish there as well, not at
 * CLERK_AFTER_SIGN_IN.
 */
export function ssoCallbackUrl(from, { back = false } = {}) {
  const path = safeReturnPath(from);
  const base = path === "/" ? `${CLERK_SSO_CALLBACK}?from=%2F` : `${CLERK_SSO_CALLBACK}?from=${encodeURIComponent(path)}`;
  return back ? `${base}&${BACK_PARAM}=1` : base;
}

/** True when a /sso-callback query string asks to finish back at `from`. */
export function returnsBack(search) {
  try {
    return new URLSearchParams(search || "").get(BACK_PARAM) === "1";
  } catch {
    return false;
  }
}

/** The current page as a path (no origin, no hash), for ssoCallbackUrl(). */
export function currentPath() {
  if (typeof window === "undefined") return "/";
  return `${window.location.pathname}${window.location.search}`;
}

/** The `from` of a /sso-callback URL's query string, made safe. */
export function returnPathFrom(search) {
  try {
    return safeReturnPath(new URLSearchParams(search || "").get("from"));
  } catch {
    return "/";
  }
}

/**
 * "Came back from the provider WITHOUT a session" — the flag Clerk's
 * fall-through carries back to the page the sign-in started on.
 * ------------------------------------------------------------------
 * ⚠️ WITHOUT IT A CANCEL HUNG THE APP ON "Signing you in…". The click
 * sets the auth-pending marker, /sso-callback sets it again, and Clerk
 * then moves to `signInUrl` CLIENT-SIDE — the same document, so the
 * marker counts as set by this page, and the bridge only ever clears an
 * INHERITED one (lib/auth/auth-pending.js). Nothing else fired: Clerk was
 * never signed in, so it had no change to report. Measured for Google,
 * Apple, Discord and X, Cancel and provider error alike (2026-12-12).
 *
 * The flag is what tells components/auth/sso-return-handler.jsx to end
 * the wait, refuse any exchange, and reopen the login popup with a
 * sentence. Its VALUE is only which door Clerk used; what actually
 * happened is read from Clerk's own sign-in state (./sso-outcome.js).
 */
export const SIGNIN_PARAM = "signin";
/** Clerk's signInUrl / signUpUrl fall-through: no identity came back. */
export const SIGNIN_RETURNED = "returned";
/** Clerk's continueSignUpUrl: an identity came back, the account could not be made. */
export const SIGNIN_INCOMPLETE = "incomplete";

/** `path` (made safe) with `?signin=<value>` added, other params kept. */
export function withSigninFlag(path, value) {
  const safe = safeReturnPath(path);
  const url = new URL(safe, "http://local.invalid");
  url.searchParams.set(SIGNIN_PARAM, value === SIGNIN_INCOMPLETE ? SIGNIN_INCOMPLETE : SIGNIN_RETURNED);
  return `${url.pathname}${url.search}`;
}

/** The flag in a query string, or null. An allowlist: nothing we did not write counts. */
export function readSigninFlag(search) {
  try {
    const value = new URLSearchParams(search || "").get(SIGNIN_PARAM);
    return value === SIGNIN_RETURNED || value === SIGNIN_INCOMPLETE ? value : null;
  } catch {
    return null;
  }
}

/** Is this page load a return from the provider without a session? */
export function hasSigninFlag() {
  return typeof window !== "undefined" && readSigninFlag(window.location.search) != null;
}

/** `href` (a path or full URL) without the flag; other params kept. */
function withoutFlag(href) {
  const url = new URL(href, "http://local.invalid");
  url.searchParams.delete(SIGNIN_PARAM);
  return `${url.pathname}${url.search}${url.hash}`;
}

/**
 * Take the flag out of the address bar, so a reload or a shared link
 * does not replay the notice.
 *
 * ⚠️ NOT `history.state` UNDER THE APP ROUTER — `null`. Next patches
 * replaceState and only syncs its router (useSearchParams, its own idea
 * of the URL) when the state is NOT already its own (`__NA`); it copies
 * its internal state over by itself. Passing history.state through
 * changed the address bar for a moment, then Next wrote the old URL back
 * (measured on the harness, 2026-12-12).
 *
 * ⚠️ THE PAGES ROUTER'S STATE IS KEPT (`__N`), flag removed from its own
 * copies of the URL: its Back handling reads `url` / `as` from it.
 */
export function stripSigninFlag() {
  if (typeof window === "undefined") return;
  try {
    const url = new URL(window.location.href);
    if (!url.searchParams.has(SIGNIN_PARAM)) return;
    const next = withoutFlag(window.location.href);
    const cur = window.history.state;
    const state =
      cur && cur.__N
        ? { ...cur, url: typeof cur.url === "string" ? withoutFlag(cur.url) : cur.url, as: typeof cur.as === "string" ? withoutFlag(cur.as) : cur.as }
        : null;
    window.history.replaceState(state, "", next);
  } catch {
    /* A URL we cannot rewrite still works; the notice was shown. */
  }
}
