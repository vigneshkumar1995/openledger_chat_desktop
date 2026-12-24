/**
 * Glue between the chat runtime and the memory store.
 * ------------------------------------------------------------------
 * Fail-safe (never throw, never block a send for long):
 *   memoriesForSend({ messages, model, recentUserTexts, conversationId })
 *     → { facts, fileChunks, summaries, threadSummary } to inject: facts
 *       about the user, document chunks, recaps of OTHER conversations,
 *       and the running recap of this one.
 *   extractAfterRun({ messages, conversationId, title })
 *     → fire-and-forget: fact extraction (its own cadence) and that
 *       conversation's running summary (its own, separate cadence).
 *   flushPendingExtraction(conversationId)
 *     → fire-and-forget: extract whatever that conversation has not had
 *       extracted yet (a chat the user is leaving).
 *   backfillConversationSummariesForActiveScope()
 *     → fire-and-forget, one-time catch-up for conversations that
 *       predate this feature.
 */

"use client";

import {
  getMemorySettings,
  queryEmbedder,
  retrieveForPrompt,
  noteAssistantReply,
  isExtractionTurn,
  runExtraction,
  runConversationExtraction,
  retrieveConversationSummaries,
  getThreadSummary,
  runConversationSummary,
  backfillConversationSummaries,
} from "./store";
import { getConversation as getChatConversation } from "@/lib/chat/conversation-store-idb";
import { memoryCredential } from "./client";
import { contextFor, shouldInject, shouldExtract, scopeFor } from "./policy";
import { isE2eeConversation, markE2eeConversation, modelIdsOf } from "./e2ee-guard";
import { answeredByUnfilteredModel } from "./helper-model";

/** The send path marks a conversation the moment an E2EE message goes out in it. */
export { markE2eeConversation } from "./e2ee-guard";

const RETRIEVE_TIMEOUT_MS = 4000;

/**
 * extractAfterRun is fire-and-forget from its caller (ThreadSideEffects
 * calls it without awaiting, right after a reply finishes) — but the
 * VERY NEXT send's memoriesForSend has no other way to know a fact from
 * the turn that just finished is still being written. Without this, a
 * fact stated in turn N is reliably missing from turn N+1's retrieval
 * (it's an LLM call + an embedding call away from landing) and only
 * shows up from N+2 onward. Tracked per scope, not globally, so one
 * account's in-flight extraction never makes another account's send
 * wait.
 */
const inFlightExtraction = new Map();

/** `promise`, or `fallback` once `ms` pass, whichever is first. */
function settleWithin(promise, ms, fallback) {
  let timer;
  return Promise.race([
    promise,
    new Promise((resolve) => {
      timer = setTimeout(() => resolve(fallback), ms);
    }),
  ]).finally(() => clearTimeout(timer));
}

/** A pass running longer than this is treated as hung and no longer waited for. */
const IN_FLIGHT_STALE_MS = 20000;

function trackInFlight(scope, work) {
  const pending = inFlightExtraction.get(scope) ?? new Map();
  pending.set(work, Date.now());
  inFlightExtraction.set(scope, pending);
  work
    .finally(() => {
      pending.delete(work);
      if (pending.size === 0 && inFlightExtraction.get(scope) === pending) inFlightExtraction.delete(scope);
    })
    .catch(() => {});
}

/** Bounded wait for this scope's in-flight extractions, if any. Never
 *  throws and never waits past timeoutMs — a slow or failed background
 *  pass must degrade to "retrieve whatever already exists", not stall
 *  or break the send. */
async function awaitInFlightExtraction(scope, timeoutMs) {
  const now = Date.now();
  const fresh = [...(inFlightExtraction.get(scope) ?? new Map())]
    .filter(([, startedAt]) => now - startedAt < IN_FLIGHT_STALE_MS)
    .map(([work]) => work);
  if (fresh.length === 0) return;
  await settleWithin(Promise.allSettled(fresh), timeoutMs);
}

/** One background pass per conversation at a time, so a flush racing a
 *  reply's extraction reads the checkpoint the first one wrote. */
const conversationQueue = new Map();

function serialized(conversationId, task) {
  const previous = conversationQueue.get(conversationId) ?? Promise.resolve();
  const next = settleWithin(previous, IN_FLIGHT_STALE_MS)
    .catch(() => {})
    .then(task);
  conversationQueue.set(conversationId, next);
  next
    .finally(() => {
      if (conversationQueue.get(conversationId) === next) conversationQueue.delete(conversationId);
    })
    .catch(() => {});
  return next;
}

/** How long memoriesForSend will wait for a just-finished turn's
 *  extraction to land before giving up and retrieving as-is. */
const EXTRACTION_SYNC_WAIT_MS = 2500;

/**
 * Memory belongs to an account, so a send with no account does not get
 * one — not even a read.
 *
 * ⚠️ THE POLICY GATES NEVER ASKED THIS. shouldInject/shouldExtract
 * weigh the toggles, the model's privacy tags and temporary chats, and
 * both toggles DEFAULT TO ON — so before this check every signed-out
 * send ran the full retrieval path and called POST /api/memory/embed
 * with no key of its own. That is a request a logged-out visitor cannot
 * be billed or attributed for, and on a deployment whose server key has
 * embeddings access it would have quietly succeeded on the platform's
 * credential rather than failing loudly as it does locally.
 *
 * ⚠️ IT GUARDS THE WHOLE FUNCTION, NOT JUST THE FETCH. Returning
 * early here also skips reading the local memory store, which matters:
 * scopeFor() (policy.js) now resolves a real per-account scope
 * ("u_<id>"), but that is still one IndexedDB per BROWSER PROFILE, and a
 * signed-out visitor has no account scope to resolve at all - without
 * this gate they would hit scopeFor()'s null-wait path (or, before that
 * existed, whatever the last resolved scope happened to be).
 */
function signedIn() {
  return Boolean(memoryCredential());
}

/** Also used by lib/e2ee/session.js — the last user message needs the
 *  same extraction there (encrypt exactly what would otherwise be sent
 *  as plaintext), not a second implementation of it. */
export function lastUserText(messages) {
  if (!Array.isArray(messages)) return "";
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m?.role !== "user") continue;
    const parts = m.parts || m.content || [];
    if (typeof parts === "string") return parts;
    return parts
      .filter((p) => p?.type === "text" || typeof p?.text === "string")
      .map((p) => p.text || "")
      .join("")
      .trim();
  }
  return "";
}

/** ThreadMessage[] / UIMessage[] / stored history -> [{ role, text }] oldest→newest. */
function toRoleText(messages) {
  if (!Array.isArray(messages)) return [];
  return messages
    .map((m) => {
      const parts = m.parts || m.content || m.text || [];
      const text =
        typeof parts === "string"
          ? parts
          : parts
              .filter((p) => p?.type === "text" || typeof p?.text === "string")
              .map((p) => p.text || "")
              .join("");
      return { role: m.role, text: (text || "").trim() };
    })
    .filter((m) => m.text);
}

const EMPTY_MEMORIES = Object.freeze({ facts: [], fileChunks: [], summaries: [], threadSummary: null });

const RECENT_USER_TEXTS = 3;

/** The last few user turns, so a follow-up ("ok and for dinner?") still
 *  retrieves what the turns before it were about. */
function retrievalQuery(recentUserTexts, messages) {
  const recent = Array.isArray(recentUserTexts)
    ? recentUserTexts.filter((t) => typeof t === "string" && t.trim()).slice(-RECENT_USER_TEXTS)
    : [];
  return recent.length ? recent.join("\n") : lastUserText(messages);
}


/**
 * @param {{ messages: any[], model: object|null, isTemporary?: boolean,
 *           recentUserTexts?: string[], conversationId?: string|null }} args
 *   recentUserTexts: up to the last 3 user message texts, newest last.
 * @returns {Promise<{facts: string[], fileChunks: string[], summaries: string[],
 *           threadSummary: string|null}>}
 */
export async function memoriesForSend({
  messages,
  model,
  isTemporary = false,
  recentUserTexts,
  conversationId = null,
}) {
  try {
    if (!signedIn()) return EMPTY_MEMORIES;

    /**
     * Scope before settings: an unresolved scope would read the legacy
     * settings row, which says "off" for anyone who answered after
     * settings went per-account. Short timeout because this sits directly
     * in front of sending a message; skipping memory for one turn is the
     * cheaper failure than stalling the chat.
     */
    const scope = await scopeFor({ timeoutMs: 1500 });
    if (!scope) return EMPTY_MEMORIES;
    const settings = await getMemorySettings({ scope });
    if (!settings) return EMPTY_MEMORIES;
    const ctx = contextFor({ model, settings, isTemporary });
    if (!shouldInject(ctx)) return EMPTY_MEMORIES;

    await awaitInFlightExtraction(scope, EXTRACTION_SYNC_WAIT_MS);

    const query = retrievalQuery(recentUserTexts, messages);
    const embed = queryEmbedder(query);
    const [pool, summaries, threadSummary] = await Promise.all([
      settleWithin(retrieveForPrompt(scope, query, { embed }), RETRIEVE_TIMEOUT_MS, null),
      settleWithin(
        retrieveConversationSummaries(scope, query, { excludeId: conversationId, embed }),
        RETRIEVE_TIMEOUT_MS,
        [],
      ),
      settleWithin(getThreadSummary(scope, conversationId), RETRIEVE_TIMEOUT_MS, null),
    ]);
    return {
      facts: Array.isArray(pool?.facts) ? pool.facts : [],
      fileChunks: Array.isArray(pool?.fileChunks) ? pool.fileChunks : [],
      summaries: Array.isArray(summaries) ? summaries : [],
      threadSummary: typeof threadSummary === "string" ? threadSummary : null,
    };
  } catch (e) {
    console.error("[memory] memoriesForSend", e);
    return EMPTY_MEMORIES;
  }
}

/** The chat's model catalogue (for the Unfiltered tag); none when it can't be read, so ids alone decide. */
async function liveCatalog() {
  try {
    return (await import("@/lib/chat/model-store")).modelStore.getCatalog();
  } catch {
    return [];
  }
}

/**
 * Call once when a run finishes. Extracts facts once the conversation has
 * EXTRACT_EVERY_N_REPLIES user turns past its checkpoint (no conversation
 * id: the account-wide reply counter); separately, keeps that
 * conversation's own running summary up to date (its own cadence, gated
 * by the same toggles - see runConversationSummary). Fire-and-forget.
 *
 * ⚠️ NOTHING FROM AN E2EE CONVERSATION. `modelId` is the model the run
 * used; with it, the conversation's mark and the answers' recorded models
 * decide (lib/memory/e2ee-guard.js). An E2EE conversation is never sent to
 * extraction or a summary, and its old summary is dropped.
 *
 * Nothing from a conversation answered by an Unfiltered model either: its
 * facts would be injected into ordinary chats.
 * @param {{ messages: any[], conversationId?: string|null, title?: string,
 *           isTemporary?: boolean, modelId?: string|null, catalog?: any[] }} args
 */
export async function extractAfterRun({
  messages,
  conversationId = null,
  title = "",
  isTemporary = false,
  modelId = null,
  catalog,
}) {
  try {
    if (isE2eeConversation({ conversationId, messages, modelId })) {
      if (conversationId) {
        markE2eeConversation(conversationId);
        await runConversationSummary(null, conversationId, title, [], { e2ee: true });
      }
      return;
    }
    if (!signedIn()) return;
    const scope = await scopeFor({});
    if (!scope) return;
    const settings = await getMemorySettings({ scope });
    if (!settings) return;
    const ctx = contextFor({ model: null, settings, isTemporary });
    if (!shouldExtract(ctx)) return;

    const modelIds = modelIdsOf(messages);
    if (answeredByUnfilteredModel([...modelIds, modelId], catalog ?? (await liveCatalog()))) return;
    const roleText = toRoleText(messages);

    // Tracked so the very next send's memoriesForSend can wait (briefly,
    // bounded) for this to land instead of missing it by one turn — see
    // inFlightExtraction above.
    const work = conversationId
      ? serialized(conversationId, async () => {
          await runConversationExtraction(scope, conversationId, roleText, { modelIds });
          await runConversationSummary(scope, conversationId, title, roleText, { modelIds });
        })
      : (async () => {
          const count = await noteAssistantReply();
          if (isExtractionTurn(count)) await runExtraction(scope, roleText, { modelIds });
        })();
    trackInFlight(scope, work);
    await work;
  } catch (e) {
    console.error("[memory] extractAfterRun", e);
  }
}

/**
 * Extract every user turn of `conversationId` that no extraction has read
 * yet, however few. For a chat the user is leaving (switch, pagehide), so
 * a short chat's facts are not lost to the cadence. Idempotent, never
 * throws, safe to fire and forget. Reads the stored history unless the
 * live thread is passed in.
 * @param {string} conversationId
 * @param {{ messages?: any[], isTemporary?: boolean }} [opts]
 */
export async function flushPendingExtraction(conversationId, { messages, isTemporary = false, catalog } = {}) {
  try {
    if (!conversationId || !signedIn()) return;
    const scope = await scopeFor({});
    if (!scope) return;
    const settings = await getMemorySettings({ scope });
    if (!settings || !shouldExtract(contextFor({ model: null, settings, isTemporary }))) return;

    const work = serialized(conversationId, async () => {
      const stored = messages ? null : await getChatConversation(scope, conversationId);
      const thread = messages ?? stored?.messages ?? [];
      if (isE2eeConversation({ conversationId, messages: thread, conversationModelId: stored?.model?.id })) return;
      const modelIds = modelIdsOf(thread);
      if (answeredByUnfilteredModel([...modelIds, stored?.model?.id], catalog ?? (await liveCatalog()))) return;
      await runConversationExtraction(scope, conversationId, toRoleText(thread), {
        force: true,
        modelIds,
      });
    });
    trackInFlight(scope, work);
    await work;
  } catch (e) {
    console.error("[memory] flushPendingExtraction", e);
  }
}

/**
 * One-time catch-up pass for conversations that already existed before
 * this feature shipped. Fire-and-forget, safe to call on every mount - it
 * no-ops once settings.conversationBackfillDone is true.
 * @param {{ isTemporary?: boolean }} [args]
 */
export async function backfillConversationSummariesForActiveScope({ isTemporary = false } = {}) {
  try {
    if (!signedIn()) return;
    const scope = await scopeFor({});
    if (!scope) return;
    const settings = await getMemorySettings({ scope });
    if (!settings) return;
    const ctx = contextFor({ model: null, settings, isTemporary });
    if (!shouldExtract(ctx)) return;

    await backfillConversationSummaries(scope);
  } catch (e) {
    console.error("[memory] backfillConversationSummariesForActiveScope", e);
  }
}
