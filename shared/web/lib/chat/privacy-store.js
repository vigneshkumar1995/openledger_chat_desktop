/**
 * Selected privacy filter (client only)
 * ------------------------------------------------------------------
 * Same shape and same reason as lib/chat/mode-store.js: the picker, the
 * composer's send gate and Council all have to agree on one value, and
 * some of those read it outside the React tree.
 *
 * ⚠️ ONE WRITER, NOT TWO STORES THAT HAPPEN TO AGREE. The level lives
 * here (a user choice, persisted); the catalogue it gates lives in the
 * model store, and the value is pushed across on every change. Without
 * that the picker could be dimming rows for one level while the send
 * gate judged by another — which reads as "the filter I set was
 * ignored".
 *
 * ⚠️ SIGNED OUT, THE DEFAULT APPLIES (user, 2026-12-23). The Privacy
 * menu is offered to signed-in users only (chat-screen.jsx), so a
 * signed-out visitor has no way to see or change the level — a choice
 * saved earlier on this device would otherwise keep hiding models with
 * nothing on screen to say why. The saved choice is NOT deleted: it
 * applies again the moment someone signs in, and signing out drops back
 * to the default, both without a reload.
 */

"use client";

import { useSyncExternalStore } from "react";
import { DEFAULT_PRIVACY, isPrivacyLevel } from "@/lib/ai/privacy";
import { modelStore } from "@/lib/chat/model-store";
import { getStore } from "@/lib/redux/store";

const STORAGE_KEY = "ethos:privacy-filter";

/** The saved choice. What applies is `effective()` — see the header. */
let current = DEFAULT_PRIVACY;
let signedIn = false;
const listeners = new Set();
const emit = () => listeners.forEach((l) => l());

/**
 * Signed in = the session marker is in Redux, the same `authToken` the
 * header and ChatScreen test. It is seeded from the cookie at Redux
 * module init, so it is already right on the first read below.
 */
function readSignedIn() {
  if (typeof window === "undefined") return false;
  try {
    return Boolean(getStore().getState().auth.authToken);
  } catch {
    return false;
  }
}

const effective = () => (signedIn ? current : DEFAULT_PRIVACY);

function syncCatalog() {
  try {
    modelStore.setPrivacy(effective());
  } catch {
    /* Model store not ready (SSR, or an import cycle during boot):
       the catalogue reads the level per model anyway. */
  }
}

/**
 * Restore the last choice.
 *
 * ⚠️ VALIDATED ON THE WAY IN. localStorage is user-writable and a stale
 * id from an older build must fall back to the default rather than gate
 * the catalogue on a level nothing understands. Falling back to `min`
 * is the safe direction for availability and the UNSAFE one for
 * privacy, which is why the value is also re-validated wherever it is
 * read (normalisePrivacy).
 */
function restore() {
  if (typeof window === "undefined") return;
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    current = isPrivacyLevel(saved) ? saved : DEFAULT_PRIVACY;
  } catch {
    current = DEFAULT_PRIVACY;
  }
}
restore();
signedIn = readSignedIn();
syncCatalog();

/**
 * Follow sign-in and sign-out without a reload, the way
 * conversation-store-idb.js watches the same store. Client only: on the
 * server there is no session to follow and the hook below answers with
 * the default anyway.
 */
if (typeof window !== "undefined") {
  try {
    getStore().subscribe(() => {
      const next = readSignedIn();
      if (next === signedIn) return;
      signedIn = next;
      syncCatalog();
      emit();
    });
  } catch {
    /* No store: stays on the first read. */
  }
}

export const privacyStore = {
  /** The level in force: the saved choice when signed in, else the
   *  default. Always one of PRIVACY_LEVELS. */
  get: effective,

  /** @param {string} next a level id; anything else resets to the default */
  set(next) {
    const value = isPrivacyLevel(next) ? next : DEFAULT_PRIVACY;
    if (value === current) return;
    current = value;
    try {
      window.localStorage.setItem(STORAGE_KEY, value);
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
const SERVER_PRIVACY = DEFAULT_PRIVACY;

/** React hook: [level, setLevel]. */
export function usePrivacyFilter() {
  const level = useSyncExternalStore(
    privacyStore.subscribe,
    privacyStore.get,
    () => SERVER_PRIVACY,
  );
  return [level, privacyStore.set];
}
