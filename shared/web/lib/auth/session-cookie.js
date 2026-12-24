/**
 * The session cookies, by name and attributes — import-free, so the
 * middleware, the route handlers and the browser all agree on them.
 * ------------------------------------------------------------------
 * SESSION_COOKIE holds the JWT. It is HttpOnly, so no page script can
 * read it: only POST /api/auth/session writes it, after the issuing API
 * confirms the token, and DELETE clears it. Deployed it is
 * `__Host-ethos_session` (Secure, Path=/, no Domain, which the prefix
 * enforces); plain-http local dev cannot hold a Secure cookie, so there
 * it is `ethos_session` without the prefix.
 *
 * SIGNED_IN_COOKIE is what the browser reads instead: a hash of the
 * token, readable by script and useless as a credential. It answers
 * "is anyone signed in" and changes when the account does.
 *
 * LEGACY_SESSION_COOKIE is the old script-readable token cookie. Readers
 * still accept it during the rollout; the middleware moves it into the
 * HttpOnly cookie on the first request that carries it
 * (legacySessionMigration).
 */

export const LEGACY_SESSION_COOKIE = "ethos_user_token";
export const SIGNED_IN_COOKIE = "ethos_signed_in";
export const SESSION_MAX_AGE_SECONDS = 2 * 24 * 60 * 60;

export const SECURE_COOKIES = process.env.NEXT_PUBLIC_ENVIRONMENT !== "local";

export const sessionCookieName = (secure) => (secure ? "__Host-ethos_session" : "ethos_session");
export const SESSION_COOKIE = sessionCookieName(SECURE_COOKIES);

/**
 * The session token from a cookie reader (`name => value`): the HttpOnly
 * cookie first, then the legacy one. "" when neither is set.
 */
export function sessionTokenFrom(readCookie) {
  for (const name of [SESSION_COOKIE, LEGACY_SESSION_COOKIE]) {
    const value = String(readCookie(name) || "").trim();
    if (value) return value;
  }
  return "";
}

/** The session token of a NextRequest, or of next/headers' cookies() store. */
export const sessionTokenFromJar = (jar) => sessionTokenFrom((name) => jar?.get?.(name)?.value);

/** Hex SHA-256 of the token, cut to 32 characters: the non-secret SIGNED_IN_COOKIE value. */
export async function sessionMarkerFor(token) {
  const digest = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(token)));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0"))
    .join("")
    .slice(0, 32);
}

/**
 * The Set-Cookie writes that start a session, as `[name, value, options]`
 * for NextResponse.cookies.set. The legacy cookie is deleted in the same
 * response, so the token stops being readable by script.
 */
export function sessionCookieWrites(token, marker, { secure = SECURE_COOKIES } = {}) {
  const base = { path: "/", sameSite: "lax", secure, maxAge: SESSION_MAX_AGE_SECONDS };
  return [
    [sessionCookieName(secure), token, { ...base, httpOnly: true }],
    [SIGNED_IN_COOKIE, marker, { ...base, httpOnly: false }],
    [LEGACY_SESSION_COOKIE, "", { path: "/", maxAge: 0 }],
  ];
}

/** The Set-Cookie writes that end a session. */
export function sessionCookieClears({ secure = SECURE_COOKIES } = {}) {
  return [
    [sessionCookieName(secure), "", { path: "/", sameSite: "lax", secure, httpOnly: true, maxAge: 0 }],
    [SIGNED_IN_COOKIE, "", { path: "/", sameSite: "lax", secure, maxAge: 0 }],
    [LEGACY_SESSION_COOKIE, "", { path: "/", maxAge: 0 }],
  ];
}

export function applyCookieWrites(res, writes) {
  for (const [name, value, options] of writes) res.cookies.set(name, value, options);
  return res;
}

/**
 * For the middleware: the writes that move a legacy token into the
 * HttpOnly cookie, or null when there is nothing to move. Unverified on
 * purpose: every reader verifies the token anyway, and a bad one simply
 * fails there as it would have from the legacy cookie. When the HttpOnly
 * cookie already exists (a tab still running the old bundle wrote the
 * legacy one again), the legacy copy is only deleted.
 */
export async function legacySessionMigration(jar, { secure = SECURE_COOKIES } = {}) {
  const legacy = String(jar?.get?.(LEGACY_SESSION_COOKIE)?.value || "").trim();
  if (!legacy) return null;
  if (jar?.get?.(sessionCookieName(secure))?.value) return [[LEGACY_SESSION_COOKIE, "", { path: "/", maxAge: 0 }]];
  return sessionCookieWrites(legacy, await sessionMarkerFor(legacy), { secure });
}
