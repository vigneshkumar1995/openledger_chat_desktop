/**
 * Which agent a conversation belongs to.
 * ------------------------------------------------------------------
 * A device-local map, `conversationId -> { agentId, agentName }`.
 *
 * Kept separate from the conversation record (rather than folded into
 * the IndexedDB row) for now — a small, self-contained follow-up.
 *
 * Scoped by guest id (./store.js getGuestId), which is stable across
 * sign-in, so a guest's agent badges survive logging in without a
 * re-key. ⚠️ Consequence: the link is per-browser and does not follow
 * the user to another device.
 */

"use client";

import { getGuestId } from "./store";

const mapKey = (guestId) => `ethos:agentConversations:${guestId}`;

const isBrowser = () => typeof window !== "undefined";

function readAll(guestId = getGuestId()) {
  if (!isBrowser()) return {};
  try {
    const raw = localStorage.getItem(mapKey(guestId));
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    // Corrupt or unreadable (private mode, disabled storage): behave as
    // though nothing is associated rather than breaking the chat page.
    return {};
  }
}

function writeAll(map, guestId = getGuestId()) {
  if (!isBrowser()) return;
  try {
    localStorage.setItem(mapKey(guestId), JSON.stringify(map));
  } catch {
    /* Full or blocked storage — the association is a nicety, not data
       the conversation needs to function. */
  }
}

/**
 * @param {string} conversationId
 * @returns {{agentId: string, agentName: string}|null}
 */
export function getConversationAgent(conversationId) {
  if (!conversationId) return null;
  return readAll()[conversationId] || null;
}

/**
 * Associate a conversation with an agent. Called once the conversation
 * actually exists — a draft has no id until its first send.
 *
 * @param {string} conversationId
 * @param {{id: string|number, name?: string}} agent
 */
export function setConversationAgent(conversationId, agent) {
  if (!conversationId || !agent?.id) return;
  const map = readAll();
  map[conversationId] = { agentId: String(agent.id), agentName: agent.name || "" };
  writeAll(map);
}

/** Forget a conversation's agent (called when the conversation is deleted). */
export function clearConversationAgent(conversationId) {
  if (!conversationId) return;
  const map = readAll();
  if (!(conversationId in map)) return;
  delete map[conversationId];
  writeAll(map);
}

/**
 * The whole map, for the sidebar — one read instead of one per row.
 * @returns {Record<string, {agentId: string, agentName: string}>}
 */
export function getAgentConversations() {
  return readAll();
}
