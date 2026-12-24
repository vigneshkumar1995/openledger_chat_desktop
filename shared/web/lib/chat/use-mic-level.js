/**
 * How loud the microphone is, as a scrolling history of bars, while a
 * dictation tracker is on screen.
 * ------------------------------------------------------------------
 * The browser's SpeechRecognition (lib/chat/use-dictation.js and
 * assistant-ui's dictation adapter) never exposes the audio, so the level
 * comes from a second, read-only stream: getUserMedia -> AnalyserNode.
 * Nothing is recorded, kept or sent anywhere.
 *
 * The hook is live for as long as the component using it is mounted (the
 * tracker is mounted only while recording), so a fresh mount is a fresh
 * session and unmounting releases the microphone: tracks stopped and the
 * AudioContext closed.
 *
 * No microphone (unsupported, refused, or no device): `live` is false and
 * the bars breathe gently instead, so the tracker still says "recording".
 *
 * ⚠️ PHONES AND TABLETS: NO SECOND CAPTURE. Given an `activity` (the
 * recogniser's own reports, lib/chat/speech-activity.js), on a device where
 * a second capture starves SpeechRecognition this opens no microphone of
 * its own; only `getStream` is asked (Agentic Chat's, which answers with a
 * copy of its recording or null), and without a stream the bars follow the
 * activity. Desktop ignores `activity` and reads the microphone as before.
 */

"use client";

import { useEffect, useRef, useState } from "react";
import { activityLevel, avoidsSecondCapture } from "./speech-activity";

/** Bars kept: enough to fill a wide toolbar row; a narrow one shows only the newest (the strip is right-aligned). */
export const MIC_BARS = 120;
export const MIC_TICK_MS = 100;
/** A silent bar: drawn as a dot. */
export const MIC_FLOOR = 0.06;

/** 0..1 loudness of one time-domain frame (bytes centred on 128). */
export function frameLevel(bytes) {
  if (!bytes?.length) return 0;
  let sum = 0;
  for (let i = 0; i < bytes.length; i += 1) {
    const v = (bytes[i] - 128) / 128;
    sum += v * v;
  }
  const rms = Math.sqrt(sum / bytes.length);
  // Speech sits around 0.02-0.2 RMS: lift it so a normal voice fills the bar.
  return Math.min(1, Math.sqrt(rms) * 1.6);
}

/** The idle "breathing" level used when there is no microphone to read. */
export function idleLevel(tick) {
  return MIC_FLOOR + 0.12 * Math.abs(Math.sin(tick / 4));
}

const silent = () => Array(MIC_BARS).fill(MIC_FLOOR);

/**
 * @param {{getStream?: () => Promise<MediaStream|null>, reducedMotion?: boolean, activity?: object}} [options]
 *   getStream: the stream to read (default: a new capture); reducedMotion:
 *   bars stay still (only the timer runs); activity: the recogniser's
 *   reports, used instead of a capture on phones and tablets
 * @returns {{bars: number[], seconds: number, live: boolean}}
 */
export function useMicLevel({ getStream, reducedMotion = false, activity } = {}) {
  const [state, setState] = useState(() => ({ bars: silent(), seconds: 0, live: false }));
  const getStreamRef = useRef(getStream);
  const activityRef = useRef(activity);

  useEffect(() => {
    let cancelled = false;
    let stream = null;
    let context = null;
    let analyser = null;
    let buffer = null;
    let tick = 0;
    const startedAt = Date.now();
    const followActivity = Boolean(activityRef.current) && avoidsSecondCapture();

    const open =
      getStreamRef.current ||
      (!followActivity && typeof navigator !== "undefined" && navigator.mediaDevices?.getUserMedia
        ? () => navigator.mediaDevices.getUserMedia({ audio: true })
        : null);
    const AudioCtx = typeof window !== "undefined" ? window.AudioContext || window.webkitAudioContext : null;

    if (open && AudioCtx) {
      Promise.resolve()
        .then(open)
        .then((s) => {
          if (!s) return; // no stream to read: the activity (or the idle breathing) draws the bars
          stream = s;
          if (cancelled) return release();
          context = new AudioCtx();
          context.resume?.().catch?.(() => {});
          analyser = context.createAnalyser();
          analyser.fftSize = 512;
          buffer = new Uint8Array(analyser.fftSize);
          context.createMediaStreamSource(s).connect(analyser);
        })
        .catch(() => {
          /* refused or no device: the idle bars carry on */
        });
    }

    function release() {
      for (const track of stream?.getTracks?.() || []) {
        try {
          track.stop();
        } catch {
          /* already stopped */
        }
      }
      stream = null;
      if (context && context.state !== "closed") context.close?.().catch?.(() => {});
      context = null;
      analyser = null;
    }

    const timer = setInterval(() => {
      tick += 1;
      let level = idleLevel(tick);
      if (analyser && buffer) {
        analyser.getByteTimeDomainData(buffer);
        level = Math.max(MIC_FLOOR, frameLevel(buffer));
      } else if (followActivity) {
        level = Math.max(MIC_FLOOR, activityLevel(activityRef.current, tick));
      }
      const live = Boolean(analyser);
      const seconds = Math.floor((Date.now() - startedAt) / 1000);
      setState((cur) => ({
        bars: reducedMotion ? cur.bars : [...cur.bars.slice(1), level],
        seconds,
        live,
      }));
    }, MIC_TICK_MS);

    return () => {
      cancelled = true;
      clearInterval(timer);
      release();
    };
  }, [reducedMotion]);

  return state;
}
