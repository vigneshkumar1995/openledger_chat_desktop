"use client";

/**
 * "This is taking a while" — WITHOUT touching the request.
 * ------------------------------------------------------------------
 * Nothing in here aborts, cancels or times out anything. It watches
 * clocks and answers one question: has an in-flight request said
 * nothing for three minutes? The request itself keeps running either
 * way, and the only consequence of this file is a sentence on screen.
 *
 * ⚠️ SILENCE, NOT ELAPSED TIME, AND THE DIFFERENCE IS THE WHOLE POINT.
 * Measuring from the send would put "taking longer than expected" on
 * screen while text is visibly streaming into the thread — a long
 * answer is not a stuck one. Every flow calls touchSlowResponse() on
 * each sign of life (a stream chunk, a Compare delta, a media-job
 * patch), so the clock restarts whenever something arrives and only
 * genuine quiet reaches the threshold.
 *
 * ⚠️ ONE SWEEP, NOT A TIMER PER CHUNK. The obvious implementation
 * restarts a setTimeout on every token, which at streaming rates is
 * thousands of timer allocations per answer. Recording a timestamp is
 * a Map write; a single 5s interval does the comparing, and it only
 * runs while something is actually being watched.
 *
 * ⚠️ IT UN-SETS ITSELF. If a quiet request starts producing again the
 * key leaves the slow set and the message disappears, which is what
 * "remove the informational message once the response is received"
 * asks for — and also covers the case where it merely resumes.
 */

import { useSyncExternalStore } from "react";
import { msg } from "@/lib/i18n/msg";

/** Quiet for this long and we say so. Not a deadline — nothing ends. */
export const SLOW_RESPONSE_MS = 180_000;

/** The sentence, exactly as specified. */
export const SLOW_RESPONSE_MESSAGE_MSG = msg(
  "chat:notices.slowResponse",
  "This response is taking longer than expected. Please hold on while we wait for the response.",
);
/* The English; render with tm(t, SLOW_RESPONSE_MESSAGE_MSG). */
export const SLOW_RESPONSE_MESSAGE = SLOW_RESPONSE_MESSAGE_MSG.defaultValue;

/* How often the sweep looks. Coarse on purpose: this decides when a
   sentence appears, so a few seconds either side of three minutes is
   immaterial, and the interval is idle whenever nothing is in flight. */
const TICK_MS = 5000;

/** key -> ms at the last sign of life. */
const lastSeen = new Map();
/** keys that have been quiet past the threshold. */
const slow = new Set();
const listeners = new Set();
let ticker = null;

function emit() {
  for (const listener of listeners) listener();
}

function stopTicker() {
  if (!ticker) return;
  clearInterval(ticker);
  ticker = null;
}

function sweep() {
  const now = Date.now();
  let changed = false;
  for (const [key, at] of lastSeen) {
    const quiet = now - at >= SLOW_RESPONSE_MS;
    if (quiet && !slow.has(key)) {
      slow.add(key);
      changed = true;
    } else if (!quiet && slow.has(key)) {
      slow.delete(key);
      changed = true;
    }
  }
  if (lastSeen.size === 0) stopTicker();
  if (changed) emit();
}

/**
 * A sign of life on this request: starts the watch, or restarts its
 * clock. Safe to call on every chunk.
 *
 * @param {string} key anything stable for one request — a conversation
 *   id, a Compare run id, a media-job id.
 */
export function touchSlowResponse(key) {
  if (!key || typeof window === "undefined") return;
  lastSeen.set(key, Date.now());
  // Producing again: the message goes away immediately rather than at
  // the next sweep.
  if (slow.delete(key)) emit();
  if (!ticker) ticker = setInterval(sweep, TICK_MS);
}

/**
 * The request is over — finished, failed or cancelled. Stops the watch
 * and clears the message.
 */
export function endSlowResponse(key) {
  if (!key) return;
  lastSeen.delete(key);
  const changed = slow.delete(key);
  if (lastSeen.size === 0) stopTicker();
  if (changed) emit();
}

function subscribe(onStoreChange) {
  listeners.add(onStoreChange);
  return () => listeners.delete(onStoreChange);
}

/**
 * The same read the hook performs, without React.
 *
 * Exported so the behaviour can be asserted directly: three minutes is
 * too long to sit through in a browser for every case, and what matters
 * is WHEN the clock restarts.
 *
 * @param {string} [key] one request, or omit for "anything is quiet".
 */
export function isSlowResponse(key) {
  return key ? slow.has(key) : slow.size > 0;
}

/**
 * @param {string} [key] one request, or omit for "anything is quiet".
 * @returns {boolean}
 *
 * The snapshot is a BOOLEAN: useSyncExternalStore compares by identity,
 * and a fresh object every call re-renders forever.
 */
export function useSlowResponse(key) {
  return useSyncExternalStore(subscribe, () => isSlowResponse(key), () => false);
}
