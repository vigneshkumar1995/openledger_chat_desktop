"use client";

/**
 * A small audio player with a waveform (R1 M7): play/pause, the waveform
 * as the seek bar, elapsed / total time.
 *
 * The waveform is read from the file itself only for short clips
 * (≤ WAVEFORM_MAX_S), decoded at a low sample rate and thrown away once
 * the bars are computed, so a 10-minute podcast never sits in memory as
 * raw audio. Longer files, or a file the browser can't fetch, get an even
 * placeholder shape. The <audio> element does the playing either way.
 */

import { useEffect, useRef, useState } from "react";
import { Pause, Play } from "lucide-react";

export const BARS = 48;
export const WAVEFORM_MAX_S = 180;
const DECODE_RATE = 8000;

/** Stable pseudo-peaks from a string, so a placeholder doesn't jump between renders. */
export function placeholderPeaks(seed = "", n = BARS) {
  let h = 2166136261;
  for (const ch of String(seed)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  const out = [];
  for (let i = 0; i < n; i += 1) {
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    const r = ((h >>> 0) % 1000) / 1000;
    out.push(0.25 + 0.6 * r * Math.sin((Math.PI * (i + 1)) / (n + 1)));
  }
  return out;
}

/** Peaks (0–1) of the first channel in `n` buckets. */
export function peaksOf(samples, n = BARS) {
  const len = samples?.length || 0;
  if (!len) return [];
  const size = Math.max(1, Math.floor(len / n));
  const out = [];
  let max = 0;
  for (let b = 0; b < n; b += 1) {
    let peak = 0;
    const end = Math.min(len, (b + 1) * size);
    for (let i = b * size; i < end; i += 1) {
      const v = Math.abs(samples[i]);
      if (v > peak) peak = v;
    }
    out.push(peak);
    if (peak > max) max = peak;
  }
  return max > 0 ? out.map((p) => Math.max(0.06, p / max)) : out.map(() => 0.06);
}

async function decodePeaks(src, signal) {
  const Offline = globalThis.OfflineAudioContext || globalThis.webkitOfflineAudioContext;
  if (!Offline) return null;
  // Same-origin cookies only: the asset route redirects to a signed storage URL that needs none.
  const res = await fetch(src, { signal, credentials: "same-origin" });
  if (!res.ok) return null;
  const bytes = await res.arrayBuffer();
  const ctx = new Offline(1, 1, DECODE_RATE);
  const audio = await ctx.decodeAudioData(bytes);
  return peaksOf(audio.getChannelData(0));
}

export function formatClock(s) {
  if (typeof s !== "number" || !Number.isFinite(s) || s < 0) return "0:00";
  const m = Math.floor(s / 60);
  const sec = Math.floor(s % 60);
  return `${m}:${String(sec).padStart(2, "0")}`;
}

export function AudioPlayer({ src, title = "Audio", seed, durationS = null, className = "" }) {
  const audio = useRef(null);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  // The saved length shows at once; the file's own metadata replaces it on load.
  const [duration, setDuration] = useState(() => (Number(durationS) > 0 ? Number(durationS) : 0));
  const [peaks, setPeaks] = useState(() => placeholderPeaks(seed || src));
  const [error, setError] = useState(false);

  useEffect(() => {
    if (!duration || duration > WAVEFORM_MAX_S || !src) return undefined;
    const ctl = new AbortController();
    decodePeaks(src, ctl.signal)
      .then((p) => {
        if (!ctl.signal.aborted && p?.length) setPeaks(p);
      })
      .catch(() => {});
    return () => ctl.abort();
  }, [src, duration]);

  const toggle = () => {
    const el = audio.current;
    if (!el) return;
    if (el.paused) {
      const p = el.play();
      // BUG-181: pausing before playback has started rejects play() with an AbortError; that is a stop, not a failure.
      if (p?.catch) p.catch((err) => err?.name !== "AbortError" && setError(true));
    } else el.pause();
  };
  const seek = (e) => {
    const el = audio.current;
    if (!el || !duration) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = (e.clientX - rect.left) / (rect.width || 1);
    el.currentTime = Math.max(0, Math.min(duration, x * duration));
    setTime(el.currentTime);
  };
  const onKey = (e) => {
    const el = audio.current;
    if (!el || !duration) return;
    if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
      e.preventDefault();
      el.currentTime = Math.max(0, Math.min(duration, el.currentTime + (e.key === "ArrowRight" ? 5 : -5)));
      setTime(el.currentTime);
    }
  };
  const done = duration ? time / duration : 0;

  return (
    <div className={`flex items-center gap-3 ${className}`} data-testid="audio-player">
      <audio
        ref={audio}
        src={src}
        preload="metadata"
        onPlay={() => {
          setPlaying(true);
          setError(false);
        }}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
        onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => { const d = e.currentTarget.duration; if (Number.isFinite(d) && d > 0) setDuration(d); }}
        onError={() => setError(true)}
        className="hidden"
      />
      <button
        type="button"
        onClick={toggle}
        aria-label={playing ? `Pause ${title}` : `Play ${title}`}
        className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-accent text-on-accent transition hover:bg-accent-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-1"
        data-testid="audio-play"
      >
        {playing ? <Pause className="h-4 w-4 fill-current" /> : <Play className="h-4 w-4 translate-x-px fill-current" />}
      </button>
      <div
        role="slider"
        tabIndex={0}
        aria-label={`Position in ${title}`}
        aria-valuemin={0}
        aria-valuemax={Math.round(duration) || 0}
        aria-valuenow={Math.round(time)}
        aria-valuetext={`${formatClock(time)} of ${formatClock(duration)}`}
        onClick={seek}
        onKeyDown={onKey}
        className="flex h-10 min-w-0 flex-1 cursor-pointer items-center gap-[2px] rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        data-testid="audio-waveform"
      >
        {peaks.map((p, i) => (
          <span key={i} aria-hidden className={`block min-w-[2px] flex-1 rounded-full ${i / peaks.length < done ? "bg-accent" : "bg-line-strong"}`} style={{ height: `${Math.round(p * 100)}%` }} />
        ))}
      </div>
      <span className="shrink-0 text-[11px] tabular-nums text-muted" data-testid="audio-time">
        {error ? "Can't play" : `${formatClock(time)} / ${formatClock(duration)}`}
      </span>
    </div>
  );
}
