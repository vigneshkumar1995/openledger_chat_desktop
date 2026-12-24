"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createTrackedObjectUrl } from "./object-urls";
import { probeAudioDuration } from "./audio-meta";

/**
 * ⚠️ ONE RECORDER AT A TIME, ACROSS EVERY INSTANCE OF THIS HOOK. The
 * canvas and the sidebar each mount their own, and both record controls
 * are on screen together on a desktop — so without this, pressing the
 * second one opened a SECOND microphone stream while the first kept
 * capturing, and whichever stopped last silently overwrote the other's
 * clip. It could not happen before only because the sidebar's control
 * was fake. The newest press wins: starting cancels whoever was live,
 * which is what pressing the other control plainly means.
 */
let ACTIVE = null;

/**
 * One microphone recorder, shared by the canvas and the sidebar.
 * ------------------------------------------------------------------
 * ⚠️ THERE WERE TWO RECORD BUTTONS AND ONLY ONE OF THEM RECORDED. The
 * canvas drove a real MediaRecorder; the sidebar's "Record" tab ran a
 * setInterval and, on stop, handed back `{ url: "#", size: secs*24 KB }`
 * — a file that never existed, with an invented size, indistinguishable
 * on screen from the canvas's real one. Both now call this.
 *
 * Three further things the canvas got wrong and this fixes:
 *
 *  1. ⚠️ PAUSE DID NOT PAUSE. The button flipped a flag that stopped the
 *     timer and dimmed the waveform while the microphone kept running,
 *     so the clip contained everything said during the "pause" and the
 *     timer-derived length was short by exactly that much. It now calls
 *     MediaRecorder.pause()/resume().
 *  2. ⚠️ THE BLOB WAS MISLABELLED `audio/wav`. Chrome and Firefox record
 *     WebM/Opus; calling it WAV produced a file some players refuse — it
 *     never mattered while nothing played it. The recorder's own
 *     `mimeType` is used now, and names the file's extension.
 *  3. The duration is measured, not counted. See `probeAudioDuration`.
 *
 * @param {object}   [options]
 * @param {boolean}  [options.noiseSuppression=true]
 * @param {(file: {name: string, size: string, url: string, durationSecs: number|null, mimeType: string|null, isReal: boolean}) => void} options.onComplete
 */
export function useAudioRecorder({ noiseSuppression = true, onComplete } = {}) {
  /* See ACTIVE below: one microphone, however many controls. */
  const [isRecording, setIsRecording] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [seconds, setSeconds] = useState(0);
  /** Whether a MediaRecorder is actually capturing (vs preview theatre). */
  const [isLive, setIsLive] = useState(false);

  const recorderRef = useRef(null);
  const chunksRef = useRef([]);
  const timerRef = useRef(null);
  /**
   * The latest callback, so `stop` never closes over a stale one, and
   * the second-count, read inside MediaRecorder.onstop which cannot see
   * state. Both are assigned in effects rather than during render —
   * react-hooks/refs rejects a write during render, and these are
   * exactly the "not needed for rendering" values the rule is about.
   */
  const completeRef = useRef(onComplete);
  useEffect(() => {
    completeRef.current = onComplete;
  }, [onComplete]);
  const secondsRef = useRef(0);
  useEffect(() => {
    secondsRef.current = seconds;
  }, [seconds]);
  /* This instance's identity in the ACTIVE registry, and the way the
     registry cancels it. Stable for the life of the component. */
  const cancelRef = useRef(null);

  /* The clock. Ticks only while genuinely capturing. */
  useEffect(() => {
    if (isRecording && !isPaused) {
      timerRef.current = setInterval(() => setSeconds((s) => s + 1), 1000);
    } else if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    return () => {
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [isRecording, isPaused]);

  /** Stop the microphone itself, so the browser's capture pill goes away. */
  const releaseStream = useCallback(() => {
    try {
      recorderRef.current?.stream?.getTracks().forEach((t) => t.stop());
    } catch {
      /* already gone */
    }
  }, []);

  /* A recording in progress when the page is left would otherwise hold
     the microphone open for the life of the tab — and leave this
     instance holding the ACTIVE slot after it no longer exists. */
  useEffect(
    () => () => {
      if (ACTIVE === cancelRef) ACTIVE = null;
      releaseStream();
    },
    [releaseStream],
  );

  const start = useCallback(async () => {
    if (ACTIVE && ACTIVE !== cancelRef) ACTIVE.current?.();
    ACTIVE = cancelRef;
    setSeconds(0);
    setIsPaused(false);
    chunksRef.current = [];

    try {
      if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
        throw new Error("no getUserMedia");
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { noiseSuppression, echoCancellation: true },
      });
      const recorder = new MediaRecorder(stream);
      recorderRef.current = recorder;

      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunksRef.current.push(event.data);
      };

      recorder.onstop = async () => {
        /* The recorder's own type, not a hopeful literal — see (2). */
        const mimeType = recorder.mimeType || "audio/webm";
        const blob = new Blob(chunksRef.current, { type: mimeType });
        const url = createTrackedObjectUrl(blob);
        stream.getTracks().forEach((t) => t.stop());
        setIsLive(false);

        /* Measured first, counted second: a fresh WebM blob often has no
           duration in its header, and the seconds we timed are then the
           honest answer. */
        const measured = await probeAudioDuration(url);
        completeRef.current?.({
          name: `Recording_${timeStamp()}.${extensionFor(mimeType)}`,
          size: `${(blob.size / 1024).toFixed(1)} KB`,
          url,
          durationSecs: measured ?? (secondsRef.current || null),
          mimeType,
          isReal: true,
        });
      };

      recorder.start(250);
      setIsLive(true);
      setIsRecording(true);
    } catch (err) {
      /**
       * ⚠️ NO MICROPHONE MEANS NO RECORDING, FULL STOP. This used to run
       * the recording animation anyway when the preview flag was on, and
       * `stop` then produced a clip flagged `isReal: false` with an
       * invented size — a recording that never happened. That flag and
       * the file it came from are deleted, so the control simply does
       * not start, which is what the old comment already said was the
       * truth.
       */
      console.warn("Microphone unavailable:", err);
      recorderRef.current = null;
      setIsLive(false);
    }
  }, [noiseSuppression]);

  const stop = useCallback(() => {
    if (ACTIVE === cancelRef) ACTIVE = null;
    const recorder = recorderRef.current;
    if (recorder && recorder.state !== "inactive") {
      try {
        recorder.stop(); // onstop above does the rest
      } catch {
        /* nothing to stop */
      }
    }
    /* ⚠️ NOTHING IS EMITTED WHEN THERE WAS NO RECORDER. The branch that
       used to be here fabricated a clip — `url: null`, `isReal: false`,
       and a size computed from the on-screen timer. It was the last
       invented value in this file. */
    setIsRecording(false);
    setIsPaused(false);
    setIsLive(false);
  }, []);

  const cancel = useCallback(() => {
    if (ACTIVE === cancelRef) ACTIVE = null;
    const recorder = recorderRef.current;
    if (recorder && recorder.state !== "inactive") {
      /* Drop the handler before stopping, or onstop still saves the clip
         the user just cancelled. */
      recorder.onstop = null;
      try {
        recorder.stop();
      } catch {
        /* already stopped */
      }
    }
    releaseStream();
    recorderRef.current = null;
    chunksRef.current = [];
    setIsRecording(false);
    setIsPaused(false);
    setIsLive(false);
    setSeconds(0);
  }, [releaseStream]);

  const togglePause = useCallback(() => {
    const recorder = recorderRef.current;
    setIsPaused((paused) => {
      try {
        if (paused) recorder?.resume?.();
        else recorder?.pause?.();
      } catch {
        /* unsupported; the flag still drives the UI */
      }
      return !paused;
    });
  }, []);

  /* Published after `cancel` exists, so the registry can reach it. */
  useEffect(() => {
    cancelRef.current = cancel;
  }, [cancel]);

  return { isRecording, isPaused, seconds, isLive, start, stop, cancel, togglePause };
}

/** `14-32-07`, safe in a filename on every platform. */
function timeStamp() {
  return new Date().toLocaleTimeString().replace(/[:\s]/g, "-");
}

/** The right extension for what the browser actually gave us. */
function extensionFor(mimeType) {
  const base = String(mimeType).split(";")[0].trim();
  switch (base) {
    case "audio/webm":
      return "webm";
    case "audio/ogg":
      return "ogg";
    case "audio/mp4":
    case "audio/aac":
      return "m4a";
    case "audio/wav":
    case "audio/wave":
      return "wav";
    case "audio/mpeg":
      return "mp3";
    default:
      return "audio";
  }
}
