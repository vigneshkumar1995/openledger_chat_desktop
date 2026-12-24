/**
 * Memory settings, as ONE value shared by every surface that shows them.
 * ------------------------------------------------------------------
 * The settings themselves still live where they always did — IndexedDB,
 * behind getMemorySettings/setMemorySettings in ./store. This adds no
 * persistence and owns no rules; it is a cache with subscribers, so two
 * controls showing the same switch cannot disagree.
 *
 * ⚠️ IT EXISTS BECAUSE THERE ARE NOW TWO DOORS. MemoryPanel held the
 * settings in its own useState and read them on mount, which is correct
 * for exactly one mounted control. Add a second one in the chat header
 * and the first flip desynchronises them until something remounts: the
 * header says Memory is on, Settings says off, and both are "right"
 * about what they last read.
 *
 * ⚠️ AND IT IS PER-DOCUMENT, WHICH IS WHY THE REST OF THIS FILE EXISTS.
 * A module singleton is one value per TAB, not per browser, and — in
 * development — not even reliably one per tab. The two defences below
 * are for those two different failures:
 *
 *   `state` pinned to window   → survives a Fast Refresh re-evaluation
 *   BroadcastChannel + refresh → survives a write in another tab
 *
 * ⚠️ READERS THAT DECIDE BEHAVIOUR DO NOT USE THIS. policy.js,
 * run-store.js, session.js and council-screen.jsx keep calling
 * getMemorySettings() at send time, straight from the database. They
 * must see the truth at the moment of the send, not a cached copy that
 * a stale subscriber could hold — and a send happens outside React
 * anyway. This is for the UI, and only the UI.
 *
 * Same shape as lib/chat/mode-store.js, deliberately: a module
 * singleton, a listener set, and useSyncExternalStore on top.
 */

"use client";

import { useSyncExternalStore } from "react";
import { currentScope } from "@/lib/chat/conversation-store-idb";
import { getMemorySettings, setMemorySettings } from "./store";

/* ------------------------------------------------------------------ */
/* the state, and why it is not a handful of module-level `let`s       */
/* ------------------------------------------------------------------ */

const STATE_KEY = "__openledgerMemorySettingsStore";

function createState() {
  return {
    /**
     * null until the first read from IndexedDB resolves.
     *
     * ⚠️ NOT SEEDED WITH DEFAULT_SETTINGS. `memoryEnabled` defaults to
     * TRUE, so a seeded store renders every switch ON for the moment
     * before the database answers — and a user who turned memory off
     * would watch it flick on and then off again on every page load.
     * null means "not known yet", which a control can render as a
     * placeholder instead of a lie.
     */
    settings: null,
    loaded: false,
    inFlight: null,
    /**
     * The account scope `settings` was read for — "u_<id>", "g_<id>",
     * or null if it was read before GET /users/me answered.
     *
     * ⚠️ WITHOUT THIS THE CACHE OUTLIVES THE ACCOUNT. `loaded` alone
     * says "we have read something", not "we have read THIS reader's
     * row". Signing in, or switching wallets, changes which row is
     * correct while `loaded` stays true, so the first read of the page
     * — the one that races /users/me — would be served to every
     * surface for the rest of the session.
     */
    scope: null,
    /**
     * How many of OUR writes are mid-flight.
     *
     * ⚠️ THE GUARD AGAINST CLOBBERING AN OPTIMISTIC UPDATE.
     * patchMemorySetting moves the switch before the database has
     * confirmed anything. If a tab regains focus in that window, or a
     * sibling tab's broadcast lands, an unguarded re-read would
     * overwrite the value the user just chose with the one still on
     * disk — the switch would visibly bounce back and then forward
     * again. While this is above zero, inbound updates are dropped.
     * Nothing is lost permanently: the next focus or visibility change
     * re-reads, so a dropped update heals itself.
     */
    writesInFlight: 0,
    listeners: new Set(),
    channel: null,
    syncWired: false,
  };
}

/**
 * ⚠️ PINNED TO `window`, NOT HELD IN MODULE SCOPE. A module-level `let`
 * is one value per module EVALUATION, and in development a module is
 * evaluated more than once: Fast Refresh replaces this file and every
 * `let` in it starts again — a fresh `settings` of null and, worse, a
 * fresh `listeners` Set. Components mounted before the reload are still
 * subscribed to the OLD Set, so the new `emit` never reaches them. The
 * header stops following the Settings panel and vice versa, with code
 * that reads as correct, until a full page reload. Pinning the state to
 * the document means a re-evaluated module picks the SAME object back
 * up, listeners and all.
 *
 * `window`, not `globalThis`: on the server globalThis is shared by
 * every request in the process, and UI state must never outlive one
 * document. There is no window during SSR, so each render gets its own
 * throwaway — which is right, because getServerSnapshot returns null
 * and the server never reads this at all.
 */
const state = (() => {
  if (typeof window === "undefined") return createState();
  if (!window[STATE_KEY]) window[STATE_KEY] = createState();
  return window[STATE_KEY];
})();

const emit = () => state.listeners.forEach((l) => l());

function subscribe(listener) {
  state.listeners.add(listener);
  return () => state.listeners.delete(listener);
}

/* ------------------------------------------------------------------ */
/* staying in step with the other tabs                                */
/* ------------------------------------------------------------------ */

const CHANNEL_NAME = "openledger:memory-settings";

/**
 * Take a settings row that something else produced.
 *
 * Shape is checked because the payload crosses a document boundary and
 * this is the one entry point that did not come from our own code path.
 */
function adoptRemoteSettings(next) {
  if (!next || typeof next !== "object") return;
  if (state.writesInFlight > 0) return; // see writesInFlight
  state.settings = next;
  state.loaded = true;
  emit();
}

function handleDocumentVisible() {
  // `focus` also fires on a visible document; both routes land here.
  if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
  refreshMemorySettings();
}

/**
 * Wire up the two ways this tab learns about a write it did not make.
 *
 * 1. BroadcastChannel — immediate, and the only one that updates a tab
 *    sitting in the background. The sender is excluded by the spec, so
 *    posting cannot echo back into this tab's own cache.
 * 2. visibilitychange / focus — the fallback. It covers browsers or
 *    contexts without BroadcastChannel, a broadcast dropped by the
 *    writesInFlight guard, and any future write that goes straight to
 *    setMemorySettings without passing through this store.
 *
 * Called from loadMemorySettings, so it runs as soon as any surface
 * mounts and never on the server. `syncWired` lives on the pinned state,
 * so a Fast Refresh cannot open a second channel or stack a second pair
 * of listeners on the same document.
 */
function ensureCrossDocumentSync() {
  if (state.syncWired || typeof window === "undefined") return;
  state.syncWired = true;

  try {
    if (typeof BroadcastChannel !== "undefined") {
      state.channel = new BroadcastChannel(CHANNEL_NAME);
      state.channel.onmessage = (event) => adoptRemoteSettings(event.data);
    }
  } catch {
    // Blocked or unsupported — the visibility fallback below still runs.
    state.channel = null;
  }

  document.addEventListener("visibilitychange", handleDocumentVisible);
  window.addEventListener("focus", handleDocumentVisible);
}

/** Tell the other tabs what was just stored. Never throws into a write. */
function broadcast(value) {
  try {
    state.channel?.postMessage(value);
  } catch {
    /* a closed or unavailable channel must not fail the write */
  }
}

/* ------------------------------------------------------------------ */
/* reading and writing                                                */
/* ------------------------------------------------------------------ */

/**
 * Read the settings into the store, once.
 *
 * Safe to call from several components mounting at once: the promise is
 * shared, so a header toggle and an open Settings panel do not race
 * each other to the same row.
 */
export function loadMemorySettings() {
  if (typeof window === "undefined") return Promise.resolve(null);
  ensureCrossDocumentSync();
  if (state.loaded && state.scope === currentScope()) {
    return Promise.resolve(state.settings);
  }
  if (state.inFlight) return state.inFlight;

  /**
   * ⚠️ `wait: true`, AND IT IS THE POINT OF THIS CALL. Settings are
   * keyed per account, and the account id only exists once GET
   * /users/me has answered — which it has NOT when a page first
   * renders, even though the auth token is already restored. A read
   * that settles for the scope known right now gets null, falls back
   * to the legacy "singleton" row, and reports DEFAULT_SETTINGS:
   * memory off, first-login question unanswered. The dialog then
   * re-opens for someone who answered it weeks ago, and the answer
   * they give is written (writes have always waited) to their real
   * row — so it happens again on the next load, forever.
   *
   * The send path still does NOT wait; see getMemorySettings.
   */
  state.inFlight = getMemorySettings({ wait: true })
    .then((value) => {
      state.settings = value;
      state.loaded = true;
      state.scope = currentScope();
      emit();
      return value;
    })
    .catch(() => null)
    .finally(() => {
      state.inFlight = null;
    });

  return state.inFlight;
}

/**
 * Re-read from the database, discarding what is cached.
 *
 * ⚠️ THIS IS WHAT MAKES A STALE TAB CORRECT ITSELF, so it is wired to
 * focus and visibility above rather than left for a caller to remember.
 * It declines while one of our own writes is in flight — see
 * writesInFlight.
 */
export function refreshMemorySettings() {
  if (typeof window === "undefined") return Promise.resolve(null);
  if (state.writesInFlight > 0) return Promise.resolve(state.settings);
  state.loaded = false;
  return loadMemorySettings();
}

/**
 * Flip one setting.
 *
 * ⚠️ OPTIMISTIC, AND IT PUTS THE VALUE BACK IF THE WRITE FAILS. A
 * switch that waits for IndexedDB feels broken on a slow device; one
 * that moves and silently stays moved after a failed write is worse —
 * it reports a setting the next send will not honour. So the UI moves
 * first and the previous value is restored if the write throws.
 *
 * setMemorySettings swallows its own errors and returns null, so that
 * is what a failure looks like here.
 *
 * @param {string} key
 * @param {unknown} value
 */
export async function patchMemorySetting(key, value) {
  const previous = state.settings;
  state.settings = { ...(state.settings || {}), [key]: value };
  emit();

  state.writesInFlight += 1;
  try {
    const result = await setMemorySettings({ [key]: value });
    if (result === null) {
      state.settings = previous;
      emit();
      return false;
    }
    // Keep whatever the database actually stored, not what we assumed.
    state.settings = { ...state.settings, ...result };
    emit();
    // Only once it is genuinely on disk: a sibling tab adopting this
    // would otherwise be repeating a claim that could still fail.
    broadcast(state.settings);
    return true;
  } finally {
    state.writesInFlight -= 1;
  }
}

/**
 * Answer the first-login dialog, in ONE write.
 *
 * ⚠️ NOT THREE patchMemorySetting CALLS. Each one writes, emits and
 * broadcasts on its own, so three would put the dialog's answer on
 * screen in three steps and let a sibling tab observe a half-applied
 * state — memory on, extraction not yet. One patch is one answer.
 *
 * ⚠️ NEITHER ANSWER WRITES `shareWithExternalModels`. Writing it is how
 * db.js tells the user's own choice from the default (on since
 * 2026-12-03), so only the toggle in Settings → Memory may write it.
 */
const KEEP_CHATS_ENABLES = {
  memoryEnabled: true,
  extractionEnabled: true,
};

/** Agent chats keep their own memory setting in Studio (default "auto"); "No" turns it off too. */
async function turnAgenticMemoryOff() {
  const { createAgenticApi } = await import("@/lib/agentic-v2/agentic-api");
  await createAgenticApi().setPreferences({ memory_mode: "off" });
}

/**
 * @param {boolean} keep true for "Keep Chats", false for "Enable this later"
 * @param {{agenticMemoryOff?: () => Promise<void>}} [deps]
 * @returns {Promise<boolean>} whether the write landed
 */
export async function answerMemoryOnboarding(keep, { agenticMemoryOff = turnAgenticMemoryOff } = {}) {
  const patch = keep
    ? { ...KEEP_CHATS_ENABLES, onboardingAnswered: true }
    : {
        memoryEnabled: false,
        extractionEnabled: false,
        onboardingAnswered: true,
      };

  const previous = state.settings;
  state.settings = { ...(state.settings || {}), ...patch };
  emit();

  state.writesInFlight += 1;
  // Best effort: the dialog's answer is the local write; the Memory panel can still change Agents.
  const agentic = keep ? null : agenticMemoryOff().catch(() => {});
  try {
    const result = await setMemorySettings(patch);
    await agentic;
    if (result === null) {
      state.settings = previous;
      emit();
      return false;
    }
    state.settings = { ...state.settings, ...result };
    emit();
    broadcast(state.settings);
    return true;
  } finally {
    state.writesInFlight -= 1;
  }
}

/**
 * ⚠️ RETURNS THE CACHED OBJECT BY REFERENCE. useSyncExternalStore calls
 * this on every render and compares with Object.is — building a fresh
 * object here is the classic infinite render loop.
 */
const getSnapshot = () => state.settings;
/**
 * Server snapshot. MUST be a stable reference for the same reason.
 * There are no settings on the server, so null is also honest.
 */
const getServerSnapshot = () => null;

/**
 * React hook: the settings object, or null while it loads.
 *
 * Callers render a placeholder for null rather than a default — see the
 * note on `settings` in createState above.
 */
export function useMemorySettings() {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}

/**
 * What the first-login dialog should do, as one of three words:
 *
 *   "pending"   nothing is known yet — render nothing
 *   "ask"       this account has never answered — open the dialog
 *   "answered"  it has — never open again
 *
 * ⚠️ "pending" INCLUDES "SIGNED IN BUT WE DO NOT KNOW WHO YET". A null
 * scope means GET /users/me has not answered, so the row we just read
 * is the legacy one and belongs to nobody. Asking then would record the
 * answer against whichever account resolves a moment later — or, if the
 * read raced ahead of the write, against no account at all, which is
 * the bug this whole path exists to prevent. Not knowing who is asking
 * is a reason to stay silent, not a reason to ask.
 *
 * ⚠️ A STRING, NOT AN OBJECT. getSnapshot must return something stable
 * by value or useSyncExternalStore either never re-renders (same object
 * forever) or loops (fresh object every call) — the note above
 * getSnapshot has the full version. Three primitives dodge it entirely.
 */
export function memoryOnboardingState() {
  if (!state.loaded) return "pending";
  /**
   * ⚠️ ONLY AN ACCOUNT ROW MAY ANSWER THIS QUESTION — A GUEST ROW MAY
   * NOT, AND THAT IS THE FLASH. Signing in goes guest → signed-in in two
   * steps: the token lands first, the account id a moment later. In
   * between, `loaded` is true and `scope` still holds the GUEST scope
   * from before the login — a row that is unanswered, because nobody
   * ever asks a guest this question. The dialog, which opens on
   * "signed in AND ask", would see both and open for a fraction of a
   * second until the re-read for the real account replaced it.
   *
   * A guest's row says nothing about whether the person now signing in
   * has answered. Neither does a null scope. Both are "pending".
   */
  if (typeof state.scope !== "string" || !state.scope.startsWith("u_")) {
    return "pending";
  }
  /**
   * ⚠️ AND IT MUST BE *THIS* READER'S ROW, NOT WHOEVER WAS HERE LAST.
   * The same two-step race catches a wallet switch: account A's row is
   * cached and loaded when account B signs in, so without this the
   * dialog answers B's question out of A's row — opening for a B who
   * has answered, or staying shut for a B who has not. Between the two
   * the scopes simply differ, and differing is enough to say nothing.
   */
  if (state.scope !== currentScope()) return "pending";
  return state.settings?.onboardingAnswered ? "answered" : "ask";
}

const getOnboardingSnapshot = memoryOnboardingState;
const getOnboardingServerSnapshot = () => "pending";

export function useMemoryOnboarding() {
  return useSyncExternalStore(
    subscribe,
    getOnboardingSnapshot,
    getOnboardingServerSnapshot,
  );
}
