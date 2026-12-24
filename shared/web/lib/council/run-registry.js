/**
 * Council runs that outlive the screen that started them.
 * ------------------------------------------------------------------
 * ⚠️ WHY THIS EXISTS. A council turn used to be owned by
 * components/council/council-screen.jsx: the AbortControllers sat in a
 * ref, the growing text sat in `turns` state, and an unmount cleanup
 * called abortAll(). So leaving /compare — or merely opening another
 * council conversation, which also called abortAll() — killed every
 * member and judge stream mid-answer. The cards came back reading "No
 * image from this model", which is indistinguishable from a model that
 * genuinely returned nothing.
 *
 * Both halves of that had to move, not just the abort. Deleting the
 * abort alone would leave the streams running into `setTurns` on an
 * unmounted component, where React drops the update: the request would
 * survive and the answer would still be lost. So the run owns BOTH the
 * controllers and the accumulated turns, and the screen becomes a
 * subscriber that can come and go.
 *
 * ⚠️ IT NEVER ABORTS ON ITS OWN. Nothing here is wired to a lifecycle.
 * The only ways a stream stops are stopRun/stopMember/stopJudge — the ■
 * buttons — and the model finishing. If you find yourself adding an
 * abort to a cleanup function, you are re-introducing the bug.
 *
 * ⚠️ PER TAB, like the other module stores in this codebase. A run
 * started in one tab is invisible to another; the completed answer
 * reaches them through the conversation repository instead.
 *
 * ⚠️ KEYED BY CONVERSATION ID, WHICH ALWAYS EXISTS BY THEN. council-
 * screen's send() awaits repo.create() before it builds the turn, so
 * unlike Classic Chat there is no draft-id window to bridge. A council
 * whose create() FAILED runs under UNSAVED_KEY: it still streams, and
 * it still restores while the tab lives, but it cannot be persisted
 * because there is no conversation to persist it into.
 */

import { runCouncilTurn } from "./run";
import { turnsToStored } from "./turns";
import { endSlowResponse, touchSlowResponse } from "@/lib/chat/slow-response";
import { getConversationRepository } from "@/lib/chat/conversation-repository";
import { setGeneration } from "@/lib/generation/active-generations";
import { setLiveConversation } from "@/lib/chat/live-conversations";

/** Runs in flight (and just-finished ones), by conversation id. */
const runs = new Map();

/** Where a council runs when its conversation could not be created. */
export const UNSAVED_KEY = "__council_unsaved__";

/**
 * What a Compare run is generating, for the leave warning: video beats
 * image beats text, as Quick Chat's does.
 */
export function compareGenerationKind(members) {
  const kinds = (members || []).map((m) => m?.kind);
  if (kinds.includes("video")) return "video";
  if (kinds.includes("image")) return "image";
  return "text";
}

/**
 * ⚠️ REPORTED FROM HERE, NOT FROM THE SCREEN (2026-12-11). The run outlives
 * the screen, so tab close / refresh / Log out must keep being warned
 * about after the reader has moved to another chat or page. In-app
 * navigation is never held (lib/generation/active-generations.js).
 */
const generationId = (key) => `compare:${key}`;

function entryFor(key) {
  return key ? runs.get(key) || null : null;
}

function emit(key) {
  const entry = runs.get(key);
  if (!entry) return;
  for (const fn of entry.subscribers) {
    try {
      fn();
    } catch {
      /* a bad subscriber must not stop the others, or the run */
    }
  }
}

/**
 * The turns of a run, live or just finished, or null.
 *
 * Returns the whole list rather than the one streaming turn: the screen
 * replaces its state with this, and a partial list would blank the
 * conversation's history while an answer arrives.
 *
 * @param {string} key conversation id
 * @returns {{turns: object[], running: boolean, ctx: object|null}|null}
 */
export function getRun(key) {
  const entry = entryFor(key);
  if (!entry) return null;
  return { turns: entry.turns, running: entry.running, ctx: entry.ctx };
}

/** True while this conversation has a stream in flight. */
export function isRunning(key) {
  return Boolean(entryFor(key)?.running);
}

/**
 * Watch a conversation's run. Returns an unsubscribe.
 *
 * ⚠️ UNSUBSCRIBING DOES NOT STOP ANYTHING. That is the whole point: a
 * screen that unmounts stops listening, and the run carries on.
 */
export function subscribe(key, fn) {
  if (!key || typeof fn !== "function") return () => {};
  let entry = runs.get(key);
  if (!entry) {
    /* Subscribing before the run starts is normal — the screen mounts
       first. A placeholder keeps the subscriber attached so it does not
       miss the first emit. */
    entry = { turns: null, running: false, ctx: null, controllers: null, subscribers: new Set() };
    runs.set(key, entry);
  }
  entry.subscribers.add(fn);
  return () => {
    /**
     * ⚠️ READ THE CURRENT ENTRY, NEVER THE CAPTURED ONE. The screen
     * subscribes BEFORE anything is asked, so this closure is created
     * over a placeholder. An earlier version tested that captured
     * object — which stays `running: false, turns: null` forever — so
     * unsubscribing deleted the live run that had replaced it, and the
     * answer vanished the moment the screen unmounted. Exactly the bug
     * this module exists to fix, re-introduced by its own bookkeeping.
     */
    const current = runs.get(key);
    if (!current) return;
    current.subscribers.delete(fn);
    /* A placeholder nobody watches and nothing is running in is litter. */
    if (!current.running && !current.turns && current.subscribers.size === 0) {
      runs.delete(key);
    }
  };
}

/**
 * Begin a council turn that belongs to the conversation, not the screen.
 *
 * @param {string} key conversation id, or UNSAVED_KEY
 * @param {object} args
 * @param {object[]} args.turns  prior turns PLUS the new pending one
 * @param {object} args.ctx      what runCouncilTurn needs (see council-screen)
 * @param {object[]} args.members
 * @param {object|null} args.judge
 * @param {() => void} [args.onSettled] runs once the turn is over, in
 *   the tab that started it, for the things only a live screen can do
 *   (budget refresh, memory extraction). Never required for correctness.
 */
export function startRun(key, { turns, ctx, members, judge, onSettled } = {}) {
  const mapKey = key || UNSAVED_KEY;
  const existing = runs.get(mapKey);
  const controllers = {
    members: new Map(members.map((m) => [m.id, new AbortController()])),
    judge: new AbortController(),
  };

  /**
   * ⚠️ ONE ENTRY OBJECT PER KEY, MUTATED — never replaced. Subscribers
   * and the unsubscribe closures above are keyed off identity, and
   * swapping the object out from under them is what made a live run
   * collectable. A new question updates this entry; it does not create
   * a second one.
   */
  const entry = existing || { subscribers: new Set() };
  Object.assign(entry, {
    turns,
    running: true,
    ctx,
    controllers,
    turnId: ctx?.turnId || null,
  });
  runs.set(mapKey, entry);
  emit(mapKey);
  setGeneration(generationId(mapKey), compareGenerationKind(members));
  /* Nothing is saved until the run settles: keep its History row meanwhile (lib/chat/live-conversations.js). */
  if (mapKey !== UNSAVED_KEY) setLiveConversation(mapKey, "compare", true);
  /* Captured: `entry` is mutated in place, so entry.turnId always names the NEWEST turn. */
  const ownTurnId = entry.turnId;

  /**
   * ⚠️ THE ENTRY IS MUTATED IN PLACE; only `turns` gets a new identity.
   * `runs` keeps pointing at the same object, so the subscriber set
   * survives, while the array subscribers read is fresh on every token
   * — which is what makes React re-render.
   *
   * ⚠️ AND A SUPERSEDED RUN DROPS ITS UPDATES. Asking a second question
   * replaces this entry; the first run's streams may still deliver a
   * token or two afterwards, and applying those would edit the turn
   * list the reader has already moved past.
   */
  const patchTurn = (fn) => {
    const current = runs.get(mapKey);
    if (current !== entry) return;
    entry.turns = entry.turns.map((t) => (t.id === entry.turnId ? fn(t) : t));
    emit(mapKey);
  };

  /**
   * The long-wait watch for this Compare run, restarted by every member
   * delta and every judge delta — see lib/chat/slow-response.js. A run
   * where one column is still producing is not a stuck run, so ANY
   * column counts as a sign of life. Ends in the `finally` below,
   * whether the run finished, failed or was cancelled.
   *
   * Nothing here can stop the run: the registry owns the controllers
   * and only the reader's Stop touches them.
   */
  const slowKey = `compare:${mapKey}`;
  touchSlowResponse(slowKey);

  const onMember = (memberId, patch) => {
    touchSlowResponse(slowKey);
    return patchTurn((t) => ({
      ...t,
      members: t.members.map((m) => (m.id === memberId ? { ...m, ...patch } : m)),
    }));
  };
  const onJudge = (patch) => {
    touchSlowResponse(slowKey);
    return patchTurn((t) => ({ ...t, judge: { ...t.judge, ...patch } }));
  };

  (async () => {
    try {
      await runCouncilTurn({
        ...ctx,
        members,
        judge,
        memberSignal: (mid) => controllers.members.get(mid)?.signal,
        judgeSignal: controllers.judge.signal,
        onMember,
        onJudge,
      });
    } catch (err) {
      console.error("[council] run failed:", err);
    } finally {
      endSlowResponse(slowKey);
      const current = runs.get(mapKey);
      if (current && current.turnId === entry.turnId) {
        current.running = false;
        emit(mapKey);
        /* Only the run still current clears the report: a newer question
           in the same conversation has reported itself already. */
        if (current.turnId === ownTurnId) setGeneration(generationId(mapKey), null);
      }
      /**
       * ⚠️ PERSISTED HERE, NOT BY THE SCREEN. The whole point is that
       * the answer arrives while nobody is looking — if saving were the
       * screen's job it would simply not happen, and returning to the
       * conversation would show the question with no answer under it.
       */
      await persistQuietly(mapKey, entry.turns);
      /* Saved now (or never will be): History re-reads and shows the finished turn. */
      if (runs.get(mapKey) === entry && !entry.running) setLiveConversation(mapKey, "compare", false);
      try {
        onSettled?.();
      } catch {
        /* the extras are best-effort; the answer is already saved */
      }
    }
  })();
}

/** Save without ever letting a storage failure break a finished run. */
async function persistQuietly(key, turns) {
  if (!key || key === UNSAVED_KEY || !Array.isArray(turns) || !turns.length) return;
  try {
    await getConversationRepository().saveMessages(key, turnsToStored(turns));
  } catch (err) {
    console.error("[Compare] Failed to persist Compare turns:", err);
  }
}

/** Stop one member's stream — the card's ■. */
export function stopMember(key, memberId) {
  entryFor(key)?.controllers?.members?.get(memberId)?.abort();
}

/** Stop the judge's stream — the judge card's ■. */
export function stopJudge(key) {
  entryFor(key)?.controllers?.judge?.abort();
}

/**
 * Stop everything for this conversation.
 *
 * ⚠️ THE ONLY DELIBERATE ABORT, and it is never called from a cleanup.
 * It exists so the reader can stop a run, not so the framework can.
 */
export function stopRun(key) {
  const entry = entryFor(key);
  if (!entry?.controllers) return;
  for (const ctrl of entry.controllers.members.values()) ctrl.abort();
  entry.controllers.judge?.abort();
}

/** Forget a conversation's run — used when the conversation is deleted. */
export function clearRun(key) {
  const entry = entryFor(key);
  if (!entry) return;
  stopRun(key);
  runs.delete(key);
  setGeneration(generationId(key), null);
  setLiveConversation(key, "compare", false);
}

/** Test seam: drop everything. Never called by the app. */
export function __resetForTests() {
  for (const key of [...runs.keys()]) {
    try {
      stopRun(key);
    } catch {
      /* nothing to do */
    }
  }
  for (const key of runs.keys()) {
    setGeneration(generationId(key), null);
    setLiveConversation(key, "compare", false);
  }
  runs.clear();
}
