/**
 * Selected request mode (client only)
 * ------------------------------------------------------------------
 * Same shape and same reason as lib/chat/model-store.js: the chat
 * transport reads the current mode at SEND TIME, from
 * prepareSendMessagesRequest, which runs outside the React tree. A
 * store lets the transport read the latest value while the UI still
 * re-renders through useSyncExternalStore.
 *
 * ⚠️ null IS A REAL VALUE, NOT AN UNSET ONE. "No mode" means the
 * request carries no tag and therefore behaves as it did before modes
 * existed — see lib/ai/modes.js. It is no longer the DEFAULT (that is
 * DEFAULT_MODE now), but it must stay reachable from the picker.
 *
 * ⚠️ WHICH IS WHY "Default" IS STORED AS A SENTINEL, NOT AS ABSENCE.
 * set(null) used to delete the key, so an empty key meant both "never
 * touched the slider" and "deliberately chose Default" — indis-
 * tinguishable, and the moment a non-null default existed the second
 * group would be silently moved off their choice. Writing NO_MODE
 * keeps the two apart from here on. It cannot recover choices made
 * before this change: that information was never written down.
 */

"use client";

import { useSyncExternalStore } from "react";
import { DEFAULT_MODE, isMode } from "@/lib/ai/modes";
import { modelStore } from "@/lib/chat/model-store";

const STORAGE_KEY = "ethos:request-mode";

/**
 * What a deliberate "Default" looks like on disk.
 *
 * Must never collide with a real mode id — MODE_IDS is
 * ["lazy","mid","boost"], and isMode() rejects this, which is what
 * stops it being restored as a mode in its own right.
 */
const NO_MODE = "default";

let current = DEFAULT_MODE;
const listeners = new Set();
const emit = () => listeners.forEach((l) => l());

/**
 * Keep the catalogue in step with the mode.
 *
 * ⚠️ ONE WRITER, NOT TWO STORES THAT HAPPEN TO AGREE. The mode lives
 * here (it is a user choice, persisted); the catalogue it narrows lives
 * in the model store. Pushing the value across on every change means
 * the picker cannot be showing one mode's list while the transport
 * sends another's tag — which is exactly the kind of disagreement that
 * reads as "the model I picked was ignored".
 */
function syncCatalog() {
  try {
    modelStore.setMode(current);
  } catch {
    /* Model store not ready (SSR, or an import cycle during boot):
       rebuildCatalog runs on catalogue load anyway. */
  }
}

/**
 * Restore the last choice.
 *
 * ⚠️ VALIDATED ON THE WAY IN. localStorage is user-writable and this
 * value ends up in an outbound gateway header; a stale id from an older
 * build must fall back to null rather than ride along. The route
 * validates again — this is the cheap first line, not the guard.
 */
function restore() {
  if (typeof window === "undefined") return;
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    /**
     * ⚠️ THE SENTINEL IS NOW A MIGRATION, NOT A RESTORE. "Default"
     * is no longer a stop on the slider (see MODE_CHOICES), so a reader
     * who had chosen it has nothing to be restored to. They are moved
     * to DEFAULT_MODE and the key is REWRITTEN, once, here.
     *
     * ⚠️ THE REWRITE IS ONE-WAY AND THAT IS THE ACCEPTED COST. After
     * it, nothing records that this reader ever chose Default — so if
     * the stop is ever restored they come back as Boost, not as
     * themselves. This file already carries one scar of exactly that
     * shape (see the header: choices made before the sentinel existed
     * "cannot be recovered — that information was never written
     * down"). This repeats it knowingly rather than by accident.
     *
     * ⚠️ ONLY THE SENTINEL AND JUNK ARE TOUCHED. A reader who picked
     * Saver or Balanced is left exactly alone — a migration that ran
     * over live choices would be one typo away from here.
     */
    if (saved === NO_MODE) {
      current = DEFAULT_MODE;
      try {
        window.localStorage.setItem(STORAGE_KEY, DEFAULT_MODE);
      } catch {
        /* Blocked storage: the migration still applies this session. */
      }
    } else current = isMode(saved) ? saved : DEFAULT_MODE;
  } catch {
    current = DEFAULT_MODE;
  }
}
restore();
syncCatalog();

export const modeStore = {
  /** The current mode id, or null for "no mode". */
  get: () => current,

  /**
   * @param {string|null} next a mode id, or null to clear
   */
  set(next) {
    const value = isMode(next) ? next : null;
    if (value === current) return;
    current = value;
    try {
      // Always a write, never a delete — see the NO_MODE note above.
      window.localStorage.setItem(STORAGE_KEY, value ?? NO_MODE);
    } catch {
      /* Private mode / blocked storage: the choice still applies to
         this session, it simply does not survive a reload. */
    }
    syncCatalog();
    emit();
  },

  subscribe(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};

/**
 * Server snapshot for useSyncExternalStore. MUST be a stable reference:
 * the hook calls it on every render and a fresh value each time is an
 * infinite loop. Constant per build, which is what the hook requires.
 */
/**
 * ⚠️ THE DEFAULT, NOT null. The server cannot read localStorage, so it
 * renders whatever this says and the client corrects it after
 * hydration. Answering null made the pill render "Default" for a frame
 * on every load before flipping to Boost; answering the default is
 * right for everyone who has not chosen otherwise, which is now most
 * readers.
 */
const SERVER_MODE = DEFAULT_MODE;

/** React hook: [mode, setMode]. */
export function useRequestMode() {
  const mode = useSyncExternalStore(
    modeStore.subscribe,
    modeStore.get,
    () => SERVER_MODE,
  );
  return [mode, modeStore.set];
}
