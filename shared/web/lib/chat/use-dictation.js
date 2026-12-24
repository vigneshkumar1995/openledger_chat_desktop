/**
 * Speech-to-text for a plain textarea.
 * ------------------------------------------------------------------
 * The chat composer dictates through assistant-ui's composer runtime
 * (WebSpeechDictationAdapter, driven by DictateButton in thread.jsx).
 * Council has no such runtime — it owns a plain <textarea> — so it needs
 * the same capability without that dependency. This is the browser's own
 * SpeechRecognition, wrapped thinly.
 *
 * ⚠️ FINAL RESULTS ARE COMMITTED ONCE. Interim results arrive many times
 * a second and are repeatedly revised; appending them would write, rewrite
 * and re-rewrite the box. Each `isFinal` result goes to `onText` once; the
 * phrase still being spoken goes to `onInterim` (replacing the last one,
 * "" when there is none), for the caller to SHOW after its text without
 * keeping it. That is how the chat adapter behaves too.
 *
 * RECORDING FALLBACK (BUG-001). A caller that passes `transcribe` gets
 * dictation in every browser that can record: where there is no recogniser
 * (Firefox), where it cannot work (Brave ships the constructor but blocks
 * Google's speech service, so it fails with "network"; Safari without Siri
 * says "service-not-allowed"), the microphone is recorded instead and the
 * clip is turned into text by `transcribe` when the user presses Stop.
 *
 * Unsupported browsers report `supported: false` so the caller can leave
 * the button out entirely rather than show one that cannot work.
 *
 * SPEECH ACTIVITY (2026-12-17). `activity` records what the recogniser
 * reports (sound, words) for the tracker's bars: on phones and tablets the
 * meter must not open a second microphone beside the recogniser, which
 * would then hear nothing (lib/chat/speech-activity.js).
 */

"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { pickMimeType, voiceChatSupported as canRecord } from "@/lib/voice/voice-session-core";
import { avoidsSecondCapture, createSpeechActivity } from "./speech-activity";
import { startContinuousRecognition } from "./continuous-recognition";

/** Never changes for the life of the page, so nothing to subscribe to. */
const subscribeNever = () => () => {};
const hasRecogniser = () => Boolean(recogniserClass());

/** Recogniser errors that mean "this browser's speech service can't be used here", not "try again". */
const SERVICE_ERRORS = new Set(["network", "service-not-allowed", "language-not-supported", "unsupported"]);
/** A dictated clip is cut here: the transcription route takes 10 MB, and nobody dictates for longer. */
export const MAX_RECORDING_MS = 2 * 60_000;

/** Set once this page's recogniser has failed for good; later presses go straight to recording. */
let recogniserUnusable = false;
export function _resetRecogniserState() {
  recogniserUnusable = false;
}

function recogniserClass() {
  if (typeof window === "undefined") return null;
  return window.SpeechRecognition || window.webkitSpeechRecognition || null;
}

/** Brave exposes webkitSpeechRecognition, but every session fails with "network". */
const isBrave = () => typeof navigator !== "undefined" && Boolean(navigator.brave);

function micErrorCode(err) {
  switch (err?.name) {
    case "NotAllowedError":
    case "SecurityError":
      return "not-allowed";
    case "NotFoundError":
    case "NotReadableError":
    case "OverconstrainedError":
      return "audio-capture";
    default:
      return "unsupported";
  }
}

/**
 * The language to listen in: `lang` when given (a page's own language,
 * e.g. "en"), refined to the reader's regional variant when it is the same
 * language ("en" + navigator "en-GB" -> "en-GB"); else the browser's.
 */
export function dictationLang(lang, navLang = typeof navigator !== "undefined" ? navigator.language : "") {
  const page = String(lang || "").trim();
  const nav = String(navLang || "").trim();
  if (!page) return nav || "en-US";
  if (nav && nav.toLowerCase().split("-")[0] === page.toLowerCase().split("-")[0] && nav.includes("-") && !page.includes("-")) return nav;
  return page;
}

/** `heard` added after `text` with one space between ("" + heard = heard). */
export function appendSpoken(text, heard) {
  if (!heard) return text || "";
  return text ? `${text.trimEnd()} ${heard}` : heard;
}

/**
 * @param {(text: string) => void} onText called with each finished phrase
 * @param {{lang?: string, onError?: (code: string, err?: unknown) => void, onInterim?: (text: string) => void,
 *          transcribe?: (clip: Blob) => Promise<string>}} [options]
 *   lang: the page's language (see dictationLang); onError: the
 *   recogniser's error code ("not-allowed", "no-speech", "network", ...),
 *   "unsupported" when no recogniser could be started, or
 *   "transcribe-failed" with the error when a recording could not be
 *   turned into text; onInterim: the words still being spoken ("" once
 *   they are final or the session ends); transcribe: server-side speech to
 *   text, which turns on the recording fallback. ⚠️ Pass a module constant.
 * @returns {{supported: boolean, recording: boolean, transcribing: boolean, start: () => void,
 *            stop: () => void, toggle: () => void, getMeterStream: () => Promise<MediaStream|null>,
 *            activity: object}}
 */
export function useDictation(onText, { lang, onError, onInterim, transcribe } = {}) {
  /**
   * ⚠️ NOT AN EFFECT. Reading this into state on mount is a synchronous
   * setState in an effect (a cascading render, which the lint rejects),
   * and reading it during render disagrees with the server — which has
   * no SpeechRecognition and would hydrate to a different tree. An
   * external store with a server snapshot answers both: false while
   * rendering on the server, the real answer on the client.
   */
  const recogniser = useSyncExternalStore(subscribeNever, hasRecogniser, () => false);
  const recordable = useSyncExternalStore(subscribeNever, canRecord, () => false);
  const supported = recogniser || (Boolean(transcribe) && recordable);
  const [recording, setRecording] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  /** The recogniser's sound/words reports for the wave meter; one object for the hook's life. */
  const [activity] = useState(createSpeechActivity);
  /** The live recognition (lib/chat/continuous-recognition.js), while one is open. */
  const recRef = useRef(null);
  /** The recording fallback's {recorder, stream, timer, discard}, while one is open or starting. */
  const clipRef = useRef(null);
  const aliveRef = useRef(true);
  /** Read through a ref so restarting never rebinds a stale callback. */
  const onTextRef = useRef(onText);
  const onErrorRef = useRef(onError);
  const onInterimRef = useRef(onInterim);
  useEffect(() => {
    onTextRef.current = onText;
    onErrorRef.current = onError;
    onInterimRef.current = onInterim;
  }, [onText, onError, onInterim]);

  const canFallBack = useCallback(() => Boolean(transcribe) && canRecord(), [transcribe]);

  const finishClip = useCallback(
    async (clip, blob) => {
      if (clip.discard || !aliveRef.current) return;
      if (!blob.size) return onErrorRef.current?.("no-speech");
      setTranscribing(true);
      try {
        const text = String((await transcribe(blob)) || "").trim();
        if (!aliveRef.current) return;
        if (text) onTextRef.current?.(text);
        else onErrorRef.current?.("no-speech");
      } catch (err) {
        if (aliveRef.current) onErrorRef.current?.("transcribe-failed", err);
      } finally {
        if (aliveRef.current) setTranscribing(false);
      }
    },
    [transcribe],
  );

  const startRecording = useCallback(async () => {
    if (clipRef.current || recRef.current) return;
    const clip = { recorder: null, stream: null, timer: null, discard: false };
    clipRef.current = clip;
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    } catch (err) {
      if (clipRef.current === clip) clipRef.current = null;
      if (!clip.discard) onErrorRef.current?.(micErrorCode(err));
      return;
    }
    const release = () => stream.getTracks().forEach((t) => t.stop());
    if (clip.discard) return release();
    let recorder;
    try {
      const mimeType = pickMimeType();
      recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
    } catch {
      release();
      clipRef.current = null;
      return onErrorRef.current?.("unsupported");
    }
    const chunks = [];
    recorder.ondataavailable = (e) => {
      if (e.data?.size) chunks.push(e.data);
    };
    recorder.onstop = () => {
      clearTimeout(clip.timer);
      release();
      if (clipRef.current === clip) clipRef.current = null;
      if (aliveRef.current) setRecording(false);
      finishClip(clip, new Blob(chunks, { type: recorder.mimeType || chunks[0]?.type || "audio/webm" }));
    };
    Object.assign(clip, { recorder, stream });
    recorder.start();
    clip.timer = setTimeout(() => recorder.state !== "inactive" && recorder.stop(), MAX_RECORDING_MS);
    setRecording(true);
  }, [finishClip]);

  const stop = useCallback(() => {
    const recorder = clipRef.current?.recorder;
    if (recorder) {
      if (recorder.state !== "inactive") recorder.stop();
      return;
    }
    const rec = recRef.current;
    if (!rec) return;
    try {
      rec.stop();
    } catch {
      /* already stopping */
    }
  }, []);

  /** A recogniser that can't work here: record instead, this time and from now on. */
  const fallBack = useCallback(
    (code) => {
      const online = typeof navigator === "undefined" || navigator.onLine !== false;
      if (!SERVICE_ERRORS.has(code) || !online || !canFallBack()) return false;
      recogniserUnusable = true;
      startRecording();
      return true;
    },
    [canFallBack, startRecording],
  );

  const start = useCallback(() => {
    if (recRef.current || clipRef.current) return;
    const Recogniser = recogniserClass();
    if (canFallBack() && (!Recogniser || recogniserUnusable || isBrave())) {
      startRecording();
      return;
    }
    if (!Recogniser) return onErrorRef.current?.("unsupported");

    /**
     * One dictation over as many recogniser sessions as it takes
     * (lib/chat/continuous-recognition.js). On phones and tablets a session
     * the browser ends by itself is replaced, keeping the words in
     * progress; on desktop the first end is the end, as before.
     *
     * Its end (a deliberate stop, the recogniser giving up, or a failure)
     * always brings the button back: a UI still showing "recording" over
     * a dead recogniser is the worst of both.
     */
    let session = null;
    /** Over before start() returned (a session that failed at once): never shown as recording. */
    let endedEarly = false;
    activity.reset();
    try {
      session = startContinuousRecognition({
        Recogniser,
        lang: dictationLang(lang),
        keepAlive: avoidsSecondCapture(),
        activity,
        onFinal: (text) => onTextRef.current?.(text),
        onInterim: (text) => onInterimRef.current?.(text),
        onEnd: () => {
          if (!session) {
            endedEarly = true;
            return;
          }
          if (recRef.current !== session) return;
          recRef.current = null;
          setRecording(false);
        },
        onError: (code) => {
          if (!fallBack(code)) onErrorRef.current?.(code);
        },
      });
    } catch (err) {
      // The constructor or start() threw: unavailable despite the constructor existing, or refused.
      if (err?.name !== "NotAllowedError" && fallBack("unsupported")) return;
      return onErrorRef.current?.(err?.name === "NotAllowedError" ? "not-allowed" : "unsupported");
    }
    if (endedEarly) return;
    recRef.current = session;
    setRecording(true);
  }, [lang, canFallBack, fallBack, startRecording, activity]);

  const toggle = useCallback(() => {
    if (recRef.current || clipRef.current) stop();
    else start();
  }, [start, stop]);

  /**
   * The level meter's stream: a copy of the recording's own (no second
   * capture or prompt), else a new one, except on phones and tablets,
   * where a new capture would starve the recogniser: null there, and the
   * meter follows `activity` instead.
   */
  const getMeterStream = useCallback(() => {
    const stream = clipRef.current?.stream;
    if (stream) return Promise.resolve(typeof stream.clone === "function" ? stream.clone() : stream);
    if (avoidsSecondCapture()) return Promise.resolve(null);
    return navigator.mediaDevices.getUserMedia({ audio: true });
  }, []);

  // A live microphone must not outlive the component: abort (not stop),
  // so no late result is delivered to a screen that has gone.
  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
      const clip = clipRef.current;
      clipRef.current = null;
      if (clip) {
        clip.discard = true;
        clearTimeout(clip.timer);
        if (clip.recorder?.state !== "inactive") clip.recorder?.stop();
        clip.stream?.getTracks().forEach((t) => t.stop());
      }
      const session = recRef.current;
      recRef.current = null;
      session?.abort();
    };
  }, []);

  return { supported, recording, transcribing, start, stop, toggle, getMeterStream, activity };
}
