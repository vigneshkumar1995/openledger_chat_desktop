/**
 * Telling the other tabs that the session changed.
 * ------------------------------------------------------------------
 * ⚠️ COOKIES CHANGE SILENTLY, AND THAT IS THE WHOLE BUG. Auth lives in
 * two places: the `ethos_user_token` cookie, which every tab shares, and
 * Redux, which every tab has its own copy of and which is what the UI
 * actually renders from. Setting or deleting a cookie fires no event, so
 * a logout in one tab left every other tab showing the account — and its
 * chat history — until something happened to reload it. A login was the
 * same in reverse.
 *
 * ⚠️ localStorage, NOT BroadcastChannel. The `storage` event fires in
 * OTHER tabs of the same origin and never in the one that wrote it,
 * which is exactly the audience this needs, and it works in every
 * browser the app supports. BroadcastChannel would need a fallback for
 * older Safari anyway, so it would be two mechanisms instead of one.
 *
 * ⚠️ THE MESSAGE IS A NUDGE, NOT THE STATE. The cookie remains the only
 * authority: a listener re-reads it rather than trusting what it was
 * told. That way a message that arrives late, twice, or out of order
 * cannot put a tab into a state the browser's own cookie jar disagrees
 * with.
 */

"use client";

import { sessionMarker } from "./cookies";

const KEY = "ethos:auth-sync";

/**
 * Who wrote the last message.
 *
 * `storage` does not fire in the writing tab, so this is belt and
 * braces — but a BroadcastChannel added later, or a same-tab iframe,
 * would echo, and acting on our own logout is how a sign-in loop starts.
 */
const TAB_ID = Math.random().toString(36).slice(2);

/** @typedef {"login" | "logout"} AuthEvent */

/* ------------------------------------------------------------------ *
 * One signature request per login, across every tab
 * ------------------------------------------------------------------ */

const LOCK_KEY = "ethos:siwe-lock";

/**
 * How long a claim stays valid.
 *
 * ⚠️ LONG ENOUGH FOR A HUMAN, SHORT ENOUGH TO RECOVER. The holder
 * is waiting for someone to approve a signature in a wallet, which can
 * take a while; but a tab closed mid-signature releases nothing, so the
 * claim has to expire on its own or no tab could ever sign again.
 */
const LOCK_TTL_MS = 60_000;

function readLock() {
  try {
    const raw = window.localStorage.getItem(LOCK_KEY);
    if (!raw) return null;
    const lock = JSON.parse(raw);
    if (!lock || typeof lock.at !== "number") return null;
    if (Date.now() - lock.at > LOCK_TTL_MS) return null; // stale
    return lock;
  } catch {
    return null;
  }
}

/**
 * Is another tab already asking the wallet to sign?
 *
 * ⚠️ THIS IS WHY ONE LOGIN ASKED TWICE. Every tab runs its own
 * auto-SIWE effect, and the "already running" flag it checked was a
 * module variable — per tab, so each one believed it was the only one.
 * Two tabs with the same wallet connected therefore produced two
 * signature prompts for one login.
 */
export function siweLockedByOtherTab() {
  if (typeof window === "undefined") return false;
  const lock = readLock();
  return Boolean(lock && lock.tab !== TAB_ID);
}

/**
 * Try to become the tab that asks. Returns false if someone else got
 * there first — that tab will broadcast "login" when it succeeds, and
 * this one simply adopts the token.
 *
 * ⚠️ WRITE, THEN READ BACK. localStorage has no compare-and-swap,
 * so two tabs can both see a free lock in the same instant. Reading our
 * own write back means at most one of them keeps it.
 */
export function claimSiweLock() {
  if (typeof window === "undefined") return false;
  try {
    if (siweLockedByOtherTab()) return false;
    window.localStorage.setItem(LOCK_KEY, JSON.stringify({ tab: TAB_ID, at: Date.now() }));
    const confirmed = readLock();
    return Boolean(confirmed && confirmed.tab === TAB_ID);
  } catch {
    // No storage: fall back to today's behaviour rather than blocking
    // the only login path this tab has.
    return true;
  }
}

/** Give it up — on success, on failure, and on sign-out. */
export function releaseSiweLock() {
  if (typeof window === "undefined") return;
  try {
    const lock = readLock();
    if (!lock || lock.tab === TAB_ID) window.localStorage.removeItem(LOCK_KEY);
  } catch {
    /* nothing sensible left to do */
  }
}

/**
 * Tell the other tabs. Safe to call from anywhere, including a tab that
 * is about to navigate away.
 *
 * @param {AuthEvent} kind
 */
export function announceAuth(kind) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      KEY,
      JSON.stringify({ kind, at: Date.now(), tab: TAB_ID }),
    );
  } catch {
    /* storage disabled (private mode, blocked cookies) — every tab then
       behaves exactly as it did before this existed: correct on reload. */
  }
}

/**
 * Is a "logout" message older than the session this browser now holds?
 *
 * ⚠️ A STALE LOGOUT MUST NOT END A NEWER LOGIN. Every logout clears the
 * shared cookie BEFORE announcing, so when the message arrives the
 * cookie is normally empty. One that is set means a login happened
 * after it — a tab that was frozen (backgrounded, suspended laptop) and
 * delivers its queued message late, or a quick log-out-then-in in
 * another tab. Acting on it would wipe the cookie, Clerk and the wallet
 * of the session the reader just started. UserInfoFetcher applies the
 * same rule.
 */
export function isStaleLogout() {
  try {
    return Boolean(sessionMarker());
  } catch {
    return false;
  }
}

/**
 * Hear about it.
 *
 * @param {(kind: AuthEvent) => void} fn
 * @returns {() => void} unsubscribe
 */
export function subscribeAuth(fn) {
  if (typeof window === "undefined") return () => {};

  const onStorage = (event) => {
    if (event.key !== KEY || !event.newValue) return;
    let message;
    try {
      message = JSON.parse(event.newValue);
    } catch {
      return;
    }
    if (!message || message.tab === TAB_ID) return;
    if (message.kind !== "login" && message.kind !== "logout") return;
    fn(message.kind);
  };

  window.addEventListener("storage", onStorage);
  return () => window.removeEventListener("storage", onStorage);
}
