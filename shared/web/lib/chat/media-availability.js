/**
 * Which generated media could not be loaded.
 * ------------------------------------------------------------------
 * A generated video lives at the provider for a limited time; once it
 * expires, `/api/media/<id>` stops answering and the <video> element
 * fires `error`. The same is true of any image whose source will not
 * load. AssistantImage / AssistantVideo already knew this — they swap in
 * a "no longer available" notice — but they knew it PRIVATELY, in their
 * own component state.
 *
 * ⚠️ THE ACTION ROW IS A SIBLING, WHICH IS THE WHOLE REASON THIS EXISTS.
 * MediaResultActions renders from a different branch of the message, so
 * it went on offering Download, Share and Share to Community over a
 * notice saying the video was gone — three buttons that fetch the same
 * bytes the player just failed to fetch. There is no shared owner
 * between the two to thread a prop through, so the fact is published
 * here instead: the same useSyncExternalStore pattern as
 * composer-expand-store and model-store.
 *
 * Keyed by SOURCE URL, not by message: the url is unique per generation
 * (/api/media/<id>, or a data: URL), so two messages cannot collide, and
 * the same media shown twice is correctly unavailable in both places.
 *
 * Per-tab and lost on reload, deliberately — nothing needs persisting.
 * A reload re-renders the element, the fetch fails again, and the fact
 * re-establishes itself before the row is interactive.
 */

"use client";

import { useSyncExternalStore } from "react";

const unavailable = new Set();
const listeners = new Set();

const subscribe = (listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** Record that this source failed to load. Called from `onError`. */
export function markMediaUnavailable(src) {
  if (typeof src !== "string" || !src || unavailable.has(src)) return;
  unavailable.add(src);
  listeners.forEach((l) => l());
}

/**
 * Has this source failed to load?
 *
 * ⚠️ THE SERVER SNAPSHOT IS ALWAYS `false`, AND MUST BE. A load failure
 * is a client-only event that happens after mount, so the server has no
 * way to know one and claiming otherwise would make the two render
 * passes disagree — a hydration mismatch on every restored conversation
 * that contains media.
 *
 * @param {string|null|undefined} src
 */
export function useMediaUnavailable(src) {
  return useSyncExternalStore(
    subscribe,
    () => (typeof src === "string" && src ? unavailable.has(src) : false),
    () => false,
  );
}

/** Test-only: forget every recorded failure. */
export function __resetForTests() {
  unavailable.clear();
  listeners.forEach((l) => l());
}
