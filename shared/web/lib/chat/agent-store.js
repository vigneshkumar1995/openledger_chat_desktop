/**
 * Selected-agent store (client only)
 * ------------------------------------------------------------------
 * Holds the currently launched agent id, same pattern as ./model-store.js:
 * the chat transport reads it at *send time* (body: () => ({ agentId })),
 * which lives outside the React tree, so a module store + useSyncExternalStore
 * instead of React state.
 *
 * No agent selected (general chat) -> undefined -> route.js resolves no
 * MCP servers, by design (see lib/ai/mcp.js).
 */

"use client";

import { useSyncExternalStore } from "react";

let currentAgentId;

const listeners = new Set();
const emit = () => listeners.forEach((l) => l());

export const agentStore = {
  get: () => currentAgentId,
  set: (id) => {
    if (id === currentAgentId) return;
    currentAgentId = id;
    emit();
  },
  reset: () => {
    if (currentAgentId === undefined) return;
    currentAgentId = undefined;
    emit();
  },
  subscribe: (listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};

/** React hook: current agent id (or undefined for general chat). */
export function useSelectedAgentId() {
  return useSyncExternalStore(
    agentStore.subscribe,
    agentStore.get,
    () => undefined, // server snapshot
  );
}
