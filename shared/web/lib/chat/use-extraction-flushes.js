"use client";

import { useCallback, useEffect, useRef } from "react";
import { flushPendingExtraction } from "@/lib/memory/session";

function flushExtraction(conversationId, messages) {
  if (!conversationId) return;
  flushPendingExtraction(conversationId, messages?.length ? { messages } : {});
}

/**
 * Memory extraction catches up on a conversation when the reader leaves
 * it (switching, or the screen going away), when the page is hidden (best
 * effort), and once for the conversation restored from storage on page
 * load, which covers a pagehide flush that never finished. A chat created
 * in this visit is never restore-flushed: that would force an extraction
 * of a lone question before any reply exists.
 *
 * @param {string|null} activeId  the saved conversation on screen; null for a draft
 * @param {string|null} restoredId the conversation the page was loaded with
 * @returns {(id: string, messages: object[]) => void} call with the live
 *   thread of conversation `id` whenever it changes, so a flush on leaving
 *   sends what is on screen; messages are only ever sent for their own id.
 */
export function useExtractionFlushes(activeId, restoredId) {
  const activeRef = useRef(activeId);
  const restoredRef = useRef(restoredId);
  const liveRef = useRef({ id: null, messages: [] });

  useEffect(() => {
    activeRef.current = activeId;
  }, [activeId]);

  useEffect(() => {
    const liveFor = (id) => (liveRef.current.id === id ? liveRef.current.messages : undefined);
    if (activeId && activeId === restoredRef.current) {
      restoredRef.current = null;
      flushExtraction(activeId);
    }
    return () => flushExtraction(activeId, liveFor(activeId));
  }, [activeId]);

  useEffect(() => {
    const onPageHide = () => {
      const id = activeRef.current;
      flushExtraction(id, liveRef.current.id === id ? liveRef.current.messages : undefined);
    };
    window.addEventListener("pagehide", onPageHide);
    return () => window.removeEventListener("pagehide", onPageHide);
  }, []);

  return useCallback((id, messages) => {
    liveRef.current = { id, messages };
  }, []);
}
