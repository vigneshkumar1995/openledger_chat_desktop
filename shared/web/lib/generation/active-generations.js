/**
 * What is generating on screen right now, for the leave warning
 * (components/generation/leave-warning.jsx).
 * ------------------------------------------------------------------
 * Each surface REPORTS here; nothing here starts, stops or bills
 * anything. Quick Chat, Agentic Chat and every Tools run each hold their
 * own running state already. This module only collects "is something
 * generating, and what kind" in one place, so there is one warning and
 * one rule for when it shows, never one per surface.
 *
 * WHEN IT ASKS (changed 2026-12-11, user's brief):
 *  - tab close / refresh: the browser's own generic "Leave site?" dialog
 *    (browsers allow no custom popup there), for ANY generation;
 *  - Log out: our popup, for ANY generation;
 *  - in-app navigation: our popup ONLY for a generation reported with
 *    `holdsNavigation` — Tools workspaces, whose results live on screen
 *    and are lost when it unmounts. Quick Chat, Agentic Chat and Compare
 *    keep generating in the background, so moving between pages is free.
 * The dialogs live in components/generation/leave-warning.jsx.
 *
 * ⚠️ CHAT GENERATIONS ARE REPORTED BY THEIR RUN STORES, NOT THEIR SCREENS.
 * A screen-scoped report cleared itself on unmount, so after leaving a
 * chat mid-answer a tab close or Log out was no longer warned about. See
 * lib/chat/use-quick-chat-generation.js, lib/council/run-registry.js and
 * lib/agentic-v2/background-runs.js.
 *
 * Kinds are "text" | "image" | "video"; anything else (audio, documents)
 * is shown with the text wording.
 */

import { useEffect, useId, useSyncExternalStore } from "react";

export const GENERATION_KINDS = ["text", "image", "video"];

/** id -> { kind, at, holds } */
const active = new Map();
const listeners = new Set();
let seq = 0;
/** The snapshots are cached so useSyncExternalStore sees the same object until something changes. */
let snapshot = null;
let navSnapshot = null;

const normaliseKind = (kind) => (GENERATION_KINDS.includes(kind) ? kind : "text");

function emit() {
  snapshot = computeCurrent(() => true);
  navSnapshot = computeCurrent((entry) => entry.holds);
  for (const fn of [...listeners]) {
    try {
      fn();
    } catch {
      /* one bad listener must not stop the others */
    }
  }
}

function computeCurrent(include) {
  let latest = null;
  let count = 0;
  for (const entry of active.values()) {
    if (!include(entry)) continue;
    count += 1;
    if (!latest || entry.at > latest.at) latest = entry;
  }
  return latest ? { kind: latest.kind, count } : null;
}

/**
 * Report (kind) or clear (null) one generation. Re-reporting the same id
 * with the same kind is a no-op, so an effect may call it freely.
 *
 * @param {{holdsNavigation?: boolean}} [opts] true when leaving the page
 *   loses the result (Tools): in-app navigation then asks too.
 */
export function setGeneration(id, kind, { holdsNavigation = false } = {}) {
  if (!id) return;
  if (kind == null) {
    if (active.delete(id)) emit();
    return;
  }
  const k = normaliseKind(kind);
  const holds = Boolean(holdsNavigation);
  const prev = active.get(id);
  if (prev && prev.kind === k && prev.holds === holds) return;
  // A kind change (text → image mid-run) keeps its start time.
  active.set(id, { kind: k, at: prev ? prev.at : ++seq, holds });
  emit();
}

/** The generation to warn about on tab close, refresh or Log out: the most recently started one, or null. */
export function currentGeneration() {
  return snapshot;
}

/** The generation in-app navigation must ask about (one that holds navigation), or null. */
export function navigationGeneration() {
  return navSnapshot;
}

export function subscribeGenerations(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** React: re-renders when the warning-worthy generation changes. */
export function useCurrentGeneration() {
  return useSyncExternalStore(subscribeGenerations, currentGeneration, () => null);
}

/**
 * React: report this component's generation while `running` is true.
 * Clears itself on unmount, so a screen that is left never leaves a
 * stale entry behind — right for a screen whose run dies with it
 * (Tools), wrong for a chat whose run carries on (see the header).
 */
export function useReportGeneration(running, kind, { holdsNavigation = false } = {}) {
  const id = useId();
  useEffect(() => {
    setGeneration(id, running ? kind : null, { holdsNavigation });
  }, [id, running, kind, holdsNavigation]);
  useEffect(() => () => setGeneration(id, null), [id]);
}

export function __resetGenerationsForTests() {
  active.clear();
  seq = 0;
  snapshot = null;
  navSnapshot = null;
}
