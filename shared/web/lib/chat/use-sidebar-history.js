/**
 * Sidebar chat history for pages that are NOT the chat screen.
 * ------------------------------------------------------------------
 * History used to exist only inside ChatScreen, so every other page
 * rendered the sidebar without it. This hook fills that gap.
 *
 * Rename and delete too (2026-12-11), so the unified History offers them
 * on every page and "Delete folder" can delete the Quick Chat / Compare
 * chats it holds. ⚠️ NOT THE CHAT SCREEN'S HANDLERS: there, deleting the
 * open conversation falls back to a draft, which only ChatScreen can do.
 * Off the chat pages no Quick Chat / Compare conversation is open on
 * screen, so `remove` only stops what may still be generating for it in
 * the background, deletes it, forgets its Compare / agent / first-screen
 * Agentic markers — what ChatScreen and CouncilScreen do — and re-reads.
 *
 * ChatScreen keeps owning its own list. AppShell only calls this when a
 * page supplied none, so the two never run at the same time.
 *
 * The list is held in a module-level cache (./history-cache.js) rather
 * than only in state: AppShell remounts on every menu change, and
 * without the cache each one re-read the whole history.
 */

"use client";

import { useCallback, useEffect, useState } from "react";
import { useSelector } from "react-redux";
import { getConversationRepository } from "@/lib/chat/conversation-repository";
import {
  readHistoryCache,
  subscribeHistoryCache,
  writeHistoryCache,
} from "@/lib/chat/history-cache";
import {
  runningMediaJobConversationIds,
  subscribeMediaJobs,
} from "./media-jobs";
import { liveConversationIds, subscribeLiveConversations } from "@/lib/chat/live-conversations";

export function useSidebarHistory(authToken, { enabled = true } = {}) {
  /**
   * ⚠️ READ HERE RATHER THAN TAKEN AS A PROP, so every caller of this
   * hook gets the fix without having to know about it.
   *
   * The storage scope is the token AND the resolved user id. On a fresh
   * sign-in the token lands first and GET /users/me follows, so a read
   * keyed on the token alone happened once, during the window where the
   * scope was not yet knowable, and came back empty. Worse than the chat
   * screen's version: that empty list was then CACHED under the token,
   * and the effect below skips reading whenever the cache hits — so it
   * stuck for the life of the tab rather than merely until the next
   * navigation.
   *
   * With the id in both the dependency list and the cache key, the
   * unresolved read and the resolved read are different entries and the
   * second one actually runs.
   */
  const userId = useSelector((s) => s.auth.userInfo?.id ?? null);

  // Seeded from the cache so a menu change re-renders with the list it
  // already had, instead of flashing empty and re-reading.
  const cached = readHistoryCache(authToken, userId);
  const [threads, setThreads] = useState(() => cached?.threads || []);
  // Read at least once (or served from the cache): see ChatScreen's threadsLoaded.
  const [loaded, setLoaded] = useState(() => Boolean(cached));

  const refresh = useCallback(async () => {
    if (!enabled) return;
    let list = [];
    try {
      list = (await getConversationRepository().list()).threads;
    } catch (err) {
      console.error("[sidebar] Failed to load conversations:", err);
    }
    setThreads(list);
    setLoaded(true);
    writeHistoryCache(authToken, userId, { threads: list });
  }, [authToken, userId, enabled]);

  /**
   * Read only when this session has nothing cached — a sign-in, a
   * sign-out, or /users/me resolving all change the cache key, so those
   * still reload. Menu changes do not, which is the whole point.
   */
  useEffect(() => {
    if (!enabled) return undefined;
    if (readHistoryCache(authToken, userId)) return undefined;

    let cancelled = false;
    (async () => {
      if (!cancelled) await refresh();
    })();
    return () => {
      cancelled = true;
    };
  }, [authToken, userId, enabled, refresh]);

  /**
   * Re-read when the stored rows move under us — today that means guest
   * adoption, which re-keys conversations into the account scope AFTER
   * the user id has already landed. Without this the sidebar has
   * finished loading before the rows arrive and shows nothing.
   */
  useEffect(() => {
    if (!enabled) return undefined;
    return subscribeHistoryCache(refresh);
  }, [enabled, refresh]);

  /**
   * Same reason as the chat screen's copy: a conversation whose only
   * content is a generation in flight has no messages yet, so it earns
   * its sidebar entry only while that generation runs. Keyed on the set
   * of ids, because the job store emits on every progress chunk.
   */
  /* A Compare run started or SETTLED (saved) while the reader is elsewhere: its row appears, then fills in. */
  useEffect(() => {
    if (!enabled) return undefined;
    let previous = [...liveConversationIds()].sort().join(",");
    return subscribeLiveConversations(() => {
      const key = [...liveConversationIds()].sort().join(",");
      if (key === previous) return;
      previous = key;
      refresh();
    });
  }, [enabled, refresh]);

  useEffect(() => {
    if (!enabled) return undefined;
    let previous = "";
    const check = () => {
      const key = [...runningMediaJobConversationIds()].sort().join(",");
      if (key === previous) return;
      previous = key;
      refresh();
    };
    check();
    return subscribeMediaJobs(check);
  }, [enabled, refresh]);

  const remove = useCallback(
    async (id) => {
      const [{ cancelRun }, { cancelMediaJobsFor }, { clearRun }, agents, councils, agentic] = await Promise.all([
        import("@/lib/chat/chat-run-registry"),
        import("./media-jobs"),
        import("@/lib/council/run-registry"),
        import("@/lib/chat/agent-conversations"),
        import("@/lib/chat/council-conversations"),
        import("@/lib/chat/agentic-chat-conversations"),
      ]);
      cancelRun(id);
      cancelMediaJobsFor(id);
      clearRun(id);
      try {
        await getConversationRepository().remove(id);
      } catch (err) {
        console.error("[sidebar] Failed to delete conversation:", err);
        return;
      }
      agents.clearConversationAgent(id);
      councils.clearConversationCouncil(id);
      agentic.clearConversationAgenticChat(id);
      await refresh();
    },
    [refresh],
  );

  const rename = useCallback(
    async (id, title) => {
      try {
        await getConversationRepository().rename(id, title);
        await refresh();
      } catch (err) {
        console.error("[sidebar] Failed to rename conversation:", err);
      }
    },
    [refresh],
  );

  return { threads, loaded, refresh, remove, rename };
}
