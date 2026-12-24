"use client";

/**
 * The account's Mature content setting as Quick Chat sees it, and the one
 * open "turn it on?" request. `mature` is undefined until loaded, then
 * true/false. The setting is account-wide (Studio `mature_content`, the
 * same one Agentic Chat and Settings -> Privacy use), so changes announced
 * on AGENTIC_PREFS_EVENT are applied here too.
 */

import { useSyncExternalStore } from "react";
import { agenticApi } from "@/lib/agentic-v2/agentic-api";
import { AGENTIC_PREFS_EVENT } from "@/lib/agentic-v2/preferences-events";

/** /api/chat refusals that turning Mature content on (or confirming age) can fix. */
const MATURE_REFUSAL_CODES = new Set(["mature_off", "adult_not_allowed"]);

const SERVER_SNAP = Object.freeze({ mature: undefined, request: null });

/**
 * @param {object} deps
 * @param {() => Promise<{mature_content?: boolean}>} deps.loadPreferences
 * @param {EventTarget|null} [deps.events] where AGENTIC_PREFS_EVENT is announced
 */
export function createMatureStore({ loadPreferences, events = null }) {
  let snap = SERVER_SNAP;
  let loadedFor;
  let requests = 0;
  const listeners = new Set();
  const update = (patch) => {
    snap = { ...snap, ...patch };
    listeners.forEach((l) => l());
  };

  events?.addEventListener(AGENTIC_PREFS_EVENT, (e) => {
    const next = e?.detail?.mature_content;
    if (typeof next === "boolean") update({ mature: next });
  });

  const request = ({ model, onAllowed }) => {
    requests += 1;
    update({ request: { id: requests, model: model ?? null, onAllowed: onAllowed ?? null } });
  };

  return {
    get: () => snap,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    /** Signed out there is nothing to read: treated as off. A failed read is off too, so we ask. */
    load(sessionKey) {
      if (loadedFor === sessionKey) return;
      loadedFor = sessionKey;
      if (!sessionKey) {
        update({ mature: false });
        return;
      }
      update({ mature: undefined });
      loadPreferences().then(
        (prefs) => loadedFor === sessionKey && update({ mature: prefs?.mature_content === true }),
        () => loadedFor === sessionKey && update({ mature: false }),
      );
    },
    request,
    /** The server refused for this reason, so whatever we held is stale: it is off. */
    refused({ code, model }) {
      if (!MATURE_REFUSAL_CODES.has(code)) return false;
      update({ mature: false });
      request({ model });
      return true;
    },
    dismiss() {
      if (snap.request) update({ request: null });
    },
    /** Mature content is on now: close the request and run what it was waiting for, once. */
    allow() {
      const pending = snap.request;
      update({ mature: true, request: null });
      pending?.onAllowed?.();
    },
  };
}

export const matureStore = createMatureStore({
  loadPreferences: () => agenticApi().preferences(),
  events: typeof window === "undefined" ? null : window,
});

export const isMatureOn = () => matureStore.get().mature === true;

/** Opens the Quick Chat consent dialog for `model`; `onAllowed` runs once Mature content is on. */
export const requestMatureConsent = (request) => matureStore.request(request);

/** For an /api/chat refusal body: opens the dialog when Mature content (or the age check) is the reason. */
export const askAfterMatureRefusal = (code, model) => matureStore.refused({ code, model });

export function useMatureContent(store = matureStore) {
  return useSyncExternalStore(store.subscribe, store.get, () => SERVER_SNAP);
}
