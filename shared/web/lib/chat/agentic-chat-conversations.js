/**
 * Which conversations are Agentic Chat threads.
 * ------------------------------------------------------------------
 * A device-local set, same shape (and the same reasoning) as
 * ./council-conversations.js: the sidebar reads it to badge and route the
 * row to /agentic-chat/<id> instead of /chat/<id>. The row itself (title,
 * updatedAt, an empty messages array) lives in the normal conversation
 * store — this is purely "which of those rows are mine", not the content.
 *
 * Scoped by guest id, which survives sign-in, so the badge does too.
 */

"use client";

import { getGuestId } from "./store";

const mapKey = (guestId) => `ethos:agenticChatConversations:${guestId}`;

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
    /* Full or blocked storage — the row still opens, just routed as a
     * plain chat instead of badged/routed as Agentic Chat. */
  }
}

export function isAgenticChatConversation(conversationId) {
  if (!conversationId) return false;
  return Boolean(readAll()[conversationId]);
}

export function setConversationAgenticChat(conversationId) {
  if (!conversationId) return;
  const map = readAll();
  map[conversationId] = true;
  writeAll(map);
}

export function clearConversationAgenticChat(conversationId) {
  if (!conversationId) return;
  const map = readAll();
  if (!(conversationId in map)) return;
  delete map[conversationId];
  writeAll(map);
}

/** The whole map, for the sidebar — one read instead of one per row. */
export function getAgenticChatConversations() {
  return readAll();
}
