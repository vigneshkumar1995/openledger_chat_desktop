/**
 * Conversation repository — one async interface over the browser store.
 * ------------------------------------------------------------------
 * History lives entirely on this device now (IndexedDB via
 * lib/chat/conversation-store-idb.js), for guests AND signed-in users.
 * The gateway still logs every request for billing / on-chain rewards,
 * but the app never reads those logs back — see the Venice model in the
 * store's header.
 *
 * The scope (guest vs a specific signed-in user) is resolved inside the
 * store on every call, so callers never pass it and never care which
 * identity is active. A guest who signs in has their conversations
 * re-keyed to their account (rekeyScope, called from the login flow).
 *
 * `getConversationRepository()` and `repoFor()` both return the same
 * singleton — the old local/remote split is gone. The two names are kept
 * so existing call sites don't all have to change at once.
 */

"use client";

import * as idb from "./conversation-store-idb";
import { runningMediaJobConversationIds } from "./media-jobs";
import { liveConversationIds } from "./live-conversations";

/** Retained for call sites that still branch on a thread's origin. Every
 *  conversation is "local" now. Remove once those branches are gone. */
export const LOCAL = "local";
export const REMOTE = "remote";

/** @type {import("./conversation-store-idb")} */
const repository = {
  /** @deprecated every conversation is device-local now */
  source: LOCAL,
  isRemote: false,
  canRename: true,
  persistsLocally: true,

  /**
   * ⚠️ EVERY CALL WAITS FOR THE SCOPE. This is the whole reason the
   * repository exists as a layer rather than callers using the store
   * directly.
   *
   * `currentScope()` has THREE answers, and the third is the trap:
   *   no token          -> "g_<guestId>"   (known immediately)
   *   token + user id   -> "u_<id>"        (known immediately)
   *   token, no user id -> null            (GET /users/me still in flight)
   *
   * That third state is a real window on every fresh sign-in, because
   * the auth token lands before /users/me answers. Reading with a null
   * scope is not an error — the store returns an empty list, exactly as
   * it would for a user with no history — so the failure is SILENT and
   * indistinguishable from "you have no chats".
   *
   * That is precisely what users saw: sign in, and Recent Chats says
   * "No chats yet" until the page is reloaded. Nothing was lost; the one
   * read happened in the one moment the answer was unknowable, and
   * nothing re-read afterwards. (A reload works because auth-slice seeds
   * userInfo synchronously from localStorage, so the id is already there
   * on the second load — which is also why the bug returns whenever that
   * cache is missing: a new token, cleared storage, a slow /users/me.)
   *
   * `waitForScope()` resolves the instant the id lands and returns
   * immediately in both known states, so the ONLY thing that ever waits
   * is the sign-in window itself. Writes wait for the same reason reads
   * do: a save under a null scope is dropped on the floor.
   *
   * ⚠️ IT CAN STILL TIME OUT to null after 5s. Callers must therefore
   * treat an empty list as provisional and re-read when the scope
   * changes — see the userId dependency in ChatScreen and
   * useSidebarHistory.
   */
  async list() {
    return idb.listConversations(await idb.waitForScope(), {
      // Unsaved but still generating (media jobs, a Compare run): see lib/chat/live-conversations.js.
      keepIds: new Set([...runningMediaJobConversationIds(), ...liveConversationIds()]),
    });
  },

  /** Search titles + message text in this device's IndexedDB history. */
  async search(query, opts) {
    return idb.searchConversations(await idb.waitForScope(), query, opts);
  },

  async get(id) {
    return idb.getConversation(await idb.waitForScope(), id);
  },

  async create(opts) {
    return idb.createConversation(await idb.waitForScope(), opts);
  },

  async remove(id) {
    return idb.deleteConversation(await idb.waitForScope(), id);
  },

  async saveMessages(id, messages) {
    return idb.saveMessages(await idb.waitForScope(), id, messages);
  },

  async rename(id, title) {
    return idb.renameConversation(await idb.waitForScope(), id, title);
  },

  /** See conversation-store-idb's touchConversation. */
  async touch(id) {
    return idb.touchConversation(await idb.waitForScope(), id);
  },
};

/** The repository for the current session. */
export function getConversationRepository() {
  return repository;
}

/** The repository a specific conversation lives in — the same one. */
export function repoFor() {
  return repository;
}
