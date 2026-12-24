/**
 * IndexedDB store for the memory feature (Dexie).
 * ------------------------------------------------------------------
 * Browser-only. Two tables:
 *   memories  — one durable fact each (text + int8 vector + tokens + meta)
 *   settings  — a single row, id "singleton"
 *
 * Phase 3 (document upload) adds two more:
 *   files       — one row per uploaded document (name, size, enabled…)
 *   fileChunks  — the document's text chunks, each with its own vector.
 * These are a deliberately separate pool from `memories`: a file's chunks
 * never compete with facts for the 50-item fact cap (see
 * MAX_FILES_PER_SCOPE in constants.js) — uploading a document must never
 * evict something you told the assistant to remember.
 *
 * Everything is per-browser-profile: no sync, cleared with site data.
 * That's the Venice tradeoff, chosen deliberately.
 */

"use client";

import Dexie from "dexie";
import { DEFAULT_SETTINGS } from "./constants";

const DB_NAME = "openledger_memory";

let _db = null;

/** Lazily create the Dexie instance (never during SSR). */
export function db() {
  if (typeof window === "undefined") {
    throw new Error("memory db is browser-only");
  }
  if (_db) return _db;
  _db = new Dexie(DB_NAME);
  _db.version(1).stores({
    // Indexed fields only; the row also carries vector/tokens/etc.
    memories: "id, scope, importance, enabled, createdAt, source",
    settings: "id",
    files: "id, scope, enabled",
  });
  // v2 (phase 3): files gains a createdAt index (oldest-file eviction) and
  // fileChunks is new. Dexie carries `memories`/`settings` forward
  // unchanged since they aren't re-declared here.
  _db.version(2).stores({
    files: "id, scope, enabled, createdAt",
    fileChunks: "id, fileId, scope, enabled, createdAt",
  });
  /**
   * v3: the settings row gains `onboardingAnswered`.
   *
   * ⚠️ AN EXISTING ROW IS MARKED ANSWERED WITHOUT ASKING, AND THAT IS
   * THE WHOLE POINT OF THIS UPGRADE. A row that is already here belongs
   * to someone who has been using the app since before the dialog
   * existed, with memory ON (the old defaults). Showing it to them
   * would offer "Enable this later" — one click that would silently
   * turn memory OFF for someone who never asked for that. So they are
   * treated as already answered and their stored toggles are left
   * exactly as they are. Only a browser with NO settings row — a
   * genuinely new device — sees the dialog.
   *
   * No `stores()` call: the schema is unchanged, this only rewrites a
   * row. Dexie carries every table forward.
   */
  _db.version(3).upgrade(async (tx) => {
    await tx.table("settings").toCollection().modify((row) => {
      if (row.onboardingAnswered === undefined) row.onboardingAnswered = true;
    });
  });
  /**
   * v4: per-conversation summaries (one row per conversation, upserted).
   * `id` is the conversationId itself - already globally unique across
   * scopes (see lib/chat/conversation-store-idb.js's rekeyScope comment) -
   * so storing/evicting/looking one up never needs a second key.
   */
  _db.version(4).stores({
    conversationSummaries: "id, scope, updatedAt",
  });
  /**
   * v5: memory moved from one shared scope (the literal string "chat")
   * to one scope PER ACCOUNT ("u_<studioUserId>"/"g_<guestId>", set by
   * lib/memory/policy.js's scopeFor - see its comment for the full
   * story). Every row already stored under the old "chat" scope could
   * belong to ANY account that has ever used this browser - multiple
   * signed-in wallets sharing one device all wrote into that one pool,
   * with nothing recording which wallet said what - so there is no safe
   * way to split them retroactively between accounts. They are deleted
   * once, here, rather than risk showing one person's facts, recaps or
   * files to a different account. No `stores()` call: the schema itself
   * is unchanged, this only clears data that can no longer be trusted.
   */
  _db.version(5).upgrade(async (tx) => {
    await tx.table("memories").where("scope").equals("chat").delete();
    await tx.table("conversationSummaries").where("scope").equals("chat").delete();
    await tx.table("files").where("scope").equals("chat").delete();
    await tx.table("fileChunks").where("scope").equals("chat").delete();
  });
  /** v6: how many user turns of each conversation fact extraction has already read. */
  _db.version(6).stores({
    extractionCheckpoints: "id, scope",
  });
  return _db;
}

/** Test-only: reset module state between cases (mirrors the identical
 *  helper in lib/chat/conversation-store-idb.js). */
export function __resetForTests() {
  try {
    _db?.close();
  } catch {
    /* ignore */
  }
  _db = null;
}

/**
 * The row every browser used to share, whatever account was signed in.
 *
 * ⚠️ ONE ROW PER DEVICE WAS A CONSENT LEAK. Memories themselves are
 * scoped per account (see scopeFor in ./policy.js, and the wallet-switch
 * fix that stopped wallet 2 reading wallet 1's facts) — but the SETTINGS
 * sat outside that. So wallet A enabling memory and "share with external
 * models" meant wallet B inherited both on the same browser, and
 * `onboardingAnswered` being device-wide meant B was never asked at all.
 *
 * Settings are keyed by scope now. This id survives only as the legacy
 * row that the first account to read it adopts — see adoptLegacyRow.
 */
const LEGACY_SETTINGS_ID = "singleton";

/** Where a scope's settings live. */
const settingsIdFor = (scope) =>
  scope ? `s_${scope}` : LEGACY_SETTINGS_ID;

/**
 * Move the pre-scope row onto the first scope that asks for it.
 *
 * ⚠️ ADOPTED, NOT COPIED TO EVERYONE. Whoever opens the app first after
 * this ships keeps the toggles they had; a SECOND account on the same
 * browser starts from DEFAULT_SETTINGS, which is memory off. That is
 * the privacy-safe direction: an account that never consented is never
 * treated as having consented.
 *
 * The legacy row is deleted once adopted, so this runs at most once.
 */
async function adoptLegacyRow(scope) {
  if (!scope) return null;
  const legacy = await db().settings.get(LEGACY_SETTINGS_ID);
  if (!legacy) return null;
  const adopted = { ...DEFAULT_SETTINGS, ...legacy, id: settingsIdFor(scope) };
  await db().settings.put(adopted);
  await db().settings.delete(LEGACY_SETTINGS_ID);
  return adopted;
}

/**
 * Only a write that names `shareWithExternalModels` is the user's own
 * choice. Every stored false without the marker is the old default, not
 * an answer, so it reads as the current default.
 */
const SHARING_SET_BY_USER = { shareWithExternalModelsSetBy: "user" };

function withEffectiveSharing(row) {
  return row.shareWithExternalModelsSetBy === "user" ? row : { ...row, shareWithExternalModels: true };
}

/**
 * Read the settings row for a scope, seeding defaults on first use.
 * @param {string|null} [scope] account scope; omitted falls back to the
 *   legacy shared row, which keeps callers that have no scope working.
 */
export async function getSettings(scope = null) {
  const id = settingsIdFor(scope);
  const row = await db().settings.get(id);
  if (row) return withEffectiveSharing({ ...DEFAULT_SETTINGS, ...row });
  const adopted = await adoptLegacyRow(scope);
  if (adopted) return withEffectiveSharing(adopted);
  const seeded = { id, ...DEFAULT_SETTINGS };
  await db().settings.put(seeded);
  return seeded;
}

/** Patch the settings row for a scope. */
export async function patchSettings(patch, scope = null) {
  const current = await getSettings(scope);
  const marker = Object.hasOwn(patch, "shareWithExternalModels") ? SHARING_SET_BY_USER : {};
  const next = { ...current, ...patch, ...marker, id: settingsIdFor(scope) };
  await db().settings.put(next);
  return next;
}

/** All memories for a scope, newest first. */
export async function listMemories(scope) {
  return db().memories.where("scope").equals(scope).reverse().sortBy("createdAt");
}

/** Count for a scope. */
export function countMemories(scope) {
  return db().memories.where("scope").equals(scope).count();
}

export async function putMemory(record) {
  await db().memories.put(record);
  return record;
}

export async function deleteMemory(id) {
  await db().memories.delete(id);
}

export async function getMemory(id) {
  return db().memories.get(id);
}

/** Drop the single lowest-importance (highest number) record in a scope.
 *  Ties broken by oldest. Used to enforce the per-scope cap. */
export async function evictLowest(scope) {
  const all = await db().memories.where("scope").equals(scope).toArray();
  if (all.length === 0) return;
  all.sort((a, b) => b.importance - a.importance || a.createdAt - b.createdAt);
  await db().memories.delete(all[0].id);
}

/** Wipe everything (used by the "delete all" control) - facts and
 *  conversation summaries both, so "delete all memories" means all of it. */
export async function clearScope(scope) {
  await db().memories.where("scope").equals(scope).delete();
  await db().conversationSummaries.where("scope").equals(scope).delete();
}

/* ------------------------------------------------------------------ */
/* conversation summaries                                             */
/* ------------------------------------------------------------------ */

export async function getConversationSummary(id) {
  return db().conversationSummaries.get(id);
}

export async function putConversationSummary(record) {
  await db().conversationSummaries.put(record);
  return record;
}

/** All summaries for a scope, newest first. */
export async function listConversationSummaries(scope) {
  return db()
    .conversationSummaries.where("scope")
    .equals(scope)
    .reverse()
    .sortBy("updatedAt");
}

/** Drop one conversation's summary (an E2EE conversation must have none). */
export async function deleteConversationSummary(id) {
  if (!id) return;
  await db().conversationSummaries.delete(id);
}

export function countConversationSummaries(scope) {
  return db().conversationSummaries.where("scope").equals(scope).count();
}

/** Drop the single oldest (by updatedAt) summary in a scope. There is no
 *  importance concept here, unlike evictLowest() for facts - every
 *  conversation summary is kept until it's simply the oldest one. */
export async function evictOldestConversationSummary(scope) {
  const all = await db().conversationSummaries.where("scope").equals(scope).toArray();
  if (all.length === 0) return;
  all.sort((a, b) => a.updatedAt - b.updatedAt);
  await db().conversationSummaries.delete(all[0].id);
}

/* ------------------------------------------------------------------ */
/* extraction checkpoints                                             */
/* ------------------------------------------------------------------ */

/** User turns of a conversation already sent to extraction (0 if never). */
export async function getExtractionCheckpoint(conversationId) {
  const row = await db().extractionCheckpoints.get(conversationId);
  return row?.userTurns || 0;
}

export async function putExtractionCheckpoint({ conversationId, scope, userTurns }) {
  await db().extractionCheckpoints.put({ id: conversationId, scope, userTurns, updatedAt: Date.now() });
}

/* ------------------------------------------------------------------ */
/* files (phase 3)                                                    */
/* ------------------------------------------------------------------ */

/** All files for a scope, newest first. */
export async function listFiles(scope) {
  return db().files.where("scope").equals(scope).reverse().sortBy("createdAt");
}

export function countFiles(scope) {
  return db().files.where("scope").equals(scope).count();
}

export async function putFile(record) {
  await db().files.put(record);
  return record;
}

export async function getFile(id) {
  return db().files.get(id);
}

/** The single oldest file in a scope (by createdAt), or undefined. */
export async function oldestFile(scope) {
  const all = await listFiles(scope); // newest first
  return all[all.length - 1];
}

/** Delete a file and every chunk that belongs to it, atomically. */
export async function deleteFile(id) {
  await db().transaction("rw", db().files, db().fileChunks, async () => {
    await db().fileChunks.where("fileId").equals(id).delete();
    await db().files.delete(id);
  });
}

export async function putFileChunks(records) {
  await db().fileChunks.bulkPut(records);
}

/** All chunks for a scope, across every file (used by retrieval). */
export async function listFileChunks(scope) {
  return db().fileChunks.where("scope").equals(scope).toArray();
}

/** Flip a file's enabled flag and cascade it to all of its chunks, so
 *  retrieval's flat `.enabled` filter stays correct without a join. */
export async function setFileEnabledCascade(id, enabled) {
  await db().transaction("rw", db().files, db().fileChunks, async () => {
    const file = await db().files.get(id);
    if (!file) return;
    await db().files.put({ ...file, enabled });
    const chunks = await db().fileChunks.where("fileId").equals(id).toArray();
    await db().fileChunks.bulkPut(chunks.map((c) => ({ ...c, enabled })));
  });
}
