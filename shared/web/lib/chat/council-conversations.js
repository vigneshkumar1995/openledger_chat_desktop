/**
 * Which conversations are Council conversations, and their lineup.
 * ------------------------------------------------------------------
 * A device-local map, `conversationId -> { members: string[], judge: string }`,
 * the same shape (and the same reasoning) as ./agent-conversations.js:
 * the sidebar reads it to badge and route the row, and the Council page
 * reads it to restore the picker when a conversation is reopened.
 *
 * Scoped by guest id, which survives sign-in, so the badges do too.
 */

"use client";

import { getGuestId } from "./store";

const mapKey = (guestId) => `ethos:councilConversations:${guestId}`;

const isBrowser = () => typeof window !== "undefined";

function readAll(guestId = getGuestId()) {
  if (!isBrowser()) return {};
  try {
    const raw = localStorage.getItem(mapKey(guestId));
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function writeAll(map, guestId = getGuestId()) {
  if (!isBrowser()) return;
  try {
    localStorage.setItem(mapKey(guestId), JSON.stringify(map));
  } catch {
    /* Full or blocked storage — the row still opens, just without the lineup. */
  }
}

/**
 * @param {string} conversationId
 * @returns {{members: string[], judge: string}|null}
 */
export function getConversationCouncil(conversationId) {
  if (!conversationId) return null;
  return readAll()[conversationId] || null;
}

/**
 * @param {string} conversationId
 * @param {{members: string[], judge: string}} lineup
 */
export function setConversationCouncil(conversationId, lineup) {
  if (!conversationId || !Array.isArray(lineup?.members)) return;
  const map = readAll();
  map[conversationId] = { members: lineup.members, judge: lineup.judge || "" };
  writeAll(map);
}

export function clearConversationCouncil(conversationId) {
  if (!conversationId) return;
  const map = readAll();
  if (!(conversationId in map)) return;
  delete map[conversationId];
  writeAll(map);
}

/** The whole map, for the sidebar — one read instead of one per row. */
export function getCouncilConversations() {
  return readAll();
}
