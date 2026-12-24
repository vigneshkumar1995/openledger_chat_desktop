/**
 * Browser-side session and preference cookies.
 *
 * The session token is HttpOnly (lib/auth/session-cookie.js): no script
 * here can read it. startServerSession hands a fresh login's token to
 * POST /api/auth/session, which sets it; endServerSession clears it.
 * What the page reads instead is sessionMarker(), a non-secret hash of
 * the token: truthy while signed in, different for another account.
 *
 * Preference cookies (login method, wallet store) stay readable, scoped
 * to this host, SameSite=Lax, Secure when deployed. A copy left by the
 * old parent-domain scope is deleted whenever one is written or removed.
 */

import { setCookie, getCookie, deleteCookie } from "cookies-next";
import { LEGACY_SESSION_COOKIE, SIGNED_IN_COOKIE } from "./session-cookie";

export const SESSION_ROUTE = "/api/auth/session";
const PREFERENCE_COOKIE_DAYS = 365;

const DEPLOYED = process.env.NEXT_PUBLIC_ENVIRONMENT !== "local";
/** Where the cookies used to be scoped; only ever used to delete what was left there. */
const LEGACY_DOMAIN = DEPLOYED ? process.env.NEXT_PUBLIC_COOKIE_DOMAIN_NAME || "" : "";

export function cookieOptions(maxAgeDays, { deployed = DEPLOYED } = {}) {
  const maxAge = maxAgeDays * 24 * 60 * 60;
  return {
    path: "/",
    expires: new Date(Date.now() + maxAge * 1000),
    maxAge,
    secure: deployed,
    sameSite: "lax",
  };
}

function deleteLegacyCopy(name) {
  if (LEGACY_DOMAIN) deleteCookie(name, { path: "/", domain: LEGACY_DOMAIN });
}

function deleteEverywhere(name) {
  deleteCookie(name, { path: "/" });
  deleteLegacyCopy(name);
}

export class SessionStartError extends Error {
  constructor(status) {
    super(`session start failed (${status})`);
    this.name = "SessionStartError";
    this.status = status;
  }
}

/** A sign-out still on its way to the server; a sign-in waits for it, so it can't clear the new cookie. */
let pendingEnd = Promise.resolve();

/**
 * Delete any script-readable token cookie left from before the HttpOnly
 * move, once the HttpOnly session exists (the middleware moves the host
 * copy; a parent-domain copy is only reachable from here).
 */
export function purgeLegacySessionCookie() {
  if (getCookie(SIGNED_IN_COOKIE)) deleteEverywhere(LEGACY_SESSION_COOKIE);
}

/** The non-secret signed-in marker, or undefined when signed out. */
export function sessionMarker() {
  const value = getCookie(SIGNED_IN_COOKIE);
  return typeof value === "string" && value ? value : undefined;
}

/**
 * Give a login's token to the server, which keeps it HttpOnly.
 * @returns {Promise<string>} the session marker
 * @throws {SessionStartError} when the server refused or couldn't check it
 */
export async function startServerSession(token) {
  await pendingEnd;
  let res;
  try {
    res = await fetch(SESSION_ROUTE, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token }),
      credentials: "same-origin",
      cache: "no-store",
    });
  } catch {
    throw new SessionStartError(0);
  }
  if (!res.ok) throw new SessionStartError(res.status);
  deleteEverywhere(LEGACY_SESSION_COOKIE);
  const body = await res.json().catch(() => null);
  return typeof body?.marker === "string" && body.marker ? body.marker : sessionMarker();
}

/**
 * Sign this browser out: the marker goes now, so the page reads as signed
 * out at once, and the server clears the HttpOnly cookie and its caches.
 * Never rejects; await it before leaving the page.
 */
export function endServerSession() {
  deleteEverywhere(SIGNED_IN_COOKIE);
  deleteEverywhere(LEGACY_SESSION_COOKIE);
  if (typeof fetch !== "function") return Promise.resolve();
  pendingEnd = fetch(SESSION_ROUTE, { method: "DELETE", credentials: "same-origin", keepalive: true, cache: "no-store" }).then(
    () => undefined,
    () => undefined,
  );
  return pendingEnd;
}

/** The signed-in account's email or short address, for a confirmation screen; null when unknown. */
export async function sessionLabel() {
  if (!sessionMarker()) return null;
  try {
    const res = await fetch(SESSION_ROUTE, { credentials: "same-origin", cache: "no-store" });
    const body = res.ok ? await res.json() : null;
    return typeof body?.label === "string" && body.label ? body.label : null;
  } catch {
    return null;
  }
}

export function setCookiesByName(name, value) {
  deleteLegacyCopy(name);
  setCookie(name, value, cookieOptions(PREFERENCE_COOKIE_DAYS));
}

export function getCookiesByName(name) {
  return getCookie(name);
}

export function removeCookiesByName(name) {
  deleteEverywhere(name);
}
