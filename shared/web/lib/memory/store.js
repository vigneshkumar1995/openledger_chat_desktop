/**
 * Public API for the memory feature — everything the UI and the chat
 * runtime call. Browser-only.
 * ------------------------------------------------------------------
 *   listMemories / addManualMemory / removeMemory / setMemoryEnabled
 *   getMemorySettings / setMemorySettings
 *   retrieveForPrompt(scope, queryText)   → { facts, fileChunks }  (inject-ready)
 *   runConversationExtraction(...)   → per-conversation auto-extraction
 *   listFiles / uploadFile / removeFile / setFileEnabled   → phase 3
 *
 * Failures are swallowed and logged: memory is an enhancement, it must
 * never break a chat send.
 */

"use client";

import {
  MAX_MEMORIES_PER_SCOPE,
  MIN_IMPORTANCE_TO_KEEP,
  EXTRACT_EVERY_N_REPLIES,
  EXTRACT_WINDOW_PER_ROLE,
  MAX_FILE_BYTES,
  MAX_CHUNKS_PER_FILE,
  MAX_FILES_PER_SCOPE,
  EMBED_BATCH_SIZE,
  SUMMARIZE_EVERY_N_MESSAGES,
  MAX_CONVERSATION_SUMMARIES,
  MAX_BACKFILL_CONVERSATIONS,
  RETRIEVE_TOP_K,
  FACTS_TOKEN_BUDGET,
  FILE_RETRIEVE_TOP_K,
  DUPLICATE_SIMILARITY,
} from "./constants";
import {
  db,
  getSettings,
  patchSettings,
  listMemories as dbList,
  countMemories,
  putMemory,
  deleteMemory,
  getMemory,
  evictLowest,
  clearScope,
  listFiles as dbListFiles,
  countFiles,
  putFile,
  deleteFile as dbDeleteFile,
  oldestFile,
  putFileChunks,
  listFileChunks,
  setFileEnabledCascade,
  getConversationSummary,
  putConversationSummary,
  listConversationSummaries as dbListConversationSummaries,
  countConversationSummaries,
  evictOldestConversationSummary,
  deleteConversationSummary,
  getExtractionCheckpoint,
  putExtractionCheckpoint,
} from "./db";
import { isE2eeConversation, isMarkedE2eeConversation, modelIdsOf } from "./e2ee-guard";
import { scopeFor } from "./policy";
import { currentScope as currentChatScope } from "@/lib/chat/conversation-store-idb";
import { normalize, quantize, int8ToBase64, base64ToInt8, int8Cosine } from "./vectors";
import { tokenize } from "./bm25";
import { tx } from "@/lib/i18n/translate";
import { retrieve } from "./retrieve";
import { embedTexts, extractMemories, summarizeConversation } from "./client";
import { chunkText, extractFileText, isSupportedFile } from "./files";
import {
  listConversations as listChatConversations,
  getConversation as getChatConversation,
} from "@/lib/chat/conversation-store-idb";

const uuid = () =>
  (globalThis.crypto?.randomUUID?.() ||
    `m_${Date.now()}_${Math.random().toString(36).slice(2)}`);

/* ------------------------------------------------------------------ */
/* settings                                                           */
/* ------------------------------------------------------------------ */

/**
 * Bytes as MB for a message.
 *
 * ⚠️ MEBIBYTES, AND NO TRAILING ".0". MAX_FILE_BYTES is 10 * 1024 * 1024,
 * so dividing by 1,000,000 printed the limit as "10.48576 MB" — a number
 * no one set and no one can act on (content review, issue 13).
 */
function megabytes(bytes) {
  const value = bytes / (1024 * 1024);
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

/**
 * Which account's settings to read or write.
 *
 * ⚠️ SETTINGS ARE PER ACCOUNT NOW, so every accessor has to say whose.
 * Resolved here rather than threaded through ten call sites.
 *
 * ⚠️ READS NEVER WAIT, AND THAT IS NOT A DETAIL. The first version of
 * this awaited scopeFor({ timeoutMs: 1500 }), which put a potential
 * 1.5s wait in front of every getMemorySettings() — and those sit on
 * the send path, in the per-conversation backfill effect, and in
 * Council's pre-flight. Measured: model-lock-alert went from 26/27 to
 * aborting around check 18 on timeouts, four runs out of four. An
 * unresolved scope falls back to the legacy row instead, which costs
 * nothing and fails closed (DEFAULT_SETTINGS is memory off).
 *
 * Writes DO wait briefly: they are rare, user-initiated, and a toggle
 * landing in the wrong row is a change the reader would have to make
 * twice.
 */
async function settingsScope({ wait = false } = {}) {
  try {
    return wait ? await scopeFor({ timeoutMs: 1500 }) : currentChatScope();
  } catch {
    return null;
  }
}

/**
 * @param {{ wait?: boolean }} [opts] `wait` resolves the account scope
 *   before reading instead of settling for whatever is known right now.
 *   Default false, because the send path cannot afford it — see the
 *   measurement in settingsScope's comment above. THE UI PASSES TRUE:
 *   lib/memory/settings-store.js is the only caller that does, and it
 *   must, or a read racing GET /users/me lands on the legacy row and
 *   re-asks the first-login question of someone who already answered.
 * @param {{ scope?: string|null }} [opts] an already-resolved scope; the
 *   send path resolves it first (bounded) so it never reads the legacy row.
 */
export async function getMemorySettings({ wait = false, scope = null } = {}) {
  try {
    return await getSettings(scope || (await settingsScope({ wait })));
  } catch {
    return null;
  }
}

export async function setMemorySettings(patch) {
  try {
    return await patchSettings(patch, await settingsScope({ wait: true }));
  } catch (e) {
    console.error("[memory] setMemorySettings", e);
    return null;
  }
}

/* ------------------------------------------------------------------ */
/* record CRUD                                                        */
/* ------------------------------------------------------------------ */

export async function listMemories(scope) {
  try {
    return await dbList(scope);
  } catch {
    return [];
  }
}

/** Embed a fact into a record, without storing it. */
async function buildRecord({ scope, text, source, type, importance }) {
  const [embedding] = await embedTexts(text);
  if (!embedding) throw new Error("no embedding returned");
  const { q } = quantize(normalize(Float32Array.from(embedding)));
  const now = Date.now();
  return {
    id: uuid(),
    scope,
    text: text.trim(),
    vector: int8ToBase64(q),
    tokens: tokenize(text),
    source,
    type,
    importance: clampImportance(importance),
    enabled: true,
    createdAt: now,
    lastAccessedAt: now,
  };
}

async function saveRecord(record) {
  if ((await countMemories(record.scope)) >= MAX_MEMORIES_PER_SCOPE) {
    await evictLowest(record.scope);
  }
  await putMemory(record);
  return record;
}

/** Build + persist a record. */
async function createRecord(fields) {
  return saveRecord(await buildRecord(fields));
}

const normalizedText = (text) =>
  String(text || "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

function similarity(a, b) {
  try {
    return int8Cosine(base64ToInt8(a), base64ToInt8(b));
  } catch {
    return 0;
  }
}

/** An existing fact that says the same thing as `record`, or null. */
function findDuplicate(pool, record) {
  return (
    pool.find(
      (m) => m.id !== record.id && m.vector && similarity(m.vector, record.vector) >= DUPLICATE_SIMILARITY,
    ) || null
  );
}

function clampImportance(n) {
  const v = Number(n);
  if (!Number.isFinite(v)) return 5;
  return Math.max(1, Math.min(10, Math.round(v)));
}

export async function addManualMemory(text, scope) {
  const trimmed = String(text || "").trim();
  if (!trimmed) return null;
  try {
    const same = (await dbList(scope)).find((m) => normalizedText(m.text) === normalizedText(trimmed));
    if (same) return same;
    return await createRecord({
      scope,
      text: trimmed,
      source: "manual",
      type: "user",
      importance: 2, // user asserted it directly — treat as important
    });
  } catch (e) {
    console.error("[memory] addManualMemory", e);
    throw e;
  }
}

export async function removeMemory(id) {
  try {
    await deleteMemory(id);
  } catch (e) {
    console.error("[memory] removeMemory", e);
  }
}

export async function setMemoryEnabled(id, enabled) {
  try {
    const row = await getMemory(id);
    if (row) await putMemory({ ...row, enabled: Boolean(enabled) });
  } catch (e) {
    console.error("[memory] setMemoryEnabled", e);
  }
}

export async function clearAllMemories(scope) {
  try {
    await clearScope(scope);
  } catch (e) {
    console.error("[memory] clearAllMemories", e);
  }
}

/* ------------------------------------------------------------------ */
/* retrieval (read path)                                              */
/* ------------------------------------------------------------------ */

/**
 * One query embedding shared by every pool a send reads, fetched at most
 * once and only if something needs it. Resolves null when there is no
 * query or the embedding call fails, which retrieve() ranks on keywords alone.
 */
export function queryEmbedder(queryText) {
  const q = String(queryText || "").trim();
  let pending = null;
  return () =>
    (pending ??= q
      ? embedTexts(q).then(
          ([embedding]) => embedding || null,
          (e) => {
            console.warn("[memory] query embedding failed, ranking on keywords only", e);
            return null;
          },
        )
      : Promise.resolve(null));
}

const estimateTokens = (text) => Math.ceil(String(text || "").length / 4);

const byImportance = (a, b) =>
  (a.importance ?? 5) - (b.importance ?? 5) || (b.createdAt || 0) - (a.createdAt || 0);

const EMPTY_POOL = { facts: [], fileChunks: [] };

/**
 * Inject-ready facts and document chunks for a query, as two separate
 * lists so a chunk can never take a fact's place. A fact pool that fits
 * FACTS_TOKEN_BUDGET goes in whole, most defining first; a bigger one is
 * ranked against the query. Bumps lastAccessedAt on ranked hits.
 * @returns {Promise<{facts: string[], fileChunks: string[]}>}
 */
export async function retrieveForPrompt(scope, queryText, { embed = queryEmbedder(queryText) } = {}) {
  const q = String(queryText || "").trim();
  try {
    const [allFacts, allChunks] = await Promise.all([dbList(scope), listFileChunks(scope)]);
    const facts = allFacts.filter((m) => m.enabled);
    const chunks = allChunks.filter((m) => m.enabled);

    const factsFit = facts.reduce((n, m) => n + estimateTokens(m.text), 0) <= FACTS_TOKEN_BUDGET;
    const rankFacts = !factsFit && q && facts.length > 0;
    const rankChunks = q && chunks.length > 0;
    const queryEmbedding = rankFacts || rankChunks ? await embed() : null;

    const factHits = factsFit
      ? [...facts].sort(byImportance)
      : rankFacts
        ? retrieve(facts, queryEmbedding, q, RETRIEVE_TOP_K)
        : [];
    const chunkHits = rankChunks ? retrieve(chunks, queryEmbedding, q, FILE_RETRIEVE_TOP_K) : [];

    const now = Date.now();
    const ranked = [...(factsFit ? [] : factHits), ...chunkHits];
    await Promise.all(ranked.map((h) => touchLastAccessed(h, now))).catch(() => {});
    return { facts: factHits.map((h) => h.text), fileChunks: chunkHits.map((h) => h.text) };
  } catch (e) {
    console.error("[memory] retrieveForPrompt", e);
    return EMPTY_POOL;
  }
}

/** Bump lastAccessedAt on a hit, routing to whichever table it came from. */
function touchLastAccessed(record, now) {
  const patched = { ...record, lastAccessedAt: now };
  return record.fileId ? putFileChunks([patched]) : putMemory(patched);
}

/* ------------------------------------------------------------------ */
/* extraction (write path)                                            */
/* ------------------------------------------------------------------ */

/** Bump the assistant-reply counter; return the new count. */
export async function noteAssistantReply() {
  try {
    const scope = await settingsScope();
    const s = await getSettings(scope);
    const next = (s.assistantReplyCount || 0) + 1;
    await patchSettings({ assistantReplyCount: next }, scope);
    return next;
  } catch {
    return 0;
  }
}

/** True when the counter says it's an extraction turn. */
export function isExtractionTurn(count) {
  return count > 0 && count % EXTRACT_EVERY_N_REPLIES === 0;
}

/**
 * Record the outcome of a background pass into `settings` so
 * components/modals/memory-modal.jsx has something other than a devtools
 * console to show - deliberately outside any other try/catch so a
 * bookkeeping failure here can never surface as the pass itself failing.
 */
async function recordStatus(field, outcome, detail) {
  try {
    await patchSettings(
      {
        [field]: { at: Date.now(), outcome, detail: String(detail || "").slice(0, 200) },
      },
      await settingsScope(),
    );
  } catch {
    /* status is a nicety, never let it throw past the caller */
  }
}

/**
 * Run extraction over the recent conversation and apply the result.
 * @param {string} scope
 * @param {Array<{role: string, text: string}>} messages  full thread, oldest→newest
 * @returns {Promise<"added"|"updated"|"skipped"|"error">}
 */
export async function runExtraction(scope, messages, { modelIds = [] } = {}) {
  const { outcome, detail } = await extractAndApply(scope, messages, modelIds).catch((e) => {
    console.error("[memory] runExtraction", e);
    return { outcome: "error", detail: "unexpected error" };
  });
  await recordStatus("lastExtractionStatus", outcome, detail);
  return outcome;
}

async function extractAndApply(scope, messages, modelIds) {
  const userMessages = messages
    .filter((m) => m.role === "user" && m.text)
    .slice(-EXTRACT_WINDOW_PER_ROLE)
    .map((m) => m.text);
  const assistantMessages = messages
    .filter((m) => m.role === "assistant" && m.text)
    .slice(-EXTRACT_WINDOW_PER_ROLE)
    .map((m) => m.text);
  if (userMessages.length === 0) {
    return { outcome: "skipped", detail: "no user messages in window" };
  }

  const pool = await dbList(scope);
  const { memories: results, parseFailed } = await extractMemories({
    userMessages,
    assistantMessages,
    existing: pool.map((m) => ({ id: m.id, text: m.text })),
    ...(modelIds.length ? { modelIds } : {}),
  });
  if (parseFailed) {
    return { outcome: "error", detail: "model output could not be parsed, even after a retry" };
  }

  let added = 0;
  let updated = 0;
  let removed = 0;
  for (const r of results) {
    if (!r || r.action === "skip") continue;

    if (r.action === "delete") {
      // Hand-added facts are only ever removed by the user, never by text a chat can steer.
      const index = pool.findIndex((m) => m.id === r.id && m.source === "auto");
      if (index === -1) continue;
      await deleteMemory(r.id);
      pool.splice(index, 1);
      removed += 1;
      continue;
    }

    const importance = clampImportance(r.importance);
    if (importance > MIN_IMPORTANCE_TO_KEEP || !r.text) continue;

    if (r.action === "add") {
      const record = await buildRecord({ scope, text: r.text, source: "auto", type: "extracted_summary", importance });
      const duplicate = findDuplicate(pool, record);
      if (duplicate) {
        if (importance < duplicate.importance) await putMemory({ ...duplicate, importance });
        continue;
      }
      pool.push(await saveRecord(record));
      added += 1;
    } else if (r.action === "update" && r.id) {
      const index = pool.findIndex((m) => m.id === r.id);
      if (index === -1) continue;
      const [embedding] = await embedTexts(r.text);
      if (!embedding) continue;
      const { q } = quantize(normalize(Float32Array.from(embedding)));
      const next = {
        ...pool[index],
        text: r.text.trim(),
        vector: int8ToBase64(q),
        tokens: tokenize(r.text),
        importance,
        lastAccessedAt: Date.now(),
      };
      // Revised into a copy of another fact: keep that one, drop this (a manual one is left as it was).
      if (findDuplicate(pool, next)) {
        if (next.source !== "auto") continue;
        await deleteMemory(next.id);
        pool.splice(index, 1);
        removed += 1;
        continue;
      }
      await putMemory(next);
      pool[index] = next;
      updated += 1;
    }
  }
  if (added === 0 && updated === 0 && removed === 0) {
    return { outcome: "skipped", detail: "nothing new worth keeping" };
  }
  return {
    outcome: added > 0 ? "added" : "updated",
    detail: `${added} added, ${updated} updated${removed ? `, ${removed} removed` : ""}`,
  };
}

const userTurnCount = (messages) => messages.filter((m) => m.role === "user" && m.text).length;

/** The thread from the first user turn after `checkpoint`, with the reply before it as context. */
function sinceCheckpoint(messages, checkpoint) {
  const userIndexes = messages.flatMap((m, i) => (m.role === "user" && m.text ? [i] : []));
  return messages.slice(Math.max(0, userIndexes[checkpoint] - 1));
}

/**
 * Extract the user turns of one conversation that no extraction has read
 * yet. Due once EXTRACT_EVERY_N_REPLIES of them have piled up; `force`
 * takes any remainder (a chat the user is leaving). The checkpoint only
 * moves when the pass did not fail, so a failed pass is retried later.
 * @param {string} scope
 * @param {string} conversationId
 * @param {Array<{role: string, text: string}>} messages  full thread, oldest→newest
 * @param {{ force?: boolean, modelIds?: string[] }} [opts]
 * @returns {Promise<boolean>} whether an extraction ran
 */
export async function runConversationExtraction(scope, conversationId, messages, { force = false, modelIds = [] } = {}) {
  if (!conversationId) return false;
  const userTurns = userTurnCount(messages);
  const checkpoint = await getExtractionCheckpoint(conversationId);
  if (userTurns < checkpoint) {
    // The thread got shorter (edited or branched): count from here.
    await putExtractionCheckpoint({ conversationId, scope, userTurns });
    return false;
  }
  const pending = userTurns - checkpoint;
  if (pending === 0 || (!force && pending < EXTRACT_EVERY_N_REPLIES)) return false;

  const outcome = await runExtraction(scope, sinceCheckpoint(messages, checkpoint), { modelIds });
  if (outcome !== "error") await putExtractionCheckpoint({ conversationId, scope, userTurns });
  return true;
}

/* ------------------------------------------------------------------ */
/* conversation summaries                                             */
/* ------------------------------------------------------------------ */

/** Build the embedding + row shape shared by a fresh summary and an
 *  incremental update. */
async function buildSummaryRecord({ id, scope, title, summary, messageCountAtSummary }) {
  const [embedding] = await embedTexts(summary);
  if (!embedding) throw new Error("no embedding returned");
  const { q } = quantize(normalize(Float32Array.from(embedding)));
  return {
    id,
    scope,
    title: String(title || "Untitled conversation").slice(0, 200),
    summary: summary.trim(),
    vector: int8ToBase64(q),
    tokens: tokenize(summary),
    messageCountAtSummary,
    enabled: true,
    updatedAt: Date.now(),
  };
}

/**
 * Incrementally summarize one conversation: merge only the messages added
 * since the last checkpoint into its existing summary (or start fresh).
 * No-ops if there's nothing new since the last checkpoint.
 * @param {string} scope
 * @param {string} conversationId
 * @param {string} title
 * @param {Array<{role: string, text: string}>} allMessages  full thread, oldest->newest
 * @param {{force?: boolean}} [opts]  force=true skips the cadence threshold
 *   (used by the one-time backfill, which wants whatever history exists
 *   now regardless of size, not the "wait for N new messages" cadence).
 */
export async function runConversationSummary(scope, conversationId, title, allMessages, opts = {}) {
  if (!conversationId) return;
  // ⚠️ Never summarise an E2EE conversation; drop any summary written before this check existed.
  if (isMarkedE2eeConversation(conversationId) || opts.e2ee) {
    await deleteConversationSummary(conversationId).catch(() => {});
    return;
  }
  const existingRow = await getConversationSummary(conversationId).catch(() => null);
  const checkpoint = existingRow?.messageCountAtSummary || 0;
  const delta = (allMessages || []).slice(checkpoint);
  // Batched, not every reply: wait for a full SUMMARIZE_EVERY_N_MESSAGES
  // delta so this doesn't fire (and bill) on every single turn. Returning
  // here, before any status is recorded, is deliberate - this runs on
  // EVERY reply, so recording "not due yet" here would overwrite the last
  // actually-meaningful outcome with that same noise most of the time.
  if (!opts.force && delta.length < SUMMARIZE_EVERY_N_MESSAGES) return;
  if (delta.length === 0) return;

  let outcome = "error";
  let detail = "unexpected error";
  try {
    const { summary, echoFailed } = await summarizeConversation({
      title,
      previousSummary: existingRow?.summary || null,
      newMessages: delta,
      ...(opts.modelIds?.length ? { modelIds: opts.modelIds } : {}),
    });
    if (echoFailed) {
      outcome = "error";
      detail = "model output looked like a prompt echo, even after a retry";
      return;
    }
    if (!summary) {
      outcome = "skipped";
      detail = "nothing new worth summarizing";
      return;
    }

    const record = await buildSummaryRecord({
      id: conversationId,
      scope,
      title: title || existingRow?.title,
      summary,
      messageCountAtSummary: allMessages.length,
    });
    await putConversationSummary(record);

    if ((await countConversationSummaries(scope)) > MAX_CONVERSATION_SUMMARIES) {
      await evictOldestConversationSummary(scope);
    }
    outcome = existingRow ? "updated" : "added";
    detail = existingRow ? "conversation summary updated" : "conversation summary created";
  } catch (e) {
    console.error("[memory] runConversationSummary", e);
  } finally {
    await recordStatus("lastSummaryStatus", outcome, detail);
  }
}

/** Recaps of OTHER conversations relevant to the query; `excludeId` is
 *  the conversation being sent in, whose recap is getThreadSummary's job. */
export async function retrieveConversationSummaries(
  scope,
  queryText,
  { excludeId = null, embed = queryEmbedder(queryText) } = {},
) {
  const q = String(queryText || "").trim();
  if (!q) return [];
  try {
    // An E2EE conversation's summary (one kept from before the write-side check) is never injected.
    const rows = (await dbListConversationSummaries(scope)).filter(
      (r) => r.enabled && r.id !== excludeId && !isMarkedE2eeConversation(r.id),
    );
    if (rows.length === 0) return [];

    const hits = retrieve(rows, await embed(), q);
    return hits.map((h) => h.summary);
  } catch (e) {
    console.error("[memory] retrieveConversationSummaries", e);
    return [];
  }
}

/** The running summary of the conversation being sent in, or null. */
export async function getThreadSummary(scope, conversationId) {
  if (!conversationId || isMarkedE2eeConversation(conversationId)) return null;
  try {
    const row = await getConversationSummary(conversationId);
    return row && row.scope === scope && row.enabled && row.summary ? row.summary : null;
  } catch {
    return null;
  }
}

/**
 * One-time catch-up pass: summarize conversations that already existed
 * before this feature shipped, newest first, bounded by
 * MAX_BACKFILL_CONVERSATIONS. Safe to call repeatedly - it no-ops once
 * settings.conversationBackfillDone is true.
 *
 * `memoryScope` doubles as the chat-history scope here. The two used to
 * be different namespaces (memory was one constant pool id, "chat",
 * shared by every account; chat history was already "g_<guestId>"/
 * "u_<userId>" per account) - now that policy.js's scopeFor() resolves
 * memory's scope from that SAME chat-history resolver, they are, by
 * construction, always the same value for a given call - no second
 * resolution needed.
 * @param {string} memoryScope
 */
export async function backfillConversationSummaries(memoryScope) {
  try {
    /* The caller already resolved this conversation's scope — the
       backfill flag belongs to the same account as the summaries it
       writes, or a second account on this browser is never backfilled. */
    const settings = await getSettings(memoryScope);
    if (settings.conversationBackfillDone) return;

    const { threads } = await listChatConversations(memoryScope);
    const candidates = (threads || []).slice(0, MAX_BACKFILL_CONVERSATIONS);

    for (const thread of candidates) {
      const already = await getConversationSummary(thread.id);
      if (already) continue;
      const convo = await getChatConversation(memoryScope, thread.id);
      if (!convo) continue;
      // ⚠️ An E2EE conversation's decrypted text is in local history; it never leaves for a summary.
      if (isE2eeConversation({ conversationId: thread.id, messages: convo.messages, conversationModelId: convo.model?.id })) continue;
      const messages = (convo.messages || [])
        .filter((m) => (m.role === "user" || m.role === "assistant") && m.text)
        .map((m) => ({ role: m.role, text: m.text }));
      if (messages.length === 0) continue;
      await runConversationSummary(memoryScope, thread.id, convo.title, messages, {
        force: true,
        modelIds: modelIdsOf(convo.messages),
      });
      // Small gap between calls so a device with a full history doesn't
      // burst the embeddings/chat endpoints on first load.
      await new Promise((r) => setTimeout(r, 500));
    }

    await patchSettings({ conversationBackfillDone: true }, memoryScope);
  } catch (e) {
    console.error("[memory] backfillConversationSummaries", e);
  }
}

/* ------------------------------------------------------------------ */
/* files (phase 3)                                                    */
/* ------------------------------------------------------------------ */

export async function listFiles(scope) {
  try {
    return await dbListFiles(scope);
  } catch {
    return [];
  }
}

async function embedBatched(texts) {
  const vectors = [];
  for (let i = 0; i < texts.length; i += EMBED_BATCH_SIZE) {
    const batch = texts.slice(i, i + EMBED_BATCH_SIZE);
    vectors.push(...(await embedTexts(batch)));
  }
  return vectors;
}

/**
 * Parse a PDF/.txt/.md file, chunk it, embed every chunk, and store it as
 * its own file (separate from the fact pool — see MAX_FILES_PER_SCOPE).
 * @param {File} fileBlob
 * @param {string} scope
 * @returns {Promise<{file: object, truncated: boolean}>}
 */
export async function uploadFile(fileBlob, scope) {
  if (!isSupportedFile(fileBlob)) {
    throw new Error(tx("chat:memory.errors.unsupportedFile", "Unsupported file type. Upload a PDF, .txt, or .md file."));
  }
  if (fileBlob.size > MAX_FILE_BYTES) {
    throw new Error(
      tx("chat:memory.errors.fileTooLarge", "This file is too large ({{size}} MB). The maximum file size is {{max}} MB.", {
        size: megabytes(fileBlob.size),
        max: megabytes(MAX_FILE_BYTES),
      }),
    );
  }

  const text = await extractFileText(fileBlob);
  const allChunks = chunkText(text);
  if (allChunks.length === 0) {
    throw new Error(tx("chat:memory.errors.noText", "No readable text found in that file."));
  }
  const truncated = allChunks.length > MAX_CHUNKS_PER_FILE;
  const chunks = allChunks.slice(0, MAX_CHUNKS_PER_FILE);

  // Embed first — only evict the oldest file once we know this upload will
  // actually succeed, so a network failure here can't destroy an existing
  // file for nothing.
  const vectors = await embedBatched(chunks);

  if ((await countFiles(scope)) >= MAX_FILES_PER_SCOPE) {
    const oldest = await oldestFile(scope);
    if (oldest) await dbDeleteFile(oldest.id);
  }

  const now = Date.now();
  const fileId = uuid();
  const records = chunks
    .map((chunkValue, i) => {
      const embedding = vectors[i];
      if (!embedding) return null;
      const { q } = quantize(normalize(Float32Array.from(embedding)));
      return {
        id: `${fileId}_${i}`,
        fileId,
        scope,
        text: chunkValue,
        vector: int8ToBase64(q),
        tokens: tokenize(chunkValue),
        enabled: true,
        createdAt: now,
      };
    })
    .filter(Boolean);
  if (records.length === 0) {
    throw new Error(tx("chat:memory.errors.embedFailed", "Could not embed that file's content."));
  }

  await putFileChunks(records);
  const file = {
    id: fileId,
    scope,
    name: fileBlob.name,
    mimeType: fileBlob.type || "",
    size: fileBlob.size,
    chunkCount: records.length,
    enabled: true,
    createdAt: now,
  };
  await putFile(file);
  return { file, truncated };
}

export async function removeFile(id) {
  try {
    await dbDeleteFile(id);
  } catch (e) {
    console.error("[memory] removeFile", e);
  }
}

export async function setFileEnabled(id, enabled) {
  try {
    await setFileEnabledCascade(id, Boolean(enabled));
  } catch (e) {
    console.error("[memory] setFileEnabled", e);
  }
}

/** Expose the raw db for debugging in the console. */
export { db };
