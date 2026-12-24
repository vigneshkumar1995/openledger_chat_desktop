"use client";

/**
 * Octo's mark and the octopus loader, for team rooms (plan §3.7).
 * ------------------------------------------------------------------
 * The web twin of the phone app's octo-loader, as in the UI update's
 * components/chat/octo-loader.jsx; when that lands on this branch, these
 * can be replaced by imports from it. CSS keyframes only: no timers, no
 * per-frame JavaScript, so a room with several working agents costs the
 * main thread nothing.
 */

import { memo, useId } from "react";
import { OCTO_MARK_PATH } from "./octo-mark-path";
import styles from "./octo.module.css";

/** The octopus mark with its two eyes. */
export const OctoMark = memo(function OctoMark({ size = 22, className = "" }) {
  // One gradient id per instance: two marks sharing an id both lose their fill when the first unmounts.
  const id = `octo-${useId().replace(/[^A-Za-z0-9_-]/g, "")}`;
  return (
    <svg width={size} height={size * 0.991} viewBox="0 0 100 99.1" aria-hidden="true" focusable="false" className={className}>
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0.6" y2="1">
          <stop offset="0" stopColor="#ffa060" />
          <stop offset="0.45" stopColor="#ff5500" />
          <stop offset="1" stopColor="#e04000" />
        </linearGradient>
      </defs>
      <path fill={`url(#${id})`} d={OCTO_MARK_PATH} />
      <circle cx="40" cy="30" r="5.2" fill="#fff" />
      <circle cx="60" cy="30" r="5.2" fill="#fff" />
      <circle cx="41" cy="31" r="2.6" fill="#2a1610" />
      <circle cx="61" cy="31" r="2.6" fill="#2a1610" />
    </svg>
  );
});

/** The swaying octopus with rippling dots (decorative: the line beside it carries the words). */
export const OctoLoader = memo(function OctoLoader({ size = 18 }) {
  return (
    <span aria-hidden="true" className="inline-flex items-center gap-1.5" data-octo-loader>
      <span className={styles.sway}>
        <span className={styles.bob}>
          <OctoMark size={size} />
        </span>
      </span>
      <span className="inline-flex h-3 items-center gap-[3px]">
        {[0, 1, 2].map((i) => (
          <span key={i} className={styles.dot} style={{ animationDelay: `${i * 0.224}s` }} />
        ))}
      </span>
    </span>
  );
});
