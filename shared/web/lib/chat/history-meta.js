/**
 * Pin / folder / archive for the chats that live only on this device.
 * ------------------------------------------------------------------
 * The unified History (components/agentic-v2/sidebar-threads.jsx) offers
 * Pin, Move to folder and Archive on every row. Synced Agentic chats keep
 * those on the server (PATCH /agentic/threads/<id>), as they always did.
 * Everything else has no server copy, so the flags live here:
 *   "c" — Quick Chat and Compare chats (lib/chat/conversation-store-idb.js)
 *   "d" — Agentic chats saved only on this device (thread-repository.js)
 *
 * ⚠️ KEYED `${source}:${id}`. The two stores mint their own ids; nothing
 * promises they never collide, and a pin must not jump between them.
 *
 * ⚠️ NOT IN THE CONVERSATION ROWS, ON PURPOSE. The Quick Chat list is
 * re-read only on sign-in changes and on writes from OTHER tabs, so a flag
 * written into the row would not show until something else refreshed it.
 * A store of its own, watched directly, updates every list at once — the
 * same reason Compare's lineup map (./council-conversations.js) lives
 * beside the rows rather than in them.
 *
 * localStorage, per guest id (which survives sign-in), like that map.
 *
 * CREATED FOLDERS live here too, under the key "folders" (an array of
 * names; no colon, so it can never be mistaken for a chat). A folder is
 * otherwise only a label on chats and vanishes when nothing is filed in
 * it; a folder made with "New folder" must exist while still empty.
 * Studio has no "create folder" call (only GET /agentic/folders, which is
 * derived from chats), so an empty folder is kept on this device only.
 */

"use client";

import { useSyncExternalStore } from "react";
import { getGuestId } from "./store";

export const SOURCE_CLASSIC = "c";
export const SOURCE_DEVICE_AGENTIC = "d";

const storageKey = (guestId) => `ethos:historyMeta:${guestId}`;
const isBrowser = () => typeof window !== "undefined" && typeof localStorage !== "undefined";
const EMPTY = Object.freeze({});
const MAX_FOLDER = 60;

/**
 * ⚠️ ONE OBJECT PER STORED STRING. useSyncExternalStore compares
 * snapshots by identity: a fresh object on every read re-renders forever,
 * the same object after a write never re-renders. Re-parse only when the
 * stored text changed.
 */
let cache = { key: null, raw: null, map: EMPTY };
function read() {
  if (!isBrowser()) return EMPTY;
  const key = storageKey(getGuestId());
  let raw = null;
  try {
    raw = localStorage.getItem(key);
  } catch {
    return cache.map;
  }
  if (cache.key === key && cache.raw === raw) return cache.map;
  let map = EMPTY;
  try {
    const parsed = raw ? JSON.parse(raw) : null;
    if (parsed && typeof parsed === "object") map = parsed;
  } catch {
    /* unreadable — treat as empty */
  }
  cache = { key, raw, map };
  return map;
}

const listeners = new Set();
function emit() {
  for (const fn of listeners) {
    try {
      fn();
    } catch {
      /* one broken listener must not stop the others */
    }
  }
}

function write(map) {
  if (!isBrowser()) return;
  try {
    localStorage.setItem(storageKey(getGuestId()), JSON.stringify(map));
  } catch {
    /* full or blocked storage: the flag simply does not stick */
  }
  emit();
}

export const historyMetaKey = (source, id) => `${source}:${id}`;

const FOLDERS = "folders";
const NO_FOLDERS = Object.freeze([]);
/** Folder names compare without case or outer spaces: "Trips" and "trips " are one folder. */
export const folderKey = (name) => String(name || "").trim().toLowerCase();

/** The whole map — `{ "c:<id>": {pinned, folder, archived} }`. Stable between writes. */
export function getHistoryMeta() {
  return read();
}

/** One chat's flags, never null. */
export function metaFor(source, id, map = read()) {
  return map[historyMetaKey(source, id)] || EMPTY;
}

/**
 * Merge `patch` into one chat's flags. False / empty values are dropped,
 * and an entry with nothing left is removed, so the map only ever holds
 * chats that carry a flag.
 */
export function setHistoryMeta(source, id, patch) {
  if (!id) return;
  const key = historyMetaKey(source, id);
  const map = { ...read() };
  const next = { ...(map[key] || {}), ...patch };
  const clean = {};
  if (next.pinned) clean.pinned = true;
  if (next.archived) clean.archived = true;
  const folder = String(next.folder || "").trim().slice(0, MAX_FOLDER);
  if (folder) clean.folder = folder;
  if (Object.keys(clean).length) map[key] = clean;
  else delete map[key];
  write(map);
}

/** Folders made with "New folder" (empty or not). Stable between writes. */
export function createdFolders(map = read()) {
  return Array.isArray(map[FOLDERS]) ? map[FOLDERS] : NO_FOLDERS;
}

/** Remember a created folder. A name already there (any case) is left alone. */
export function addFolder(name) {
  const clean = String(name || "").trim().slice(0, MAX_FOLDER);
  if (!clean) return;
  const map = read();
  const list = createdFolders(map);
  if (list.some((n) => folderKey(n) === folderKey(clean))) return;
  write({ ...map, [FOLDERS]: [...list, clean] });
}

/** Forget a created folder (it was deleted). Chats filed in it are not touched here. */
export function forgetFolder(name) {
  const map = read();
  const list = createdFolders(map);
  const next = list.filter((n) => n !== name);
  if (next.length === list.length) return;
  const out = { ...map };
  if (next.length) out[FOLDERS] = next;
  else delete out[FOLDERS];
  write(out);
}

/**
 * Rename a folder on this device in ONE write: the created-folder entry
 * and every local chat filed in it (Quick Chat, Compare, device Agentic).
 * Synced Agentic chats are renamed on the server by the caller.
 */
export function renameFolderLocally(from, to) {
  const clean = String(to || "").trim().slice(0, MAX_FOLDER);
  if (!from || !clean || from === clean) return;
  const map = { ...read() };
  for (const [key, value] of Object.entries(map)) {
    if (key !== FOLDERS && value?.folder === from) map[key] = { ...value, folder: clean };
  }
  const list = createdFolders(map);
  if (list.includes(from)) map[FOLDERS] = list.map((n) => (n === from ? clean : n));
  write(map);
}

/** Forget a chat's flags (it was deleted). */
export function clearHistoryMeta(source, id) {
  const key = historyMetaKey(source, id);
  const map = read();
  if (!(key in map)) return;
  const next = { ...map };
  delete next[key];
  write(next);
}

/** Ids of pinned Quick Chat / Compare chats — the 200-chat cap drops these last. */
export function pinnedClassicIds() {
  const out = new Set();
  const prefix = `${SOURCE_CLASSIC}:`;
  for (const [key, value] of Object.entries(read())) {
    if (value?.pinned && key.startsWith(prefix)) out.add(key.slice(prefix.length));
  }
  return out;
}

/** Be told when the flags change — in this tab, or in another one. */
export function subscribeHistoryMeta(fn) {
  listeners.add(fn);
  const onStorage = (e) => {
    if (e.key === null || String(e.key).startsWith("ethos:historyMeta:")) fn();
  };
  if (typeof window !== "undefined") window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(fn);
    if (typeof window !== "undefined") window.removeEventListener("storage", onStorage);
  };
}

/** The map, re-rendering on every change. Empty on the server. */
export function useHistoryMeta() {
  return useSyncExternalStore(subscribeHistoryMeta, getHistoryMeta, () => EMPTY);
}

/** Tests only. */
export function __resetHistoryMetaForTests() {
  cache = { key: null, raw: null, map: EMPTY };
  listeners.clear();
}
