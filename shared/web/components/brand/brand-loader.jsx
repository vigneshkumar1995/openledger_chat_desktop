/**
 * The heyOpen pixel-build loader — a large, centred brand animation for
 * full-screen waits (the waitlist sign-in hand-off: /waitlist-callback →
 * /waitlist-finish).
 * ------------------------------------------------------------------
 * The artwork (lib/auth/heyopen-pixel-build.lottie.json, supplied
 * 2026-11-25) is 200×200, 60fps, 216 frames (3.6s): 185 orange pixels
 * build the heyOpen mark, hold, then dissolve. Brand orange #F26824, so
 * it reads on both themes with no theme branch.
 *
 * ⚠️ THE CANVAS IS SCALED UP AND CROPPED, ON PURPOSE. The mark only fills
 * the middle ~45% of the 200-unit canvas (x 53–144, y 62–137, centred on
 * ~(99,99)). Drawn edge to edge, a 440px box would show a ~200px logo
 * floating in empty margin. The canvas is rendered at CANVAS_SCALE × the
 * box and clipped, so the mark itself fills ~75% of the box. Only empty
 * margin is cut — nothing is drawn outside the mark's bounds.
 *
 * ⚠️ LAZY, AND NOTHING WAITS FOR IT. On /waitlist-callback Clerk's
 * callback must win its redirect race (see that page's header); this
 * loader is a fire-and-forget chunk fetch that renders an empty box of
 * the same size until it arrives, so there is no layout shift and no
 * effect on the auth flow.
 *
 * Reduced motion: a still frame of the finished mark instead of the loop.
 */

"use client";

import dynamic from "next/dynamic";
import { useSyncExternalStore } from "react";

const Player = dynamic(() => import("./brand-loader-player"), { ssr: false });

/** How much larger than its box the 200-unit canvas is drawn. */
const CANVAS_SCALE = 1.65;

const REDUCE_QUERY = "(prefers-reduced-motion: reduce)";
function subscribeReduce(onChange) {
  const mq = window.matchMedia(REDUCE_QUERY);
  mq.addEventListener("change", onChange);
  return () => mq.removeEventListener("change", onChange);
}
const readReduce = () => window.matchMedia(REDUCE_QUERY).matches;

export function BrandLoader({ className = "" }) {
  const reduce = useSyncExternalStore(subscribeReduce, readReduce, () => false);
  const inset = `${((CANVAS_SCALE - 1) / 2) * -100}%`;

  return (
    <div
      aria-hidden
      data-brand-loader
      className={`relative aspect-square w-[clamp(240px,60vmin,440px)] overflow-hidden ${className}`}
    >
      <div
        className="absolute"
        style={{ inset, width: `${CANVAS_SCALE * 100}%`, height: `${CANVAS_SCALE * 100}%` }}
      >
        <Player still={reduce} />
      </div>
    </div>
  );
}
