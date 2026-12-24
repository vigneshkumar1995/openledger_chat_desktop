/**
 * Display-only cache of the signed-in user.
 * ------------------------------------------------------------------
 * `authToken` is restored from the cookie instantly, but the NAME behind
 * it comes from GET /users/me — so on every refresh the account row had
 * nothing to show and fell back to a neutral "Signed in" placeholder
 * until that request landed. Caching the handful of fields the UI reads
 * removes that gap: the row renders the real name on the first paint and
 * the API response simply overwrites it.
 *
 * ⚠️ ONLY THE FIELDS THE UI RENDERS. `id`, `name`, `username`, and the
 * wallet `address`. The rest of the /users/me payload is deliberately
 * not persisted: this is browser storage, so the less of it sitting at
 * rest the better.
 *
 * ⚠️ `address` IS NOT OPTIONAL EXTRA — it is the whole point for a
 * wallet-only account. Such an account has no username and no name, so
 * the row displays `shortAddress(address)`, and `address` comes from the
 * WALLET, not from /users/me. Caching only the name fields left every
 * identifying value null and the row stuck on its placeholder until
 * wagmi reconnected. It is read from useAppKitAccount rather than from
 * the API response, so it does not depend on what /users/me happens to
 * call its address field.
 *
 * ⚠️ NOT A CREDENTIAL, AND NOT AUTHORITY. The token stays in the cookie;
 * what is stored here is a FINGERPRINT of it — a cheap non-cryptographic
 * hash, enough to tell "this cache belongs to a different session" and
 * useless for authenticating. Nothing here grants access: it only decides
 * what name to paint while the real request is in flight.
 */

const CACHE_KEY = "ethos:user";

/**
 * FNV-1a. Not cryptographic and not trying to be — the job is to change
 * when the token changes, so a cache written for one account is never
 * shown to another.
 *
 * ⚠️ EXPORTED FOR lib/tools/generation-store-idb.js, which needs the
 * same question answered — "which session does this belong to?" — when
 * /users/me has not produced a user id to scope by. One implementation,
 * so the two can never disagree about what counts as the same session.
 * It is a FINGERPRINT, not a credential: it cannot be reversed into the
 * token and it never leaves the browser.
 */
export function fingerprint(token) {
  let h = 0x811c9dc5;
  for (let i = 0; i < token.length; i += 1) {
    h ^= token.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(36);
}

/** The subset worth keeping — everything the UI actually reads. */
function pick(user) {
  if (!user || typeof user !== "object") return null;
  const { id, name, username, address } = user;
  if (id === undefined && !name && !username && !address) return null;
  return {
    id: id ?? null,
    name: name ?? null,
    username: username ?? null,
    address: address ?? null,
  };
}

/**
 * The cached user for THIS token, or null.
 *
 * A fingerprint mismatch is treated as a stale cache and deleted rather
 * than merely ignored: leaving another account's name in storage invites
 * it being read by some later code path.
 *
 * @param {string|null|undefined} token
 */
export function readCachedUser(token) {
  if (typeof window === "undefined" || !token) return null;
  try {
    const raw = window.localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || parsed.fp !== fingerprint(token)) {
      window.localStorage.removeItem(CACHE_KEY);
      return null;
    }
    return pick(parsed.user);
  } catch {
    // Private mode, quota, or corrupt JSON — degrade to "no cache",
    // never to a broken sign-in.
    return null;
  }
}

/**
 * Store the display fields for this token.
 *
 * MERGES with what is already cached, because the pieces arrive from
 * different places at different times: the name fields come from
 * /users/me, the address from the wallet. A plain overwrite would let
 * whichever landed second erase the other.
 */
export function writeCachedUser(token, user) {
  if (typeof window === "undefined" || !token) return;
  const incoming = pick(user);
  if (!incoming) return;
  try {
    const existing = readCachedUser(token) || {};
    const merged = {
      id: incoming.id ?? existing.id ?? null,
      name: incoming.name ?? existing.name ?? null,
      username: incoming.username ?? existing.username ?? null,
      address: incoming.address ?? existing.address ?? null,
    };
    window.localStorage.setItem(
      CACHE_KEY,
      JSON.stringify({ fp: fingerprint(token), user: merged }),
    );
  } catch {
    /* storage unavailable — the app works without the cache */
  }
}

/** Drop the cache. Called on logout, so no name outlives the session. */
export function clearCachedUser() {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(CACHE_KEY);
  } catch {
    /* nothing sensible left to do */
  }
}
