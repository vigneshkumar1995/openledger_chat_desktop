/**
 * App -> web session handoff.
 * ------------------------------------------------------------------
 * The mobile app already holds a studio session token (the same kind the
 * web keeps in its session cookie after SIWE). To send someone to
 * /subscription without making them connect a wallet a second time, the
 * app opens
 *
 *   /subscription#heyopen_session=<token>
 *
 * and components/providers/session-handoff.jsx adopts it.
 *
 * WHY A FRAGMENT AND NOT A QUERY STRING: the part after `#` is never sent
 * to a server and never put in a Referer header, so the token cannot end
 * up in access logs or be leaked to third-party scripts on the page. It is
 * also removed from the address bar the moment it is read.
 *
 * A handed-off session has a token but NO connected wallet in this
 * browser. The wallet-session provider treats "token without wallet" as an
 * external disconnect and tears the session down, so a handed-off session
 * is flagged for the tab and the provider leaves it alone (see
 * wallet-session-provider.jsx). The flag lives in sessionStorage, so it
 * dies with the tab and is cleared on logout or when a wallet connects.
 */

export const HANDOFF_PARAM = "heyopen_session";

/**
 * The routes allowed to adopt a handed-off session.
 *
 * (A singular `HANDOFF_PATH = "/subscription"` used to sit here. It was
 * superseded by this list and had no callers left.)
 */
export const HANDOFF_PATHS = Object.freeze([
  "/subscription",
  "/credits",
  "/account",
  "/token-dashboard",
]);

export function isHandoffPath(pathname) {
  return HANDOFF_PATHS.includes(String(pathname || ""));
}

/* Exported so the pre-React boot script writes the SAME keys rather
   than repeating the strings. See session-handoff-init-script.js. */
export const FLAG_KEY = "heyopen:handoff-session";

/**
 * When the handoff happened, so a caller can tell "this tab arrived
 * from the app" from "this tab arrived from the app a minute ago".
 *
 * ⚠️ A SEPARATE KEY, NOT A NEW VALUE FOR FLAG_KEY. Six places read
 * hasHandoffSession() and most of them want it STICKY for the whole tab
 * — the wallet teardown guard above all, which must never expire. Only
 * the 423 handler wants a window, so only it gets one.
 */
export const AT_KEY = "heyopen:handoff-at";

let handoffActive = false;

// header.payload.signature, each base64url. Anything else is not a token
// this app issued, so it is dropped instead of being written to a cookie.
export const JWT_SHAPE = /^[\w-]{4,}\.[\w-]{4,}\.[\w-]{4,}$/;
export const MAX_TOKEN_LENGTH = 4096;

/**
 * How long after a handoff a 423 is treated as the resume flash rather
 * than as a locked account. Long enough for /users/me and the billing
 * calls that follow a redirect; far short of a tab's lifetime.
 */
export const HANDOFF_RESUME_MS = 60_000;

/**
 * Pulls a handed-off token out of a URL hash.
 *
 * @param {string} hash - window.location.hash
 * @returns {{ present: boolean, token: string|null }} `present` says the
 *   parameter was there at all, so the caller strips it even when invalid.
 */
export function readHandoffToken(hash) {
  const params = new URLSearchParams(String(hash || "").replace(/^#/, ""));
  if (!params.has(HANDOFF_PARAM)) return { present: false, token: null };
  const token = (params.get(HANDOFF_PARAM) || "").trim();
  const valid = token.length <= MAX_TOKEN_LENGTH && JWT_SHAPE.test(token);
  return { present: true, token: valid ? token : null };
}

/**
 * Hash first (never sent to the server), then query — iOS often drops the
 * fragment when opening https URLs, so the app also puts the token in
 * `?heyopen_session=`. Callers must strip both after reading.
 *
 * @param {{ hash?: string, search?: string }} loc
 */
export function readHandoffFromLocation(loc = {}) {
  const fromHash = readHandoffToken(loc.hash);
  if (fromHash.present) return { ...fromHash, source: "hash" };
  const params = new URLSearchParams(
    String(loc.search || "").replace(/^\?/, ""),
  );
  if (!params.has(HANDOFF_PARAM))
    return { present: false, token: null, source: null };
  const token = (params.get(HANDOFF_PARAM) || "").trim();
  const valid = token.length <= MAX_TOKEN_LENGTH && JWT_SHAPE.test(token);
  return { present: true, token: valid ? token : null, source: "query" };
}

/**
 * Where the boot script parks a handed-off token for the React side to
 * verify. ⚠️ THE BOOT SCRIPT NO LONGER WRITES THE SESSION COOKIE. A
 * `?heyopen_session=` link is something anyone can send, so a token from
 * the URL is never adopted before the issuing API has confirmed it
 * (POST /api/auth/handoff → verifySession), and it never silently
 * replaces a different session this browser already holds.
 */
export const PENDING_KEY = "heyopen:handoff-pending";

/** Reads and clears the parked token (one use). */
export function takePendingHandoff() {
  try {
    const token = sessionStorage.getItem(PENDING_KEY);
    sessionStorage.removeItem(PENDING_KEY);
    return token && JWT_SHAPE.test(token) && token.length <= MAX_TOKEN_LENGTH ? token : null;
  } catch {
    return null;
  }
}

/**
 * The JWT payload, decoded for DISPLAY ONLY (the signature is not and
 * cannot be checked here). Never treat the result as authority.
 */
export function decodeTokenPayload(token) {
  try {
    const part = String(token || "").split(".")[1];
    if (!part) return null;
    const b64 = part.replace(/-/g, "+").replace(/_/g, "/");
    const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
    const binary = atob(padded);
    const json = decodeURIComponent(
      Array.from(binary, (c) => "%" + c.charCodeAt(0).toString(16).padStart(2, "0")).join(""),
    );
    const payload = JSON.parse(json);
    return payload && typeof payload === "object" ? payload : null;
  } catch {
    return null;
  }
}

/** A label for the account a token names: email, else address, else null. */
export function tokenAccountLabel(token) {
  const p = decodeTokenPayload(token);
  if (!p) return null;
  const email = p.email || p.user?.email || p.data?.email;
  if (typeof email === "string" && email) return email;
  const address = p.address || p.user?.address;
  if (typeof address === "string" && address.length > 10) {
    return `${address.slice(0, 6)}…${address.slice(-4)}`;
  }
  return null;
}

/**
 * What to do with a handed-off token.
 *   "none"    — no token handed over.
 *   "same"    — it is the session this browser already holds.
 *   "verify"  — no session here: adopt only after server verification.
 *   "confirm" — a DIFFERENT session exists: keep it, ask the user.
 */
export function decideHandoff({ incoming, existing }) {
  if (!incoming) return "none";
  if (existing && existing === incoming) return "same";
  if (existing) return "confirm";
  return "verify";
}

/** Server-side check of a handed-off token (in the body, never the URL). */
export async function verifyHandoffToken(token, fetchImpl = globalThis.fetch) {
  try {
    const res = await fetchImpl("/api/auth/handoff", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token }),
      cache: "no-store",
    });
    if (!res.ok) return false;
    const data = await res.json().catch(() => null);
    return data?.ok === true;
  } catch {
    return false;
  }
}

export function markHandoffSession() {
  handoffActive = true;
  try {
    sessionStorage.setItem(FLAG_KEY, "1");
    sessionStorage.setItem(AT_KEY, String(Date.now()));
  } catch {
    // Storage blocked — in-memory flag still protects this tab load.
  }
}

/**
 * Is this request still inside the window where a 423 means "the app is
 * resuming a soft-deleted account", rather than "this account is locked"?
 *
 * ⚠️ WITHOUT THE WINDOW, ONE HANDOFF DISARMS 423 FOR THE WHOLE TAB.
 * The 423 handler used to ask hasHandoffSession(), which stays true
 * until the tab closes — so after a single mobile handoff a genuinely
 * locked account was never signed out, and every later request simply
 * failed with nothing on screen to say why.
 *
 * ⚠️ NO TIMESTAMP MEANS NOT IN THE WINDOW. A tab that was flagged by
 * an older build has FLAG_KEY but no AT_KEY; treating that as "fresh"
 * would restore the bug for exactly those tabs, so it falls back to the
 * ordinary locked-account behaviour.
 */
export function isHandoffResumeWindow(windowMs = HANDOFF_RESUME_MS) {
  try {
    const at = Number(sessionStorage.getItem(AT_KEY));
    if (!Number.isFinite(at) || at <= 0) return false;
    return Date.now() - at < windowMs;
  } catch {
    return false;
  }
}

export function hasHandoffSession() {
  if (handoffActive) return true;
  try {
    if (typeof window !== "undefined" && window.__heyopenHandoffActive) {
      handoffActive = true;
      return true;
    }
  } catch {
    // ignore
  }
  try {
    return sessionStorage.getItem(FLAG_KEY) === "1";
  } catch {
    return false;
  }
}

export function clearHandoffSession() {
  handoffActive = false;
  try {
    sessionStorage.removeItem(AT_KEY);
    sessionStorage.removeItem(FLAG_KEY);
  } catch {
    // Nothing to clear.
  }
}
