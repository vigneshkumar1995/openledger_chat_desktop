"use client";

/**
 * "Earlier encrypted messages aren't shared with this model."
 * ------------------------------------------------------------------
 * Shown in a conversation the FIRST time a send to a normal model had to
 * leave its earlier E2EE turns out (lib/e2ee/redact-history.js), so the
 * reader knows why the model doesn't remember them.
 *
 * Keyed by conversation. "Already told" is kept in localStorage so the
 * line is not repeated on every later send or reload; the line itself
 * stays up for this page's life until dismissed.
 *
 * ⚠️ A BOOLEAN SNAPSHOT, for the reason context-limit-store.js gives:
 * useSyncExternalStore compares by identity.
 */

import { useSyncExternalStore } from "react";
import { msg } from "@/lib/i18n/msg";

export const E2EE_REDACTION_NOTICE_MSG = msg(
  "chat:notices.e2eeRedaction",
  "Earlier encrypted messages aren't shared with this model.",
);
/* The English; render with tm(t, E2EE_REDACTION_NOTICE_MSG). */
export const E2EE_REDACTION_NOTICE = E2EE_REDACTION_NOTICE_MSG.defaultValue;

const KEY = "chat.e2eeRedactionNoticed.v1";
const MAX_IDS = 2000;

let told = null; // Set<string>, loaded lazily (no storage during SSR)
const showing = new Set();
const listeners = new Set();

function load() {
  if (told) return told;
  told = new Set();
  try {
    const raw = globalThis.localStorage?.getItem(KEY);
    const ids = raw ? JSON.parse(raw) : [];
    if (Array.isArray(ids)) for (const id of ids) if (typeof id === "string") told.add(id);
  } catch {
    /* unreadable: start empty — the worst case is the line shows once more */
  }
  return told;
}

function save() {
  try {
    globalThis.localStorage?.setItem(KEY, JSON.stringify([...load()].slice(-MAX_IDS)));
  } catch {
    /* storage blocked: the in-memory set still holds for this tab */
  }
}

const emit = () => {
  for (const l of listeners) l();
};

function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** A send in `conversationId` left earlier E2EE turns out: show the line, once per conversation. */
export function noteE2eeRedaction(conversationId) {
  if (typeof conversationId !== "string" || !conversationId) return false;
  const set = load();
  if (set.has(conversationId)) return false;
  set.add(conversationId);
  save();
  showing.add(conversationId);
  emit();
  return true;
}

export function dismissE2eeRedactionNotice(conversationId) {
  if (showing.delete(conversationId)) emit();
}

export function useE2eeRedactionNotice(conversationId) {
  const id = typeof conversationId === "string" ? conversationId : "";
  return useSyncExternalStore(
    subscribe,
    () => (id ? showing.has(id) : false),
    () => false,
  );
}

/** Test seam. */
export const e2eeRedactionNoticeTestApi = {
  isShowing: (id) => showing.has(id),
  reset: () => {
    told = null;
    showing.clear();
    try {
      globalThis.localStorage?.removeItem(KEY);
    } catch {
      /* nothing to do */
    }
    emit();
  },
};
