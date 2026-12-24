"use client";

/**
 * "This conversation is too big to send" — the chat memory limit.
 * ------------------------------------------------------------------
 * Every turn re-sends the whole conversation, and generated pictures
 * ride along inside it, so a long image-heavy chat eventually produces
 * a request body the edge in front of this application will not accept.
 * It answers 413 with its own HTML page, and from that moment EVERY
 * send in that conversation fails the same way: the body only grows.
 *
 * ⚠️ IT IS A PROPERTY OF THE CONVERSATION, NOT OF A TURN, which is why
 * it lives in a store rather than in the failed message. The failed
 * turn says what went wrong where it happened; this is what keeps the
 * composer from offering a send that cannot succeed, and what puts the
 * way out (a new conversation) in front of the reader.
 *
 * ⚠️ KEYED BY CONVERSATION, AND THAT IS THE WHOLE POINT. The guest cap
 * this is modelled on is a property of the SESSION — one flag, true
 * everywhere. This one must not be: the reader's other conversations
 * are short and perfectly sendable, and locking them would turn one
 * oversized chat into an unusable application.
 *
 * ⚠️ WHY THE EDGE'S 413 AND NOT A MODEL'S CONTEXT ERROR. A model that
 * runs out of context answers through the gateway, and that failure is
 * already classified into a sentence by lib/chat/provider-error.js.
 * This is the hop BEFORE our server: nothing of ours runs, so nothing
 * of ours can classify it. The client is the only place left.
 */

import { useSyncExternalStore } from "react";
import { msg } from "@/lib/i18n/msg";

/**
 * The sentence, exactly as specified. One constant because four places
 * must agree about it: the chat transport, the media-job runner,
 * Compare's runner, and the notice above each composer.
 *
 * ⚠️ "chat memory limit" IS THE READER'S WORD FOR IT, NOT OURS. The
 * mechanism is a request-body size limit at the edge, which is true and
 * useless — there is no setting a reader can change and no file they
 * can make smaller. What they can do is start a new conversation, so
 * that is what the sentence says.
 */
export const CONTEXT_LIMIT_MESSAGE_MSG = msg(
  "chat:notices.contextLimit",
  "You’ve reached the chat memory limit. Start a new conversation to continue.",
);
/* The English, unchanged: it is also a Response body / thrown error and
   is compared as-is. Render the notice with tm(t, CONTEXT_LIMIT_MESSAGE_MSG). */
export const CONTEXT_LIMIT_MESSAGE = CONTEXT_LIMIT_MESSAGE_MSG.defaultValue;

/**
 * Per TAB, and persisted for the life of it.
 *
 * ⚠️ sessionStorage, NOT localStorage, AND NOT MEMORY ALONE. In memory
 * the lock dies on reload and the reader is handed a live-looking
 * composer in a conversation that cannot accept anything — they learn
 * by losing another message. In localStorage it would outlive the
 * problem: a conversation trimmed or re-opened months later would still
 * be refused by a flag nothing ever clears. sessionStorage is the only
 * one whose lifetime matches the claim being made.
 */
const KEY = "openchat:context_limit";

/** @type {Set<string>} */
let locked = new Set();
let loaded = false;
const listeners = new Set();

/**
 * ⚠️ READ LAZILY, NOT AT IMPORT. This module is imported by components
 * that render on the server, where `sessionStorage` does not exist —
 * touching it at module scope would throw during SSR.
 */
function load() {
  if (loaded || typeof window === "undefined") return;
  loaded = true;
  try {
    const raw = sessionStorage.getItem(KEY);
    const ids = raw ? JSON.parse(raw) : null;
    if (Array.isArray(ids)) locked = new Set(ids.filter((id) => typeof id === "string"));
  } catch {
    /* unreadable or unavailable — an empty set is the safe start: the
       next oversized send re-locks it immediately. */
  }
}

function save() {
  if (typeof window === "undefined") return;
  try {
    sessionStorage.setItem(KEY, JSON.stringify([...locked]));
  } catch {
    /* storage full or blocked (private windows). The in-memory set
       still holds for this page's life, which is the part that stops
       the reader sending into a wall. */
  }
}

function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * Has this conversation hit the limit?
 *
 * ⚠️ A BOOLEAN, DELIBERATELY. useSyncExternalStore compares snapshots
 * by identity, so a getSnapshot that builds an object re-renders for
 * ever and one that mutates a shared object never re-renders at all —
 * both silent, and both have been paid for in this codebase already
 * (see lib/chat/guest-limit-store.js). A primitive cannot do either.
 */
export function useContextLimit(conversationId) {
  const id = typeof conversationId === "string" ? conversationId : "";
  return useSyncExternalStore(
    subscribe,
    () => {
      load();
      return id ? locked.has(id) : false;
    },
    /* Never locked on the server: the refusal is discovered in the
       browser, and sessionStorage is not readable here. */
    () => false,
  );
}

/**
 * The same question outside React — send handlers run in event
 * callbacks, where a hook result is a render ago.
 */
export function isContextLimited(conversationId) {
  if (typeof conversationId !== "string" || !conversationId) return false;
  load();
  return locked.has(conversationId);
}

/**
 * This conversation can no longer be sent to.
 *
 * ⚠️ A MISSING ID IS NOT AN ERROR, AND MUST NOT BE TREATED AS ONE. A
 * draft has no conversation id until its first send is persisted, so
 * there is nothing to key a lock to. That case is theoretical — a
 * draft's body is one message — and the caller still replaces the
 * message, so the reader is told what happened either way.
 */
export function markContextLimit(conversationId) {
  if (typeof conversationId !== "string" || !conversationId) return false;
  load();
  if (locked.has(conversationId)) return true;
  locked.add(conversationId);
  save();
  for (const listener of listeners) listener();
  return true;
}

/** Test seam. */
export const contextLimitTestApi = {
  read: () => [...locked],
  reset: () => {
    locked = new Set();
    loaded = false;
    try {
      if (typeof window !== "undefined") sessionStorage.removeItem(KEY);
    } catch {
      /* nothing to do */
    }
    for (const listener of listeners) listener();
  },
};
