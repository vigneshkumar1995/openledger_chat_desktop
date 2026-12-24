/**
 * Where the composer's box is, for anything that must keep clear of it.
 * ------------------------------------------------------------------
 * The composer lives deep inside Thread (and Council, and Agentic Chat);
 * the support widget is mounted up in the provider tree, in a different
 * branch entirely. This is the seam between them — the same
 * useSyncExternalStore pattern as composer-expand-store, rather than
 * threading a prop through everything in between.
 *
 * ⚠️ IT PUBLISHES A FACT, IT DOES NOT COMMAND ANYONE. The reader DERIVES
 * its own position from this rectangle. Nothing here knows what a
 * floating button is, or that one exists.
 *
 * ⚠️ THE SNAPSHOT IS A CACHED OBJECT, REPLACED ONLY WHEN A NUMBER
 * CHANGES, and that is the only safe shape for this.
 * useSyncExternalStore compares snapshots by IDENTITY, which leaves two
 * ways to get it wrong: a getSnapshot that builds `{...}` fresh on every
 * call returns a new object every time and re-renders forever, while one
 * that mutates a single object in place never re-renders at all. Build a
 * new frozen object on real change, hand out the same one in between,
 * and both failure modes are gone.
 *
 * Coordinates are CSS pixels in the VIEWPORT frame, which is the frame a
 * `position: fixed` reader works in. The snapshot is `null` when no
 * composer is mounted — that is how a page without one (/home, /feed,
 * settings) says "nothing to avoid", and it is why `null` and "a box at
 * the origin" must not be conflated.
 */

"use client";

import { useSyncExternalStore } from "react";

/** @type {{top:number,right:number,bottom:number,left:number}|null} */
let bounds = null;
const listeners = new Set();

const subscribe = (listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/**
 * Publish the composer's measured box, or `null` once it is gone.
 *
 * ⚠️ ROUNDED, AND THAT IS NOT COSMETIC. A ResizeObserver reports
 * fractional pixels, and a sub-pixel jitter of 0.0001px would count as a
 * change and re-render every reader on every animation frame while the
 * composer's grow transition runs. Whole pixels are all the precision a
 * clearance offset can use.
 *
 * @param {{top:number,right:number,bottom:number,left:number}|null} box
 */
export function setComposerBounds(box) {
  if (!box) {
    if (bounds === null) return;
    bounds = null;
    listeners.forEach((l) => l());
    return;
  }
  const next = {
    top: Math.round(box.top),
    right: Math.round(box.right),
    bottom: Math.round(box.bottom),
    left: Math.round(box.left),
  };
  if (
    bounds &&
    bounds.top === next.top &&
    bounds.right === next.right &&
    bounds.bottom === next.bottom &&
    bounds.left === next.left
  ) {
    return;
  }
  bounds = Object.freeze(next);
  listeners.forEach((l) => l());
}

/**
 * The composer's box in viewport coordinates, or `null` if there is none.
 *
 * The reference is stable between real changes, so a reader may use it
 * as a dependency directly.
 */
export function useComposerBounds() {
  // The server has no layout, so it reports "no composer" — the reader
  // is a client-only overlay anyway, and claiming a measurement would
  // mismatch hydration.
  return useSyncExternalStore(subscribe, () => bounds, () => null);
}
