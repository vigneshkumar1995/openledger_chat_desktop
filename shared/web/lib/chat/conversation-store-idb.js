/**
 * Conversation history — IndexedDB (Dexie) store.
 * ------------------------------------------------------------------
 * The single source of truth for chat history, for BOTH guests and
 * signed-in users. Replaces the old split between lib/chat/store.js
 * (localStorage, guests) and the gateway-spend-log reconstruction
 * (the gateway spend-log reader, since removed, signed-in).
 *
 * Venice model: the transcript lives only in this browser. No sync, no
 * server copy — clearing site data wipes it. The gateway still logs
 * every request (billing + on-chain rewards), the app just never reads
 * those logs back.
 *
 * Browser-only. Everything is scoped:
 *   guest      -> "g_<guestId>"
 *   signed in  -> "u_<studioUserId>"
 * A guest who signs in has their conversations re-keyed (rekeyScope),
 * not wiped. An account's conversations are never re-keyed or shown to
 * anyone else: every read is filtered by the CURRENT scope.
 *
 * Tables:
 *   conversations  one row per thread; messages[] inline as JSON, with
 *                  media carried as light refs (blobId / videoId)
 *   blobs          one row per stored image; bytes as a Blob,
 *                  content-addressed (id = "b_"+sha256) so a debounced
 *                  re-save never duplicates a picture. Shared between
 *                  conversations: a blob is deleted only once no
 *                  conversation's `blobIds` names it any more.
 *   meta           tombstones of deleted conversations ("tombstone:<id>")
 */

"use client";

import Dexie from "dexie";
import { getStore } from "@/lib/redux/store";
import { getGuestId } from "./store";
import { storageNotice } from "./storage-notice";
import { sha256Hex } from "./sha";
import { pinnedClassicIds } from "./history-meta";

const DB_NAME = "openledger_chat_history";

/**
 * Self-imposed ceiling, PER SCOPE. The browser allows far more (GBs on
 * Chrome/Firefox), but if WE don't cap ourselves the browser eventually
 * evicts the WHOLE database with no warning. Capping here means we choose
 * what goes (oldest images first, text always kept). One constant — bump
 * it freely, no migration.
 *
 * Deliberately per-scope, not per-origin: `enforceQuota` used to compare
 * this against `navigator.storage.estimate()`, which reports usage for
 * the WHOLE browser origin (every guest + every signed-in account that
 * has ever used this browser), while only ever evicting the CALLING
 * scope's own rows. On a shared/reused browser, one heavy scope could
 * push the origin over this cap and every OTHER scope's next save would
 * then evict ITS OWN history trying to bring down a total it barely
 * contributed to — down to almost nothing, since `evictOnce` empties a
 * scope to a single conversation. Measuring `scopeByteUsage(scope)`
 * instead means a scope is never evicted for data it doesn't own.
 */
let SOFT_CAP_BYTES = 2 * 1024 * 1024 * 1024; // 2 GB
/** Hard ceiling on stored conversations; oldest are dropped beyond it. */
let MAX_CONVERSATIONS = 200;
/** Safety stop for the evict-and-retry loops. */
const MAX_EVICTIONS = 50;
/** Title length cap (matches lib/chat/store.js). */
const MAX_TITLE = 60;

let _db = null;
let _unavailable = false;
let _openPromise = null;
/**
 * Deleted conversations must stay deleted: a reply still arriving, or
 * another tab that has the chat open, would otherwise re-create the row
 * on its next save. `_deleted` covers this tab instantly; the meta-table
 * tombstone covers every tab and is pruned after TOMBSTONE_TTL_MS.
 */
const _deleted = new Set();
const TOMBSTONE = "tombstone:";
const TOMBSTONE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
/** id -> row keys this tab's writers have saved. See mergeConcurrent. */
const _known = new Map();
let _channel;

/** Lazily create the Dexie instance (never during SSR). */
export function db() {
  if (typeof window === "undefined") {
    throw new Error("conversation history db is browser-only");
  }
  if (_db) return _db;
  _db = new Dexie(DB_NAME);
  _db.version(1).stores({
    conversations: "id, scope, updatedAt, [scope+updatedAt]",
    blobs: "id, conversationId, scope, [scope+createdAt], [conversationId]",
    meta: "key",
  });
  _db
    .version(2)
    .stores({
      conversations: "id, scope, updatedAt, [scope+updatedAt], *blobIds",
      blobs: "id, conversationId, scope, [scope+createdAt], [conversationId], [scope+size]",
    })
    .upgrade((tx) =>
      tx
        .table("conversations")
        .toCollection()
        .modify((row) => {
          row.blobIds = blobIdsOf(row.messages);
        }),
    );
  /**
   * v3: the same schema as v2, declared again so every browser lands on it.
   * A pre-release build briefly shipped a DIFFERENT v2 (blobs reference-
   * counted through a `*owners` index, no `blobIds`); such a database is
   * already at version 2 and would never run the upgrade above. Opening it
   * at v3 makes Dexie reconcile the indexes with what is installed (adds
   * `*blobIds` and `[scope+size]`, drops `*owners`) and recomputes
   * `blobIds` from the stored messages, which is idempotent for everyone
   * who was already on this v2.
   */
  _db
    .version(3)
    .stores({
      conversations: "id, scope, updatedAt, [scope+updatedAt], *blobIds",
      blobs: "id, conversationId, scope, [scope+createdAt], [conversationId], [scope+size]",
    })
    .upgrade((tx) =>
      tx
        .table("conversations")
        .toCollection()
        .modify((row) => {
          row.blobIds = blobIdsOf(row.messages);
        }),
    );
  // Best-effort: ask the browser not to evict us under disk pressure.
  // Silent in Chrome; may prompt in Firefox — never awaited.
  try {
    navigator.storage?.persist?.().catch(() => {});
  } catch {
    /* not supported */
  }
  return _db;
}

/**
 * Open the DB once. A hard failure (private mode, disabled IndexedDB,
 * partitioned storage) flips the whole module to no-op mode and raises a
 * one-time notice — chat keeps working, history just doesn't persist.
 *
 * @returns {Promise<boolean>} whether the store is usable
 */
async function ensureOpen() {
  if (_unavailable) return false;
  if (!_openPromise) {
    _openPromise = (async () => {
      try {
        if (typeof indexedDB === "undefined") throw new Error("no indexedDB");
        await db().open();
        await pruneTombstones();
        return true;
      } catch {
        _unavailable = true;
        storageNotice.set({ kind: "unavailable" });
        return false;
      }
    })();
  }
  return _openPromise;
}

/**
 * The storage scope for the current session.
 *   guest                         -> "g_<guestId>"
 *   signed in                     -> "u_<studioUserId>"
 *   signed in, /users/me pending  -> null  (caller waits — see waitForScope)
 */
export function currentScope() {
  let auth;
  try {
    auth = getStore().getState().auth;
  } catch {
    return "g_server";
  }
  if (!auth?.authToken) return "g_" + getGuestId();
  if (auth.userInfo?.id != null) return "u_" + auth.userInfo.id;
  return null;
}

/**
 * Resolve a real scope, waiting out the brief cold-sign-in window where
 * the auth token has landed but /users/me has not. Gives up after
 * `timeoutMs` (the caller then proceeds untagged, exactly as before).
 *
 * @param {number} [timeoutMs=5000]
 * @returns {Promise<string|null>}
 */
export function waitForScope(timeoutMs = 5000) {
  const now = currentScope();
  if (now) return Promise.resolve(now);
  return new Promise((resolve) => {
    let settled = false;
    let unsub = () => {};
    const finish = (v) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        unsub();
      } catch {
        /* ignore */
      }
      resolve(v);
    };
    try {
      unsub = getStore().subscribe(() => {
        const s = currentScope();
        if (s) finish(s);
      });
    } catch {
      /* no store — fall through to the timeout */
    }
    const timer = setTimeout(() => finish(null), timeoutMs);
  });
}

/* ------------------------------------------------------------------ *
 * Public interface — mirrors the old localRepository surface.
 * Every function is fail-safe: no-op / [] / null on any error.
 * ------------------------------------------------------------------ */

/** One "page" (all of them — local storage isn't paginated) of a
 *  scope's conversations that actually have messages, newest first. */
/**
 * @param {string} scope
 * @param {{keepIds?: Set<string>}} [opts] conversations to list even
 *   though they have no messages yet — see runningMediaJobConversationIds.
 */
export async function listConversations(scope, opts) {
  const keepIds = opts?.keepIds instanceof Set ? opts.keepIds : null;
  if (!scope || !(await ensureOpen())) return { threads: [], pagination: null };
  try {
    const rows = await db()
      .conversations.where("[scope+updatedAt]")
      .between([scope, Dexie.minKey], [scope, Dexie.maxKey])
      .reverse()
      .toArray();
    const threads = rows
      /**
       * An empty conversation is normally noise — a draft that was never
       * sent. One with a generation still running is not: its rows are
       * written when the generation finishes, so filtering it out is
       * what made a chat you had just left unreachable.
       */
      .filter(
        (r) =>
          (Array.isArray(r.messages) && r.messages.length > 0) ||
          Boolean(keepIds?.has(r.id)),
      )
      .map((r) => ({
        id: r.id,
        title: r.title || "New chat",
        updatedAt: r.updatedAt || 0,
      }));
    return { threads, pagination: null };
  } catch (err) {
    console.error("[history] list failed:", err);
    return { threads: [], pagination: null };
  }
}

/**
 * Search this scope's conversations by title and message text.
 * Device-local only (Venice model) — scans IndexedDB, no server round-trip.
 *
 * Ranking: title phrase match > message hits > recency. Returns a short
 * snippet around the first message match when the hit wasn't the title.
 *
 * @param {string} scope
 * @param {string} query
 * @param {{ limit?: number }} [opts]
 * @returns {Promise<Array<{ id: string, title: string, updatedAt: number, snippet: string|null, match: "title"|"message" }>>}
 */
export async function searchConversations(scope, query, { limit = 50 } = {}) {
  const q = String(query || "")
    .trim()
    .toLowerCase();
  if (!scope || !q || !(await ensureOpen())) return [];

  try {
    const rows = await db()
      .conversations.where("[scope+updatedAt]")
      .between([scope, Dexie.minKey], [scope, Dexie.maxKey])
      .reverse()
      .toArray();

    const scored = [];
    for (const row of rows) {
      if (!Array.isArray(row.messages) || row.messages.length === 0) continue;

      const title = row.title || "New chat";
      const titleHit = title.toLowerCase().includes(q);
      let snippet = null;
      let msgHits = 0;

      for (const m of row.messages) {
        const text = typeof m?.text === "string" ? m.text : "";
        if (!text) continue;
        const lower = text.toLowerCase();
        const idx = lower.indexOf(q);
        if (idx < 0) continue;
        msgHits += 1;
        if (!snippet) snippet = makeSnippet(text, idx, q.length);
      }

      if (!titleHit && msgHits === 0) continue;

      scored.push({
        id: row.id,
        title,
        updatedAt: row.updatedAt || 0,
        snippet: titleHit && !msgHits ? null : snippet,
        match: titleHit ? "title" : "message",
        // Title phrase >> message hit count >> tiny recency tie-break.
        _score: (titleHit ? 1000 : 0) + msgHits * 10 + (row.updatedAt || 0) / 1e13,
      });
    }

    scored.sort((a, b) => b._score - a._score);
    return scored.slice(0, limit).map(({ _score, ...rest }) => rest);
  } catch (err) {
    console.error("[history] search failed:", err);
    return [];
  }
}

/** A full conversation, media rehydrated to data: URLs. `null` if the
 *  id is unknown or belongs to another scope. */
export async function getConversation(scope, id) {
  if (!scope || !id || !(await ensureOpen())) return null;
  try {
    const row = await db().conversations.get(id);
    if (!row || row.scope !== scope) return null;
    return {
      id: row.id,
      title: row.title || "New chat",
      messages: await hydrateMessages(row.messages || []),
      // The model the conversation was started with (Memory skips an E2EE one).
      ...(row.model ? { model: row.model } : {}),
    };
  } catch (err) {
    console.error("[history] get failed:", err);
    return null;
  }
}

/**
 * Create an empty conversation. Returns the id even when `scope` is null
 * (cold sign-in) — the row is then written lazily on the first
 * saveMessages once a scope is available.
 */
export async function createConversation(scope, opts = {}) {
  const now = Date.now();
  // opts.id lets a caller that already has its own id for this
  // conversation (Agentic Chat's threadId, so its sidebar row and its own
  // /agentic-chat/<id> page share one id) use it as the primary key here
  // too, instead of minting a second, unrelated one to keep in sync.
  const id = opts.id || "c_" + randomId();
  if (opts.id) _deleted.delete(opts.id);
  if (opts.id && (await ensureOpen())) await db().meta.delete(TOMBSTONE + opts.id).catch(() => {});
  const title = (opts.title || "").trim().slice(0, MAX_TITLE) || "New chat";

  if (scope && (await ensureOpen())) {
    try {
      await db().conversations.add({
        id,
        scope,
        title,
        createdAt: now,
        updatedAt: now,
        mediaEvicted: false,
        // opts.messages lets a caller whose content isn't typed in through
        // the normal saveMessages path (Agentic Chat: the real content
        // lives in its own run-store, this row is just how it surfaces in
        // Recent Chats) start non-empty — listConversations() filters out
        // any row with zero messages as an abandoned draft, which would
        // otherwise make that row permanently invisible there, cache or
        // no cache.
        messages: Array.isArray(opts.messages) ? opts.messages : [],
        blobIds: blobIdsOf(opts.messages),
        ...(normModel(opts.model) ? { model: normModel(opts.model) } : {}),
        ...(opts.agentId ? { agentId: opts.agentId } : {}),
        ...(opts.agentName ? { agentName: opts.agentName } : {}),
      });
    } catch (err) {
      console.error("[history] create failed:", err);
    }
  }
  return { id, title, updatedAt: now, messages: [] };
}

/* ------------------------------------------------------------------ *
 * Writes held while the account scope is unknown
 *
 * ⚠️ A SIGNED-IN SAVE WITH NO SCOPE USED TO BE DROPPED. The repository
 * waits up to 5 s for /users/me to supply the user id; if it is slower
 * than that (or failed and is being retried) saveMessages got `null`
 * and returned, so every message of that session vanished on reload.
 *
 * Now the LATEST snapshot per conversation is held in memory and written
 * the moment the id lands. saveMessages is always a full snapshot, so
 * keeping only the newest per id loses nothing.
 *
 * ⚠️ FLUSHED ONLY TO THE SAME SESSION. The token at hold time is kept:
 * if the reader signs out (scope becomes a guest's) or another account
 * signs in, the held chats are dropped, never written under someone
 * else's scope.
 *
 * Bounded (MAX_PENDING conversations, oldest dropped) — this is a stopgap
 * for a short outage, not a second store. While anything is held the
 * sidebar says new chats aren't being saved yet.
 * ------------------------------------------------------------------ */
const MAX_PENDING = 20;
/** @type {Map<string, {token: string, stored: any[]}>} */
const _pending = new Map();
let _pendingUnsub = null;

function authTokenNow() {
  try {
    return getStore().getState().auth?.authToken || null;
  } catch {
    return null;
  }
}

function stopWatchingScope() {
  try {
    _pendingUnsub?.();
  } catch {
    /* ignore */
  }
  _pendingUnsub = null;
}

async function flushPending() {
  const scope = currentScope();
  if (!scope) return; // still unknown — keep holding
  const token = authTokenNow();
  const held = [..._pending.entries()];
  _pending.clear();
  stopWatchingScope();
  if (storageNotice.get()?.kind === "not-saved") storageNotice.clear();
  if (!scope.startsWith("u_")) return; // signed out meanwhile — drop
  for (const [id, entry] of held) {
    if (entry.token !== token) continue; // another account — drop
    await saveMessages(scope, id, entry.stored);
  }
}

function holdUntilScope(id, stored) {
  const token = authTokenNow();
  if (!token) return; // a guest always has a scope; nothing to wait for
  _pending.delete(id); // re-insert so it counts as the newest
  _pending.set(id, { token, stored });
  while (_pending.size > MAX_PENDING) _pending.delete(_pending.keys().next().value);
  storageNotice.set({ kind: "not-saved" });
  if (_pendingUnsub) return;
  try {
    _pendingUnsub = getStore().subscribe(() => {
      if (currentScope()) flushPending().catch(() => {});
    });
  } catch {
    /* no store — nothing will resolve the scope */
  }
}

/**
 * Persist a conversation's messages. Extracts inline image bytes into
 * content-addressed blob rows; video refs pass through untouched.
 * Idempotent — identical content does not bump `updatedAt`.
 */
export async function saveMessages(scope, id, stored) {
  if (!scope && id && Array.isArray(stored) && currentScope() === null) {
    holdUntilScope(id, stored);
    return;
  }
  if (!scope || !id || !Array.isArray(stored) || !(await ensureOpen())) return;
  await writeWithEviction(scope, async () => {
    const { rows, pendingBlobs } = await normalizeRows(scope, id, stored);
    const known = _known.get(id) || new Set();
    const outcome = await writeRows(scope, id, rows, pendingBlobs, (current) =>
      mergeConcurrent(current, rows, known),
    );
    if (outcome.accepted) _known.set(id, new Set([...known, ...rowKeys(rows)]));
    return outcome;
  });
}

/**
 * Write one media generation's rows into a conversation, replacing the
 * rows it wrote before (matched by `jobId`) and leaving every other row
 * alone. An empty `rows` removes the generation. Used by media jobs,
 * which run outside the chat runtime and must reach storage even when
 * their conversation is not on screen.
 *
 * @returns {Promise<boolean>} whether the conversation took the rows
 */
export async function saveJobRows(scope, id, jobId, rows) {
  if (!scope || !id || !jobId || !Array.isArray(rows) || !(await ensureOpen())) return false;
  const outcome = await writeWithEviction(scope, async () => {
    const normalized = await normalizeRows(scope, id, rows);
    const incoming = new Set(rowKeys(normalized.rows));
    if (!normalized.rows.length) {
      const existing = await db().conversations.get(id);
      if (!existing?.messages?.some((r) => r?.jobId === jobId)) return { accepted: false };
    }
    return writeRows(scope, id, normalized.rows, normalized.pendingBlobs, (current) =>
      orderByTime([
        ...current.filter((r) => r?.jobId !== jobId && !incoming.has(rowKey(r))),
        ...normalized.rows,
      ]),
    );
  });
  return Boolean(outcome?.accepted);
}

/** Runs a write, evicting old media and retrying when the browser is full. */
async function writeWithEviction(scope, write) {
  let outcome = null;
  try {
    outcome = await write();
  } catch (err) {
    if (!isQuotaError(err)) {
      console.error("[history] save failed:", err);
      return;
    }
    for (let i = 1; i <= MAX_EVICTIONS; i++) {
      if (!(await evictOnce(scope))) break;
      try {
        outcome = await write();
        storageNotice.set({ kind: "evicted", count: i });
        break;
      } catch (retryErr) {
        if (!isQuotaError(retryErr)) {
          console.error("[history] save failed after evict:", retryErr);
          return;
        }
      }
    }
  }
  if (outcome?.wrote) announce(scope, outcome.id);
  if (outcome?.addedBytes > 0 || outcome?.firstSave) await enforceQuota(scope);
  return outcome;
}

export async function renameConversation(scope, id, title) {
  if (!scope || !id || !(await ensureOpen())) return;
  try {
    const row = await db().conversations.get(id);
    if (!row || row.scope !== scope) return;
    await db()
      .conversations.update(id, {
        title: String(title || "").slice(0, 200) || "New chat",
      });
  } catch (err) {
    console.error("[history] rename failed:", err);
  }
}

/** Bumps updatedAt with no other change — for a conversation whose real
 * content lives elsewhere (Agentic Chat's own run-store) and so never
 * calls saveMessages, but still needs to re-sort to the top of Recent
 * Chats each time the user adds to it (a follow-up turn). */
export async function touchConversation(scope, id) {
  if (!scope || !id || !(await ensureOpen())) return;
  try {
    const row = await db().conversations.get(id);
    if (!row || row.scope !== scope) return;
    await db().conversations.update(id, { updatedAt: Date.now() });
  } catch (err) {
    console.error("[history] touch failed:", err);
  }
}

export async function deleteConversation(scope, id) {
  if (!scope || !id) return;
  _deleted.add(id);
  _known.delete(id);
  _pending.delete(id); // a snapshot held for the scope must not bring it back
  if (!(await ensureOpen())) return;
  try {
    const row = await db().conversations.get(id);
    if (!row || row.scope !== scope) return;
    await db().meta.put({ key: TOMBSTONE + id, deletedAt: Date.now() });
    await deleteConversationRow(id);
    announce(scope, id);
  } catch (err) {
    console.error("[history] delete failed:", err);
  }
}

/**
 * Move this browser's GUEST conversations (and their blobs) into the
 * account that just signed in, so a guest's chats follow them instead of
 * being wiped.
 *
 * ⚠️ ONLY guest -> account. An account's history (`u_<id>`) is never
 * moved anywhere: from the browser, "the same person with a new id" and
 * "someone else using this browser after that person logged out" look
 * identical, and the Storage tab used to let a later guest or account
 * adopt a logged-out account's chats with two clicks. Other accounts'
 * rows stay on the device, readable only by that account.
 *
 * No id-collision handling needed — `id` is the sole primary key and is
 * a random UUID, so it is globally unique across every scope. Running
 * this twice is a harmless no-op (the source scope is already empty).
 *
 * @returns {Promise<boolean>} whether the move was allowed and attempted
 */
export async function rekeyScope(fromScope, toScope) {
  if (!fromScope || !toScope || fromScope === toScope) return false;
  if (!isGuestScope(fromScope) || !isAccountScope(toScope)) return false;
  if (!(await ensureOpen())) return false;
  try {
    await db().transaction("rw", db().conversations, db().blobs, async () => {
      await db()
        .conversations.where("scope")
        .equals(fromScope)
        .modify({ scope: toScope });
      await db()
        .blobs.where("scope")
        .equals(fromScope)
        .modify({ scope: toScope });
    });
    return true;
  } catch (err) {
    console.error("[history] rekey failed:", err);
    return false;
  }
}

const isGuestScope = (scope) => typeof scope === "string" && scope.startsWith("g_");
const isAccountScope = (scope) => typeof scope === "string" && scope.startsWith("u_");

export async function countConversations(scope) {
  if (!scope || !(await ensureOpen())) return 0;
  try {
    return await db().conversations.where("scope").equals(scope).count();
  } catch {
    return 0;
  }
}

/**
 * How much OTHER history this device holds, for the signed-in account's
 * Storage tab: other accounts' and other guests' conversations, which
 * this account can never read or adopt (see rekeyScope).
 *
 * ⚠️ NOTHING HERE NAMES ANOTHER ACCOUNT. It used to list each scope with
 * its account id and offer "Move to This Account" — to guests too. Now a
 * guest gets nothing at all, and an account gets a count only, so it can
 * free the space ("Remove") without seeing whose it was or what it says.
 *
 * Counts only conversations WITH messages, matching listConversations.
 *
 * @returns {Promise<{count: number, scopes: number}>}
 */
export async function otherHistorySummary() {
  const none = { count: 0, scopes: 0 };
  const current = currentScope();
  if (!isAccountScope(current) || !(await ensureOpen())) return none;
  // This browser's guest scope is this person signed out: sign-in adopts
  // it already, so it is not "other" history.
  let guest = null;
  try {
    guest = "g_" + getGuestId();
  } catch {
    /* no guest id available — nothing to exclude */
  }
  try {
    const keys = await db().conversations.orderBy("scope").uniqueKeys();
    let count = 0;
    let scopes = 0;
    for (const scope of keys) {
      if (typeof scope !== "string" || scope === current || scope === guest) continue;
      let n = 0;
      await db()
        .conversations.where("scope")
        .equals(scope)
        .each((row) => {
          if (Array.isArray(row.messages) && row.messages.length > 0) n += 1;
        });
      if (n > 0) {
        count += n;
        scopes += 1;
      }
    }
    return { count, scopes };
  } catch (err) {
    console.error("[history] otherHistorySummary failed:", err);
    return none;
  }
}

/**
 * Delete every conversation on this device that is not the signed-in
 * account's own (nor this browser's guest history). Signed-in only; reads
 * nothing out.
 */
export async function clearOtherHistory() {
  const current = currentScope();
  if (!isAccountScope(current) || !(await ensureOpen())) return;
  let guest = null;
  try {
    guest = "g_" + getGuestId();
  } catch {
    /* ignore */
  }
  try {
    const keys = await db().conversations.orderBy("scope").uniqueKeys();
    for (const scope of keys) {
      if (typeof scope !== "string" || scope === current || scope === guest) continue;
      await clearScope(scope);
    }
  } catch (err) {
    console.error("[history] clearOtherHistory failed:", err);
  }
}

/** Wipe a scope entirely — the "Delete all history on this device"
 *  control. */
export async function clearScope(scope) {
  if (!scope || !(await ensureOpen())) return;
  try {
    await db().transaction("rw", db().conversations, db().blobs, db().meta, async () => {
      const rows = await db().conversations.where("scope").equals(scope).toArray();
      const gone = new Set(rows.map((r) => r.id));
      for (const id of gone) {
        _deleted.add(id);
        _known.delete(id);
      }
      const deletedAt = Date.now();
      await db().meta.bulkPut([...gone].map((id) => ({ key: TOMBSTONE + id, deletedAt })));
      const owned = await db().blobs.where("scope").equals(scope).primaryKeys();
      await db().conversations.where("scope").equals(scope).delete();
      await releaseBlobs([...owned, ...rows.flatMap(referencedBlobIds)], gone);
    });
    announce(scope, null);
  } catch (err) {
    console.error("[history] clear failed:", err);
  }
}

/** `{ usage, quota, percent }` from the browser, or nulls when it won't
 *  say. Drives the Settings usage bar and the byte-cap eviction. */
export async function storageEstimate() {
  try {
    if (typeof navigator === "undefined" || !navigator.storage?.estimate) {
      return { usage: null, quota: null, percent: null };
    }
    const { usage, quota } = await navigator.storage.estimate();
    return {
      usage: usage ?? null,
      quota: quota ?? null,
      percent:
        usage != null && quota ? Math.round((usage / quota) * 100) : null,
    };
  } catch {
    return { usage: null, quota: null, percent: null };
  }
}

/* ------------------------------------------------------------------ *
 * Internals
 * ------------------------------------------------------------------ */

/** Cheap de-dupe of the hash step across debounced re-saves. Keyed by a
 *  fingerprint of the data: URL, not the whole (huge) string. */
const _hashCache = new Map();
const HASH_CACHE_MAX = 512;
function hashCacheKey(dataUrl) {
  const mid = dataUrl.length >> 1;
  return `${dataUrl.length}|${dataUrl.slice(0, 64)}|${dataUrl.slice(mid, mid + 64)}|${dataUrl.slice(-64)}`;
}
function rememberHash(key, blobId) {
  _hashCache.delete(key);
  if (_hashCache.size >= HASH_CACHE_MAX) _hashCache.delete(_hashCache.keys().next().value);
  _hashCache.set(key, blobId);
}

/**
 * Stored rows -> the shape written to IndexedDB: inline image/video bytes
 * become content-addressed blob refs, collected in `pendingBlobs` for the
 * write transaction. Hashing happens here because an IndexedDB
 * transaction cannot stay open across crypto.subtle.
 */
async function normalizeRows(scope, id, stored) {
  const pendingBlobs = [];
  const rows = [];

  for (const m of stored) {
    const media = [];
    for (const item of m?.media || []) {
      if (item?.kind === "video" && item.videoId) {
        media.push({ kind: "video", videoId: item.videoId });
        continue;
      }
      /**
       * ⚠️ VIDEO IS BLOB-BACKED TOO, WHEN IT HAS NO GATEWAY ID. The
       * branch above covers a GENERATED video, which lives on the
       * gateway and travels as a durable id. An UPLOADED one has no id
       * — it is bytes — and this read `kind !== "image"`, so it was
       * silently dropped on the way to storage: a video-to-video
       * question came back from a reload with its clip gone.
       *
       * Everything below is kind-agnostic already; it only ever needed
       * to be let through.
       */
      if (item?.kind !== "image" && item?.kind !== "video") continue;
      const kind = item.kind;
      const fallbackType = kind === "video" ? "video/mp4" : "image/png";

      // A re-save of already-persisted media. No bytes to write: the
      // conversation's `blobIds` (built from these refs) is what keeps a
      // picture copied in from another chat alive for this one too.
      if (item.blobId) {
        media.push({
          kind,
          blobId: item.blobId,
          ...(item.mediaType ? { mediaType: item.mediaType } : {}),
          ...(item.memberId ? { memberId: item.memberId } : {}),
        });
        continue;
      }

      const dataUrl = item.dataUrl || item.url;
      if (typeof dataUrl !== "string" || !dataUrl.startsWith("data:")) continue;

      const ck = hashCacheKey(dataUrl);
      let blobId = _hashCache.get(ck);
      let parsedType;
      if (!blobId) {
        const parsed = dataUrlToBytes(dataUrl);
        if (!parsed) continue;
        parsedType = parsed.mediaType;
        blobId = "b_" + (await sha256Hex(parsed.data));
        rememberHash(ck, blobId);
      }
      const mediaType = item.mediaType || parsedType || fallbackType;
      pendingBlobs.push({ id: blobId, conversationId: id, scope, mediaType, dataUrl });
      // `memberId` is how a Council turn puts each picture back in the
      // column that drew it — this array is flat, the turn is not.
      media.push({
        kind,
        blobId,
        mediaType,
        ...(item.memberId ? { memberId: item.memberId } : {}),
      });
    }
    const { media: _drop, ...rest } = m || {};
    rows.push(media.length ? { ...rest, media } : rest);
  }
  return { rows, pendingBlobs };
}

/**
 * Upsert the conversation row in one transaction: `combine` turns the
 * stored messages into the ones to write, the write is skipped when
 * nothing changed, and a row deleted in this tab is never re-created.
 *
 * @returns {Promise<{accepted: boolean, wrote?: boolean, id?: string,
 *   addedBytes?: number, firstSave?: boolean}>}
 */
async function writeRows(scope, id, rows, pendingBlobs, combine) {
  return db().transaction("rw", db().conversations, db().blobs, db().meta, async () => {
    const existing = await db().conversations.get(id);
    if (existing && existing.scope !== scope) return { accepted: false };
    if (!existing && (_deleted.has(id) || (await db().meta.get(TOMBSTONE + id)))) {
      return { accepted: false };
    }

    const nextMessages = existing ? combine(existing.messages || []) : rows;
    if (existing && jsonEq(existing.messages, nextMessages)) return { accepted: true, wrote: false };

    let title = existing?.title;
    if (!title || title === "New chat") {
      const firstUser = nextMessages.find((x) => x?.role === "user" && x.text);
      if (firstUser) title = firstUser.text.slice(0, MAX_TITLE);
    }

    const blobIds = blobIdsOf(nextMessages);
    const referenced = new Set(blobIds);
    const now = Date.now();
    let addedBytes = 0;
    for (const b of pendingBlobs) {
      if (!referenced.has(b.id)) continue;
      if (await db().blobs.get(b.id)) continue; // content-addressed
      const parsed = dataUrlToBytes(b.dataUrl);
      if (!parsed) continue;
      await db().blobs.put({
        id: b.id,
        conversationId: b.conversationId,
        scope: b.scope,
        mediaType: b.mediaType,
        bytes: parsed.data,
        size: parsed.data.byteLength,
        createdAt: now,
      });
      addedBytes += parsed.data.byteLength;
    }
    if (existing) {
      await db().conversations.update(id, {
        messages: nextMessages,
        blobIds,
        updatedAt: now,
        ...(title ? { title } : {}),
      });
    } else {
      await db().conversations.add({
        id,
        scope,
        title: title || "New chat",
        createdAt: now,
        updatedAt: now,
        mediaEvicted: false,
        messages: nextMessages,
        blobIds,
      });
    }
    return {
      accepted: true,
      wrote: true,
      id,
      addedBytes,
      firstSave: !existing || !existing.messages?.length,
    };
  });
}

async function pruneTombstones() {
  try {
    const cutoff = Date.now() - TOMBSTONE_TTL_MS;
    await db()
      .meta.where("key")
      .startsWith(TOMBSTONE)
      .filter((row) => !(row.deletedAt > cutoff))
      .delete();
  } catch {
    /* stale tombstones only cost a few bytes */
  }
}

/** Order key of a stored row; only rows stamped with `at` have one. */
function rowKey(row) {
  return Number.isFinite(row?.at) ? `${row.role}|${row.at}` : null;
}

function rowKeys(rows) {
  return rows.map(rowKey).filter(Boolean);
}

function orderByTime(rows) {
  if (!rows.every((r) => Number.isFinite(r?.at))) return rows;
  return rows
    .map((row, i) => ({ row, i }))
    .sort((a, b) => a.row.at - b.row.at || a.i - b.i)
    .map(({ row }) => row);
}

/**
 * Two tabs can hold the same conversation, and each saves its whole copy.
 * Rule: a save keeps every stored row it has never written itself (another
 * tab added it), drops only rows it wrote earlier and has since removed
 * (regenerate, edit), and never shortens an answer to a prefix of the
 * stored one. Only rows stamped with `at` take part; unstamped writers
 * (Council, Agentic Chat) keep plain overwrite semantics.
 */
function mergeConcurrent(current, ours, known) {
  const stored = new Map(current.map((r) => [rowKey(r), r]));
  const ourKeys = new Set(rowKeys(ours));
  const resolved = ours.map((row) => {
    const theirs = stored.get(rowKey(row));
    return theirs && isLongerAnswer(theirs, row) ? { ...row, text: theirs.text } : row;
  });
  const foreign = current.filter((r) => {
    const key = rowKey(r);
    return key && !ourKeys.has(key) && !known.has(key);
  });
  return foreign.length ? orderByTime([...resolved, ...foreign]) : resolved;
}

function isLongerAnswer(theirs, ours) {
  if (ours.role !== "assistant" || typeof theirs.text !== "string") return false;
  const mine = typeof ours.text === "string" ? ours.text : "";
  return theirs.text.length > mine.length && theirs.text.startsWith(mine);
}

function blobIdsOf(messages) {
  if (!Array.isArray(messages)) return [];
  const ids = new Set();
  for (const m of messages) {
    for (const item of m?.media || []) if (item?.blobId) ids.add(item.blobId);
  }
  return [...ids];
}

function referencedBlobIds(row) {
  return Array.isArray(row?.blobIds) ? row.blobIds : blobIdsOf(row?.messages);
}

/**
 * Delete each blob no remaining conversation references; a blob still in
 * use whose owner is in `gone` moves to a conversation that holds it, so
 * per-scope accounting and later cleanup follow it. Call inside a rw
 * transaction on both tables, after the conversation rows are deleted.
 */
async function releaseBlobs(blobIds, gone) {
  for (const blobId of new Set(blobIds)) {
    const holders = await db().conversations.where("blobIds").equals(blobId).primaryKeys();
    if (!holders.length) {
      await db().blobs.delete(blobId);
      continue;
    }
    const blob = await db().blobs.get(blobId);
    if (!blob || !gone.has(blob.conversationId)) continue;
    const holder = await db().conversations.get(holders[0]);
    await db().blobs.update(blobId, { conversationId: holder.id, scope: holder.scope });
  }
}

function announce(scope, id) {
  try {
    channel()?.postMessage({ scope, id });
  } catch {
    /* another tab simply refreshes later */
  }
}

function channel() {
  if (_channel !== undefined) return _channel;
  _channel = typeof BroadcastChannel === "function" ? new BroadcastChannel(DB_NAME) : null;
  _channel?.unref?.();
  return _channel;
}

/**
 * Be told when another tab writes or deletes history.
 *
 * @param {(change: {scope: string, id: string|null}) => void} fn
 * @returns {() => void} unsubscribe
 */
export function subscribeHistoryChanges(fn) {
  const ch = channel();
  if (!ch || typeof fn !== "function") return () => {};
  const onMessage = (event) => fn(event.data || {});
  ch.addEventListener("message", onMessage);
  return () => ch.removeEventListener("message", onMessage);
}

/** Stored messages -> UI-ready: blob refs become data: URLs, evicted
 *  images become a short note (text is never lost). */
async function hydrateMessages(messages) {
  const ids = [];
  for (const m of messages) {
    for (const item of m?.media || []) {
      /* ⚠️ VIDEO IDS TOO. This collected image ids only, so an
         uploaded clip's blob was never fetched — and the branch below,
         finding nothing in `byId`, counted a perfectly intact row as
         EVICTED and replaced the clip with "no longer stored on this
         device". The bytes were there the whole time. */
      if ((item?.kind === "image" || item?.kind === "video") && item.blobId) {
        ids.push(item.blobId);
      }
    }
  }
  const blobRows = ids.length
    ? await db().blobs.where("id").anyOf(ids).toArray()
    : [];
  const byId = new Map(blobRows.map((b) => [b.id, b]));

  const out = [];
  for (const m of messages) {
    const media = [];
    let evicted = 0;
    for (const item of m?.media || []) {
      if (item?.kind === "video" && item.videoId) {
        media.push({ kind: "video", videoId: item.videoId });
        continue;
      }
      /* Blob-backed media — a picture, or an UPLOADED clip, which has
         no gateway id and so cannot take the branch above. */
      if ((item?.kind === "image" || item?.kind === "video") && item.blobId) {
        const b = byId.get(item.blobId);
        if (!b || b.bytes == null) {
          evicted += 1;
          continue;
        }
        const fallbackType = item.kind === "video" ? "video/mp4" : "image/png";
        media.push({
          kind: item.kind,
          mediaType: item.mediaType || b.mediaType || fallbackType,
          url: bytesToDataUrl(b.bytes, item.mediaType || b.mediaType),
          ...(item.memberId ? { memberId: item.memberId } : {}),
        });
      }
    }
    const { media: _drop, ...rest } = m || {};
    if (evicted > 0 && media.length === 0) {
      rest.text =
        (rest.text ? rest.text + "\n\n" : "") +
        "_(media no longer stored on this device)_";
    }
    out.push(media.length ? { ...rest, media } : rest);
  }
  return out;
}

async function deleteConversationRow(id) {
  await db().transaction("rw", db().conversations, db().blobs, async () => {
    const row = await db().conversations.get(id);
    const owned = await db().blobs.where("conversationId").equals(id).primaryKeys();
    await db().conversations.delete(id);
    await releaseBlobs([...owned, ...referencedBlobIds(row)], new Set([id]));
  });
}

/**
 * Free some space for `scope`. Drops the image blobs of the oldest
 * conversation that still has any (text kept, `mediaEvicted` flagged);
 * if nothing has blobs, drops the oldest whole conversation. Returns
 * whether it freed anything.
 */
async function evictOnce(scope) {
  const ids = await db()
    .conversations.where("[scope+updatedAt]")
    .between([scope, Dexie.minKey], [scope, Dexie.maxKey])
    .primaryKeys(); // oldest first

  for (const id of ids) {
    const freed = await db().transaction("rw", db().conversations, db().blobs, async () => {
      const row = await db().conversations.get(id);
      const owned = await db().blobs.where("conversationId").equals(id).primaryKeys();
      const candidates = [...new Set([...owned, ...referencedBlobIds(row)])];
      const present = await db().blobs.where("id").anyOf(candidates).primaryKeys();
      const exclusive = [];
      for (const blobId of present) {
        const holders = await db().conversations.where("blobIds").equals(blobId).primaryKeys();
        if (holders.every((holder) => holder === id)) exclusive.push(blobId);
      }
      if (!exclusive.length) return false;
      await db().blobs.bulkDelete(exclusive);
      await db().conversations.update(id, { mediaEvicted: true });
      return true;
    });
    if (freed) return true;
  }
  if (ids.length > 1) {
    await deleteConversationRow(ids[0]);
    return true;
  }
  return false;
}

/** This scope's own stored bytes — blobs plus message JSON — computed
 *  from its own rows only, independent of what any OTHER scope on this
 *  device has stored. See the SOFT_CAP_BYTES comment for why this must
 *  not be `navigator.storage.estimate()` (origin-wide, not scope-wide). */
export async function scopeByteUsage(scope) {
  if (!scope || !(await ensureOpen())) return 0;
  await backfillBlobSizes(scope);
  let bytes = 0;
  const sized = await db()
    .blobs.where("[scope+size]")
    .between([scope, Dexie.minKey], [scope, Dexie.maxKey])
    .keys();
  for (const [, size] of sized) bytes += size;
  await db()
    .conversations.where("scope")
    .equals(scope)
    .each((c) => {
      bytes += JSON.stringify(c.messages || []).length;
    });
  return bytes;
}

/** Rows written before blobs carried `size` are measured once, then never again. */
async function backfillBlobSizes(scope) {
  const all = await db().blobs.where("scope").equals(scope).count();
  const sized = await db()
    .blobs.where("[scope+size]")
    .between([scope, Dexie.minKey], [scope, Dexie.maxKey])
    .count();
  if (sized >= all) return;
  /* ⚠️ ONE PICTURE IN MEMORY AT A TIME. The ids come from the indexes
     (keys only); loading every unsized row at once read a whole
     pre-upgrade library, up to the 2 GB cap, into the tab in one go. */
  const sizedIds = new Set(
    await db()
      .blobs.where("[scope+size]")
      .between([scope, Dexie.minKey], [scope, Dexie.maxKey])
      .primaryKeys(),
  );
  const ids = (await db().blobs.where("scope").equals(scope).primaryKeys()).filter((id) => !sizedIds.has(id));
  for (const id of ids) {
    const b = await db().blobs.get(id);
    if (!b || typeof b.size === "number") continue;
    await db().blobs.update(id, { size: b.bytes?.byteLength ?? b.bytes?.size ?? b.bytes?.length ?? 0 });
  }
}

/** Enforce the count cap and the byte cap, in that order — both scoped
 *  to the one scope passed in, never affected by any other scope's
 *  usage. */
async function enforceQuota(scope) {
  try {
    const count = await db().conversations.where("scope").equals(scope).count();
    if (count > MAX_CONVERSATIONS) {
      const excess = count - MAX_CONVERSATIONS;
      /*
       * ⚠️ PINNED CHATS GO LAST. The History lets a chat be pinned
       * (lib/chat/history-meta.js); a pin that the cap could silently
       * delete would be a promise the app breaks. The oldest UNPINNED
       * chats are dropped first, and pinned ones only if there are more
       * pinned chats than the cap itself allows.
       */
      const pinned = pinnedClassicIds();
      const byAge = await db()
        .conversations.where("[scope+updatedAt]")
        .between([scope, Dexie.minKey], [scope, Dexie.maxKey])
        .primaryKeys();
      const unpinned = byAge.filter((id) => !pinned.has(id));
      const oldest = [...unpinned, ...byAge.filter((id) => pinned.has(id))].slice(0, excess);
      for (const id of oldest) await deleteConversationRow(id);
      storageNotice.set({ kind: "evicted", count: excess });
    }

    let usage = await scopeByteUsage(scope);
    let evicted = 0;
    while (usage > SOFT_CAP_BYTES && evicted < MAX_EVICTIONS) {
      if (!(await evictOnce(scope))) break;
      evicted += 1;
      const next = await scopeByteUsage(scope);
      if (next >= usage) break; // no progress
      usage = next;
    }
    if (evicted > 0) storageNotice.set({ kind: "full" });
  } catch (err) {
    console.error("[history] quota enforcement failed:", err);
  }
}

/* ---- small helpers ---- */

/** Extract a short context window around a match for search result rows. */
function makeSnippet(text, matchIndex, matchLen, radius = 48) {
  const start = Math.max(0, matchIndex - radius);
  const end = Math.min(text.length, matchIndex + matchLen + radius);
  let s = text.slice(start, end).replace(/\s+/g, " ").trim();
  if (start > 0) s = "…" + s;
  if (end < text.length) s = s + "…";
  return s;
}

function randomId() {
  try {
    return crypto.randomUUID();
  } catch {
    return (
      Date.now().toString(36) + Math.random().toString(36).slice(2, 10)
    );
  }
}

function normModel(model) {
  if (!model) return undefined;
  if (typeof model === "string") return { id: model };
  if (model.id) {
    return { id: model.id, ...(model.label ? { label: model.label } : {}) };
  }
  return undefined;
}

function jsonEq(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

function isQuotaError(err) {
  const name = err?.name || err?.inner?.name;
  return (
    name === "QuotaExceededError" ||
    name === "NS_ERROR_DOM_QUOTA_REACHED" ||
    err?.code === 22 ||
    err?.code === 1014
  );
}

/**
 * data: URL -> { data: Uint8Array, mediaType }, or null if unparseable.
 * We store raw bytes, not a Blob — Blobs don't round-trip reliably
 * through every IndexedDB implementation (and not at all under jsdom).
 */
function dataUrlToBytes(dataUrl) {
  const match = /^data:([^;,]*)(;base64)?,([\s\S]*)$/.exec(dataUrl);
  if (!match) return null;
  const mediaType = match[1] || "application/octet-stream";
  const isB64 = Boolean(match[2]);
  try {
    let data;
    if (isB64) {
      const bin = atob(match[3]);
      data = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i += 1) data[i] = bin.charCodeAt(i);
    } else {
      data = new TextEncoder().encode(decodeURIComponent(match[3]));
    }
    return { data, mediaType };
  } catch {
    return null;
  }
}

/** Stored bytes -> a data: URL for rendering. Synchronous, no FileReader. */
function bytesToDataUrl(bytes, mediaType) {
  let u8;
  if (bytes instanceof Uint8Array) u8 = bytes;
  else if (bytes instanceof ArrayBuffer) u8 = new Uint8Array(bytes);
  else if (ArrayBuffer.isView(bytes)) {
    u8 = new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  } else u8 = Uint8Array.from(Object.values(bytes || {})); // last-ditch

  let binary = "";
  const CHUNK = 0x8000;
  for (let i = 0; i < u8.length; i += CHUNK) {
    binary += String.fromCharCode.apply(null, u8.subarray(i, i + CHUNK));
  }
  return `data:${mediaType || "image/png"};base64,${btoa(binary)}`;
}

/** Test-only: reset module state between cases. */
export function __resetForTests() {
  try {
    _db?.close();
  } catch {
    /* ignore */
  }
  _db = null;
  _unavailable = false;
  _openPromise = null;
  _hashCache.clear();
  _pending.clear();
  stopWatchingScope();
  _deleted.clear();
  _known.clear();
  try {
    _channel?.close();
  } catch {
    /* ignore */
  }
  _channel = undefined;
  SOFT_CAP_BYTES = 2 * 1024 * 1024 * 1024;
  MAX_CONVERSATIONS = 200;
}

/** Test-only: shrink the caps so eviction paths are exercisable. */
export function __setLimitsForTests({ softCapBytes, maxConversations } = {}) {
  if (typeof softCapBytes === "number") SOFT_CAP_BYTES = softCapBytes;
  if (typeof maxConversations === "number") MAX_CONVERSATIONS = maxConversations;
}
