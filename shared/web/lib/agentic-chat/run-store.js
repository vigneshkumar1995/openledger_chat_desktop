/**
 * Agentic Chat — saved runs (IndexedDB, Dexie). History AND memory in one
 * table: each row is a saved run with its own embedding attached, so
 * "reopen a past run" and "semantically recall a past run" read the same
 * record instead of being two systems to keep in sync.
 * ------------------------------------------------------------------
 * Own database, separate from chat's `openledger_chat_history` and the
 * memory feature's own database — same "each concern gets its own
 * database" pattern already used for those two. Reuses chat's scope
 * convention (currentScope/waitForScope) and the memory feature's vector
 * math + embedding transport + hybrid retrieval wholesale — no new
 * backend route, no new math, just a new place to put rows.
 *
 * No separate "extraction" step like chat memory has: a saved run's own
 * query+answer summary IS what gets embedded — there's nothing further
 * to distill out of it.
 */

"use client";

import Dexie from "dexie";
import { embedTexts } from "@/lib/memory/client";
import { normalize, quantize, int8ToBase64 } from "@/lib/memory/vectors";
import { tokenize } from "@/lib/memory/bm25";
import { retrieve } from "@/lib/memory/retrieve";
import { getMemorySettings } from "@/lib/memory/store";
import { UNFINISHED_ANSWER } from "./constants";

const DB_NAME = "openledger_agentic_chat";

// A "thread" is a client-side grouping, not a schema change: every run row
// carries a threadId, defaulting to its own id when it's the first turn of
// a new thread. Follow-up turns reuse the first turn's id as their
// threadId. No parent/child table — grouping is just "rows sharing a
// threadId", queried by filtering the one `runs` table.

/** Generous on purpose: at ~50KB/run (no images, just text) this is still
 * only ~25MB even full — nowhere near the storage-limit discussion that
 * applies to chat's image-heavy conversations. One constant, bump freely. */
let MAX_RUNS = 500;

let _db = null;
let _unavailable = false;

function db() {
  if (typeof window === "undefined") throw new Error("agentic-chat run store is browser-only");
  if (_db) return _db;
  _db = new Dexie(DB_NAME);
  _db.version(1).stores({
    runs: "id, scope, updatedAt, [scope+updatedAt]",
  });
  return _db;
}

async function ensureOpen() {
  if (_unavailable) return false;
  try {
    await db().open();
    return true;
  } catch {
    _unavailable = true;
    return false;
  }
}

export function randomId() {
  return "run_" + (crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2));
}

/** The text a run is embedded/searched against — question + the gist of
 * the answer, not the full thing (keeps embeddings focused on what the
 * run was actually about). */
function summaryOf(query, finalAnswer) {
  return `${query}\n\n${(finalAnswer || "").slice(0, 500)}`;
}

/** All saved runs for a scope, newest first. Fail-safe: [] on any error. */
export async function listRuns(scope) {
  if (!scope || !(await ensureOpen())) return [];
  try {
    return await db().runs.where("[scope+updatedAt]").between([scope, Dexie.minKey], [scope, Dexie.maxKey]).reverse().toArray();
  } catch {
    return [];
  }
}

/** One saved run, or null. */
export async function getRun(scope, id) {
  if (!scope || !id || !(await ensureOpen())) return null;
  try {
    const row = await db().runs.get(id);
    return row && row.scope === scope ? row : null;
  } catch {
    return null;
  }
}

/**
 * Save (create or update) a finished run — computes and stores its own
 * embedding so it's immediately recallable by future runs. No apiKey
 * param: embedTexts() reads the signed-in user's key from redux itself
 * (same as every other memory-feature caller), not passed in.
 *
 * @param {string} scope
 * @param {{id?: string, threadId?: string, query: string, finalAnswer: string, sources: any[], nodeResults: object}} run
 *   threadId defaults to the row's own id (a root/first turn) when omitted.
 * @returns {Promise<string|null>} the run's id, or null if saving failed (never throws)
 */
export async function saveRun(scope, { id, threadId, query, finalAnswer, sources, nodeResults }) {
  if (!scope || !(await ensureOpen())) return null;
  const runId = id || randomId();
  const summary = summaryOf(query, finalAnswer);

  let vector = null;
  let vecScale = 1;
  let tokens = [];
  // Never embed a placeholder/failed run (see UNFINISHED_ANSWER) — it has
  // no real content to recall, and leaving it unvectored is what keeps it
  // out of recallRelevant()'s candidates below. Also honors the same
  // "Use memory" toggle chat/council respect (lib/memory/policy.js) —
  // this is a separate pool, but the same off-switch should cover it.
  const settings = await getMemorySettings();
  if (finalAnswer !== UNFINISHED_ANSWER && settings?.memoryEnabled) {
    try {
      const [embedding] = await embedTexts([summary]);
      if (embedding) {
        const normalized = normalize(Float32Array.from(embedding));
        const { q, scale } = quantize(normalized);
        vector = int8ToBase64(q);
        vecScale = scale;
        tokens = tokenize(summary);
      }
    } catch {
      // Embedding is best-effort — a run still saves (and is still
      // reopenable) without one, it just won't be semantically recallable.
    }
  }

  const now = Date.now();
  try {
    await db().runs.put({
      id: runId,
      threadId: threadId || runId,
      scope,
      query,
      finalAnswer,
      sources: sources || [],
      nodeResults: nodeResults || {},
      vector,
      vecScale,
      tokens,
      createdAt: now,
      updatedAt: now,
    });
    await enforceCap(scope);
    return runId;
  } catch {
    return null;
  }
}

async function enforceCap(scope) {
  try {
    const count = await db().runs.where("[scope+updatedAt]").between([scope, Dexie.minKey], [scope, Dexie.maxKey]).count();
    if (count <= MAX_RUNS) return;
    const toDrop = await db()
      .runs.where("[scope+updatedAt]")
      .between([scope, Dexie.minKey], [scope, Dexie.maxKey])
      .limit(count - MAX_RUNS)
      .primaryKeys();
    if (toDrop.length) await db().runs.bulkDelete(toDrop);
  } catch {
    /* non-fatal */
  }
}

export async function deleteRun(scope, id) {
  if (!scope || !id || !(await ensureOpen())) return;
  try {
    const row = await db().runs.get(id);
    if (row && row.scope === scope) await db().runs.delete(id);
  } catch {
    /* non-fatal */
  }
}

/** Deletes every turn in a thread (not just the one row `anyId` points
 * at) — a thread is shown/reopened as one unit, so it should delete as
 * one unit too, rather than leaving orphaned follow-up turns behind. */
export async function deleteThread(scope, anyId) {
  if (!scope || !anyId || !(await ensureOpen())) return;
  try {
    const row = await db().runs.get(anyId);
    if (!row || row.scope !== scope) return;
    const tid = row.threadId || row.id;
    const all = await listRuns(scope);
    const ids = all.filter((r) => (r.threadId || r.id) === tid).map((r) => r.id);
    if (ids.length) await db().runs.bulkDelete(ids);
  } catch {
    /* non-fatal */
  }
}

/**
 * All turns of the thread that `anyId` belongs to, oldest first — the
 * shape a reopened Agentic Chat page actually renders (every follow-up in
 * order), not just the single row that was clicked.
 */
export async function getThread(scope, anyId) {
  if (!scope || !anyId || !(await ensureOpen())) return [];
  try {
    const row = await db().runs.get(anyId);
    if (!row || row.scope !== scope) return [];
    const tid = row.threadId || row.id;
    const all = await listRuns(scope);
    return all
      .filter((r) => (r.threadId || r.id) === tid)
      .sort((a, b) => a.createdAt - b.createdAt);
  } catch {
    return [];
  }
}

/**
 * Semantically recall past runs relevant to a new query — the actual
 * "agentic memory" read, reusing the chat memory feature's hybrid
 * dense+sparse retrieval wholesale (it's a pure function over any records
 * shaped {vector, tokens}, doesn't care that these are runs, not facts).
 *
 * excludeIds should be every turn already in the current thread — the
 * immediately-preceding turns are handed to the caller directly as
 * guaranteed context (see agentic-chat-screen.jsx), so semantic recall
 * only needs to surface *other*, separate past threads.
 *
 * @returns {Promise<Array<{query:string, finalAnswer:string, createdAt:number}>>}
 *   best matches first, empty if none/embedding unavailable — never throws.
 */
export async function recallRelevant(scope, queryText, { excludeIds = [], topK = 3 } = {}) {
  if (!scope || !queryText) return [];
  const settings = await getMemorySettings();
  if (!settings?.memoryEnabled) return [];
  const exclude = new Set(excludeIds);
  const all = await listRuns(scope);
  const candidates = all.filter((r) => r.vector && !exclude.has(r.id));
  if (candidates.length === 0) return [];

  let queryEmbedding;
  try {
    [queryEmbedding] = await embedTexts([queryText]);
  } catch {
    return [];
  }
  if (!queryEmbedding) return [];

  return retrieve(candidates, queryEmbedding, queryText, topK);
}

export function __setLimitsForTests({ maxRuns } = {}) {
  if (typeof maxRuns === "number") MAX_RUNS = maxRuns;
}
