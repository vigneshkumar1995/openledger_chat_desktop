"use client";

/**
 * The recording tracker: while the user dictates, a frosted-glass overlay
 * over the composer's whole toolbar row (the controls stay faintly visible
 * underneath, blurred, and cannot be used) with a red dot, the elapsed
 * time, level bars across the free width and the Stop button at the right.
 * Used by Quick Chat (components/chat/thread.jsx), Agentic Chat
 * (components/agentic-v2/composer.jsx) and Compare
 * (components/council/council-screen.jsx).
 *
 * Placement is the caller's: render it inside a `relative` wrapper around
 * the toolbar row and mark the row `inert` meanwhile. Mount it only while
 * recording: mounting opens the read-only level meter and unmounting
 * releases the microphone (lib/chat/use-mic-level.js). What Stop does stays
 * with each composer (all three keep the words, none sends).
 */

import { useSyncExternalStore } from "react";
import { Square } from "lucide-react";
import { useTranslation } from "react-i18next";
import { MIC_FLOOR, useMicLevel } from "@/lib/chat/use-mic-level";

const REDUCE_QUERY = "(prefers-reduced-motion: reduce)";
function subscribeReduce(onChange) {
  const mq = window.matchMedia?.(REDUCE_QUERY);
  mq?.addEventListener?.("change", onChange);
  return () => mq?.removeEventListener?.("change", onChange);
}
const readReduce = () => Boolean(window.matchMedia?.(REDUCE_QUERY)?.matches);

/** 65 -> "1:05". */
export function formatElapsed(seconds) {
  const s = Math.max(0, Math.floor(Number(seconds) || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/**
 * @param {{stopLabel?: string, onStop?: () => void, getStream?: () => Promise<MediaStream|null>, activity?: object, className?: string}} props
 *   className: the row's padding and bottom corner radius; getStream: the
 *   stream the bars read (default: a new capture); activity: the
 *   recogniser's reports, which draw the bars on phones and tablets instead
 *   of a second capture (lib/chat/speech-activity.js)
 */
export function DictationTracker({ stopLabel, onStop, getStream, activity, className = "" }) {
  const { t } = useTranslation("common");
  const reducedMotion = useSyncExternalStore(subscribeReduce, readReduce, () => false);
  const { bars, seconds, live } = useMicLevel({ getStream, reducedMotion, activity });
  const label = t("dictation.recording", "Recording…");

  return (
    <div
      data-testid="dictation-tracker"
      data-live={live ? "true" : "false"}
      // Frosted glass in the box's own colour: the toolbar shows through, blurred.
      className={`absolute inset-0 z-10 flex items-center gap-3 bg-surface/70 backdrop-blur-[3px] ${className}`}
    >
      {/* Announced once; the ticking timer is not read out every second. */}
      <span role="status" className="sr-only">
        {label}
      </span>
      <span aria-hidden className="relative flex h-2.5 w-2.5 shrink-0">
        <span className="absolute inline-flex h-full w-full rounded-full bg-danger/60 motion-safe:animate-ping" />
        <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-danger" />
      </span>
      <span aria-hidden data-testid="dictation-elapsed" className="shrink-0 text-sm font-semibold tabular-nums text-ink">
        {formatElapsed(seconds)}
      </span>
      <div aria-hidden className="flex h-5 min-w-0 flex-1 items-center justify-end gap-[3px] overflow-hidden">
        {bars.map((level, i) => (
          <span
            key={i}
            data-testid="dictation-bar"
            className="w-[3px] shrink-0 rounded-full bg-ink/80"
            // A silent bar is a dot (3px tall, as wide as it is high).
            style={{ height: level <= MIC_FLOOR ? "3px" : `max(3px, ${Math.round(level * 100)}%)` }}
          />
        ))}
      </div>
      {onStop ? <RecordingStopButton label={stopLabel} onClick={onStop} /> : null}
    </div>
  );
}

/**
 * The Stop button at the right end of the recording overlay, in all three
 * composers. It sits exactly over Send (covered while recording), so it is
 * Send's size (36px) and SOLID underneath its red tint: a see-through Stop
 * let Send's dark circle show as a muddy halo. No pulsing halo either: the
 * tracker's red dot already says "recording".
 */
export function RecordingStopButton({ label, onClick }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className="group relative grid h-9 w-9 shrink-0 place-items-center rounded-full bg-surface text-danger"
    >
      <span aria-hidden className="absolute inset-0 rounded-full bg-danger/15 transition group-hover:bg-danger/25" />
      <Square className="relative h-3 w-3 fill-current" />
    </button>
  );
}
