/**
 * Which conversations Memory must never read: any that used an E2EE model.
 * ------------------------------------------------------------------
 * ⚠️ E2EE TEXT NEVER GOES TO THE MEMORY PIPELINE. Extraction, summaries
 * and embeddings all post plain text to our own server and an ordinary
 * gateway model — exactly the parties an E2EE chat promises to keep out.
 * The send path already skipped memory for an E2EE model; the WRITE side
 * (extractAfterRun, the summary, the one-time backfill) did not, so an
 * E2EE chat's plaintext and decrypted replies were summarised and kept.
 *
 * A conversation counts as E2EE when ANY of these say so:
 *   - it was marked here when an E2EE message was sent in it (kept in
 *     localStorage, so it holds across reloads);
 *   - the model it was created with, or any answer's recorded model, is
 *     an E2EE model (the decrypting stream records the model on the
 *     answer, see lib/e2ee/response-transform.js);
 *   - the caller says the current model is E2EE.
 * Once E2EE, always E2EE: switching model later doesn't make the earlier
 * turns safe to summarise.
 */

import { isE2eeModel } from "@/lib/e2ee/constants";

const STORAGE_KEY = "memory.e2eeConversations.v1";
const MAX_IDS = 2000;

let cache = null;

function load() {
  if (cache) return cache;
  cache = new Set();
  try {
    const raw = globalThis.localStorage?.getItem(STORAGE_KEY);
    const list = raw ? JSON.parse(raw) : [];
    if (Array.isArray(list)) for (const id of list) if (typeof id === "string") cache.add(id);
  } catch {
    /* unreadable storage: start empty (the per-message checks still apply) */
  }
  return cache;
}

function save() {
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify([...load()].slice(-MAX_IDS)));
  } catch {
    /* storage full or blocked: the in-memory set still holds for this tab */
  }
}

/** Remember that `conversationId` carried E2EE content. */
export function markE2eeConversation(conversationId) {
  if (typeof conversationId !== "string" || !conversationId) return;
  const set = load();
  if (set.has(conversationId)) return;
  set.add(conversationId);
  save();
}

export function isMarkedE2eeConversation(conversationId) {
  return typeof conversationId === "string" && load().has(conversationId);
}

/**
 * Live message ids sent with an E2EE model in this tab.
 *
 * A user turn records no model, so without this a prompt typed into an
 * E2EE chat looks like any other once the model is switched. In memory
 * only: the id is what the live thread knows the message by, and the
 * stored copy carries the flag itself (`e2ee: true`, written by the
 * conversation store and read back as metadata.custom.e2ee).
 */
const e2eeMessageIds = new Set();

export function markE2eeMessage(messageId) {
  if (typeof messageId === "string" && messageId) e2eeMessageIds.add(messageId);
}

/** Was this message sent E2EE: marked this session, or flagged in its metadata. */
export function isE2eeMessage(m) {
  if (m?.metadata?.custom?.e2ee === true || m?.e2ee === true) return true;
  return typeof m?.id === "string" && e2eeMessageIds.has(m.id);
}

/** The model id a live (assistant-ui) or stored message records, if any. */
function modelIdOf(m) {
  return m?.model?.id || m?.metadata?.custom?.model?.id || null;
}

/** True when any message in the list was answered by an E2EE model. */
export function messagesUseE2ee(messages) {
  return (Array.isArray(messages) ? messages : []).some((m) => {
    const id = modelIdOf(m);
    return Boolean(id) && isE2eeModel(id);
  });
}

/**
 * True when Memory must leave this conversation alone.
 * @param {{conversationId?: string|null, messages?: any[], modelId?: string|null, conversationModelId?: string|null}} p
 */
export function isE2eeConversation({ conversationId = null, messages = [], modelId = null, conversationModelId = null } = {}) {
  if (modelId && isE2eeModel(modelId)) return true;
  if (conversationModelId && isE2eeModel(conversationModelId)) return true;
  if (isMarkedE2eeConversation(conversationId)) return true;
  return messagesUseE2ee(messages);
}

/** The model ids a list of messages records (sent with memory requests so the server can refuse E2EE ones too). */
export function modelIdsOf(messages) {
  const ids = new Set();
  for (const m of Array.isArray(messages) ? messages : []) {
    const id = modelIdOf(m);
    if (typeof id === "string" && id) ids.add(id);
  }
  return [...ids].slice(0, 20);
}

export function __resetE2eeGuardForTests() {
  cache = null;
  e2eeMessageIds.clear();
  try {
    globalThis.localStorage?.removeItem(STORAGE_KEY);
  } catch {
    /* ignore */
  }
}
