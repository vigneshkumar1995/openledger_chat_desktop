/**
 * The conversation the composer is currently writing into.
 * ------------------------------------------------------------------
 * ⚠️ A SEAM, NOT A SECOND SOURCE OF TRUTH. ChatScreen owns the
 * conversation and hands it to ChatRuntimeProvider; the composer sits
 * several layers below and has never needed it, because the transport
 * resolved the id itself on every send.
 *
 * A media job does not go through the transport (see media-jobs.js), so
 * it has nowhere to get the id from — and without one the gateway's
 * spend log cannot be tied back to the conversation, and the result has
 * no row to be saved into. ThreadSideEffects, which already holds the
 * conversation, publishes it here; the job reads it at send time.
 */

"use client";

import { useEffect, useRef, useSyncExternalStore } from "react";

let id = null;
const listeners = new Set();
/** @type {((messages: Array) => Promise<string|null>)|null} */
let ensure = null;

export function setActiveConversationId(next) {
  const value = typeof next === "string" && next ? next : null;
  if (value === id) return;
  id = value;
  listeners.forEach((l) => l());
}

/**
 * The active conversation, as state.
 *
 * ⚠️ IT HAD TO BECOME REACTIVE. As a plain getter nothing could
 * re-render when the conversation changed — which is why the pending
 * generations list showed EVERY job regardless of which conversation it
 * belonged to: it had no way to know the answer had changed.
 */
export function useActiveConversationId() {
  return useSyncExternalStore(subscribe, () => id, () => null);
}

const subscribe = (listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export function getActiveConversationId() {
  return id;
}

/**
 * Clear the active id, but only if it is still `owner`'s.
 *
 * ⚠️ COMPARE, THEN CLEAR. Several conversations stay mounted (a running
 * answer keeps its runtime alive in the background — see chat-screen),
 * and only the VISIBLE one publishes. When the view moves, the provider
 * that stopped being visible lets go of its id here — and if the newly
 * visible one already published its own in the same commit, this is a
 * no-op instead of wiping it.
 */
export function releaseActiveConversationId(owner) {
  if (!owner || owner !== id) return;
  setActiveConversationId(null);
}

/**
 * Publish `conversationRef.current.id` as the active conversation while
 * `isVisible`, and let go of it when the provider is hidden or unmounts.
 *
 * ⚠️ ONLY THE VISIBLE PROVIDER PUBLISHES. A conversation still answering
 * in the background stays mounted (chat-screen keeps its runtime alive),
 * and every mounted one used to publish on every render — so a
 * background stream's token ticks reset the id to the HIDDEN chat, and a
 * picture, video or memory summary started on screen was filed under the
 * wrong conversation.
 *
 * Runs on every render on purpose: the conversation is a ref, and a
 * draft's id appears mid-send with no dependency to fire on.
 */
export function usePublishActiveConversation(conversationRef, isVisible) {
  const publishedRef = useRef(null);
  useEffect(() => {
    if (!isVisible) {
      if (publishedRef.current) {
        releaseActiveConversationId(publishedRef.current);
        publishedRef.current = null;
      }
      return;
    }
    const next = conversationRef.current?.id || null;
    publishedRef.current = next;
    setActiveConversationId(next);
  });
  useEffect(
    () => () => {
      if (publishedRef.current) releaseActiveConversationId(publishedRef.current);
    },
    []
  );
}

/**
 * Publish the provider's conversation creator.
 *
 * ⚠️ A MEDIA-ONLY CONVERSATION WOULD OTHERWISE NEVER EXIST. The
 * conversation row is created by the TRANSPORT, on the first send — and
 * a media job does not go through the transport. Measured: three
 * generations completed on screen and nothing was saved at all, because
 * there was no conversation to save into.
 */
export function setConversationEnsurer(fn) {
  ensure = typeof fn === "function" ? fn : null;
}

/** Drop `fn` as the creator — only if it is still the one published. */
export function releaseConversationEnsurer(fn) {
  if (ensure === fn) ensure = null;
}

/** Create the conversation if it does not exist yet, and return its id. */
export async function ensureActiveConversation(messages) {
  if (id) return id;
  if (!ensure) return null;
  try {
    const created = await ensure(messages);
    if (created) id = created;
    return created;
  } catch {
    return null;
  }
}
