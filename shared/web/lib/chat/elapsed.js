/**
 * How long the run in flight has been running (client only)
 * ------------------------------------------------------------------
 * Lifted out of components/chat/assistant-work-header.jsx unchanged,
 * because the loading LINE and the loading TRAIL both have to say how
 * long the same wait has lasted, and two clocks are two answers. One
 * interval now serves every row on screen.
 */

"use client";

import { useState, useSyncExternalStore } from "react";

/**
 * Ticks while a run is in flight, for the live "Thinking · 6.96s".
 *
 * A SUBSCRIPTION, not state written from an effect. One interval serves
 * every row and is torn down when the last one unsubscribes.
 *
 * ⚠️ THE SNAPSHOT IS A STORED VALUE, NOT A READING OF THE CLOCK, AND
 * BUCKETING THE CLOCK IS NOT ENOUGH ON ITS OWN.
 *
 * React calls getSnapshot MORE THAN ONCE per render and compares the
 * results to check the value is cached. `Math.floor(Date.now() / 60)`
 * survives the identity comparison a raw `Date.now()` fails, but it is
 * still recomputed on every call — so the moment a 60ms boundary falls
 * between two of those calls the results differ, and React reports "The
 * result of getSnapshot should be cached to avoid an infinite loop". A
 * slow render is all it takes, which is why a long run was where it
 * showed up.
 *
 * So the interval writes the bucket here and getSnapshot only reads it:
 * the value cannot change between two calls, because it changes only
 * just before listeners are told about it.
 *
 * Date.now() is still what is read — once per tick rather than once per
 * call — so elapsed time stays wall-clock accurate. Counting interval
 * fires instead would drift, and would under-report badly in a
 * background tab where timers are throttled.
 */
const TICK_MS = 60;
const tickListeners = new Set();
let ticker = null;
let currentTick = 0;

function subscribeToTick(listener) {
  tickListeners.add(listener);
  if (!ticker) {
    // Seeded here so the first subscriber starts timing immediately.
    // Without it the store would answer 0 until the first interval
    // fired, and the clock would start a tick late.
    currentTick = Math.floor(Date.now() / TICK_MS);
    ticker = setInterval(() => {
      currentTick = Math.floor(Date.now() / TICK_MS);
      tickListeners.forEach((l) => l());
    }, TICK_MS);
  }
  return () => {
    tickListeners.delete(listener);
    if (tickListeners.size === 0 && ticker) {
      clearInterval(ticker);
      ticker = null;
    }
  };
}

const tickSnapshot = () => currentTick;
const tickServerSnapshot = () => 0;

/**
 * Seconds since this component first rendered.
 *
 * ⚠️ THE CLOCK IS ONLY READ THROUGH THE STORE. `Date.now()` during
 * render — a useState initializer included — is an impure call the
 * compiler rejects, so the start is captured from the first SNAPSHOT and
 * elapsed is the distance between two. Adjusting state during render is
 * the sanctioned way to seed from a value that only exists once
 * rendering has begun.
 */
export function useElapsedSeconds(active) {
  const tick = useSyncExternalStore(subscribeToTick, tickSnapshot, tickServerSnapshot);
  const [startTick, setStartTick] = useState(null);
  /**
   * Which run the current start belongs to. Bumped once per run, when
   * the clock is (re)started.
   *
   * ⚠️ IT IS THE RUN BOUNDARY EVERY OTHER PIECE OF TIMER STATE KEYS OFF.
   * The frozen wait used to be cleared by noticing the message had no
   * text yet, which is only a PROXY for "a new run began" — true today
   * because the runtime blanks the content first, and false the moment
   * a run starts with text still on screen. A failure rendered as text
   * or a branch swap does exactly that, and the previous run's number
   * would then be shown, unchanged, for the whole of the next one.
   * Counting runs states the thing directly.
   */
  const [runId, setRunId] = useState(0);

  // ⚠️ CLEARED WHEN THE RUN ENDS, so a SECOND run on the same message —
  // a retry, or a regenerate in place — starts from now rather than from
  // the first run's start. While the timer was merely live this was
  // invisible; now that its value is frozen and kept, a stale start
  // would freeze a wrong number and leave it on screen.
  if (!active && startTick !== null) setStartTick(null);
  if (active && startTick === null && tick) {
    setStartTick(tick);
    setRunId((n) => n + 1);
  }

  const elapsed =
    !active || startTick === null ? null : ((tick - startTick) * TICK_MS) / 1000;
  return { elapsed, runId };
}
