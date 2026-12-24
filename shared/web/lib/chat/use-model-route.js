/**
 * /chat/<model-id>: choose that model for the new chat on screen.
 * ------------------------------------------------------------------
 * The address form of what used to be /chat?model=<id> (see
 * lib/chat/chat-route.js). Same rule as before: the model is selected
 * only if this reader can run it (modelStore.selectModel: available, not
 * locked by the plan, not blocked by the mode or privacy level). A model
 * the reader cannot run is not forced; the picker stays on the reader's
 * current model (and shows the lock for a plan-locked one), and the
 * address keeps naming the model.
 *
 * ⚠️ DECIDES ONCE. Before the live catalogue lands the answer is
 * "pending", so it waits for the store; once it is live it decides and
 * stops listening, so it never overrides a model the reader picks
 * afterwards.
 *
 * A segment this reader's catalogue does not know at all is usually a
 * retired or mistyped model id, but could be a conversation saved under
 * an id shape chat-route.js does not recognise. The conversation is
 * looked for first, so no saved chat stops opening; if there is none, the
 * chat stays a new one on the reader's current model and the address is
 * tidied to /chat (user, 2026-12-13).
 */

"use client";

import { useEffect, useRef } from "react";
import { modelStore as defaultStore } from "@/lib/chat/model-store";
import { CHAT_PATH, chatModelHref } from "@/lib/chat/chat-route";

/* A lookup that waits on the account scope must not hold the address forever. */
const LOOKUP_TIMEOUT_MS = 5000;

/**
 * @param {object} opts
 * @param {string|null} opts.modelId the model the address names, or null
 * @param {{ get: (id: string) => Promise<object|null> }} opts.repo the conversation repository
 * @param {(id: string) => void} opts.openConversation opens a saved conversation
 * @param {object} [opts.store] the model store (tests pass a fake)
 */
export function useModelRoute({ modelId, repo, openConversation, store = defaultStore }) {
  /* Read at decision time, not as effect inputs: a new repo or callback
     must not re-run the selection over a model the reader has picked. */
  const latest = useRef({ repo, openConversation, store });
  useEffect(() => {
    latest.current = { repo, openConversation, store };
  });

  useEffect(() => {
    if (!modelId) return undefined;
    let cancelled = false;
    let stop = () => {};

    const unknownToThisReader = async () => {
      const { repo: r, openConversation: open } = latest.current;
      let thread = null;
      try {
        thread = await Promise.race([
          r?.get ? r.get(modelId) : null,
          new Promise((resolve) => setTimeout(() => resolve(null), LOOKUP_TIMEOUT_MS)),
        ]);
      } catch {
        thread = null;
      }
      if (cancelled) return;
      if (thread?.messages?.length) {
        open(modelId);
        return;
      }
      if (window.location.pathname === chatModelHref(modelId)) {
        window.history.replaceState(null, "", CHAT_PATH);
      }
    };

    const settle = (result) => {
      if (result !== "unavailable") return; // selected
      const known = (latest.current.store.getCatalog() || []).some((m) => m.id === modelId);
      if (known) return; // a real model this reader cannot run: the picker shows why
      unknownToThisReader();
    };

    const s = latest.current.store;
    const first = s.selectModel(modelId);
    if (first !== "pending") {
      settle(first);
    } else {
      stop = s.subscribe(() => {
        const next = s.selectModel(modelId);
        if (next === "pending") return;
        stop();
        stop = () => {};
        settle(next);
      });
    }
    return () => {
      cancelled = true;
      stop();
    };
  }, [modelId]);
}
