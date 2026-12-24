/**
 * Sidebar history, cached across remounts.
 * ------------------------------------------------------------------
 * AppShell is rendered BY EACH PAGE rather than from a shared layout, so
 * switching menus unmounts it and mounts a fresh one. Anything the
 * sidebar keeps in component state is therefore lost on every
 * navigation — which is why history used to be re-fetched five times
 * for five menu clicks.
 *
 * This is the same trick `cachedDesktopOpen` in components/layout/
 * app-shell.jsx already uses for the collapsed flag: a module-level
 * value that outlives the component.
 *
 * `key` is the auth token PLUS the resolved user id, so signing in or
 * out simply stops matching and the next read misses — no manual
 * invalidation needed. A token is never stored anywhere it could leak;
 * the cache lives in memory for the life of the tab.
 *
 * ⚠️ THE USER ID IS PART OF THE KEY, AND THAT IS NOT COSMETIC. On a
 * fresh sign-in the auth token lands before GET /users/me, and history
 * read during that window comes back EMPTY because the storage scope is
 * not yet knowable (see lib/chat/conversation-repository.js). Keyed on
 * the token alone, that empty list was cached under the very key the
 * resolved read would later look up — and because the hook below skips
 * reading whenever the cache hits, the empty list then stuck for the
 * life of the tab. The user saw "No chats yet" until a reload.
 *
 * Including the id makes the unresolved read (`token` + null) and the
 * resolved read (`token` + 4242) DIFFERENT ENTRIES, so a provisional
 * empty answer can never satisfy a later real one.
 */

"use client";

/** @type {{key: string|null, threads: Array, deviceThreads: Array, pagination: object|null}|null} */
let cache = null;

/**
 * Normalise so a missing token and an empty one are the same key, and so
 * "no id yet" and "no id at all" (a guest) both read as null.
 */
const keyFor = (authToken, userId) => `${authToken || ""}::${userId ?? ""}`;

/**
 * The cached lists for this session, or null when nothing matches.
 * @param {string|null|undefined} authToken
 * @param {string|number|null|undefined} userId - the resolved studio user
 *   id; null/undefined for a guest OR while /users/me is still in flight.
 */
export function readHistoryCache(authToken, userId) {
  if (!cache) return null;
  return cache.key === keyFor(authToken, userId) ? cache : null;
}

/**
 * Remember the lists for this session.
 * @param {string|null|undefined} authToken
 * @param {string|number|null|undefined} userId
 * @param {{threads: Array, deviceThreads: Array, pagination: object|null}} data
 */
export function writeHistoryCache(authToken, userId, { threads, deviceThreads, pagination }) {
  cache = {
    key: keyFor(authToken, userId),
    threads: threads || [],
    deviceThreads: deviceThreads || [],
    pagination: pagination ?? null,
  };
}

/** Consumers that want to re-read when the stored rows move under them. */
const listeners = new Set();

/**
 * Be told when the cache is dropped, so a live sidebar can re-read
 * instead of waiting for a navigation.
 *
 * ⚠️ CLEARING THE CACHE IS NOT ENOUGH ON ITS OWN, WHICH IS WHY THIS
 * EXISTS. `clearHistoryCache()` only guarantees that the NEXT read
 * misses — and the sidebar's next read might be minutes away, or never.
 *
 * The case that made it matter is guest adoption. A signed-out user
 * chats, then signs in; `adoptGuestHistory` re-keys those rows from
 * "g_<guestId>" to "u_<id>" once /users/me resolves. The sidebar
 * reloads when the user id lands — but that happens BEFORE rekeyScope
 * finishes, so it reads the account scope while the rows are still
 * filed under the guest one and finds nothing. Measured: the adopted
 * chat was missing whether the rekey landed immediately or 1.5s later.
 * Subscribing closes that gap — the re-read happens when the rows have
 * actually moved.
 *
 * @param {() => void} fn
 * @returns {() => void} unsubscribe
 */
export function subscribeHistoryCache(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/**
 * Drop the cache so the next mount fetches again, and tell anyone
 * currently mounted to re-read now.
 *
 * Not needed for sign-in/out (the key handles those) — this is for a
 * caller that knows the stored rows changed underneath it.
 */
export function clearHistoryCache() {
  cache = null;
  for (const fn of listeners) {
    try {
      fn();
    } catch {
      /* a broken listener must not stop the others */
    }
  }
}
