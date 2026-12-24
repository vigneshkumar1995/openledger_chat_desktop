/**
 * Voice Chat session — a spoken, call-like conversation (client only).
 * ------------------------------------------------------------------
 * DISTINCT FROM DICTATION. Dictation (the mic button) turns speech into
 * text in the composer and stops; the user edits and sends. This is a
 * hands-free loop: you speak, it answers aloud, and it listens again
 * until you hang up.
 *
 *   idle → listening → transcribing → thinking → speaking → listening …
 *              ↑                                     │
 *              └───────── barge-in (you speak) ──────┘
 *
 * Turn-taking is client-side: we watch the input level and treat a short
 * pause as end-of-utterance. That keeps the whole thing on one simple
 * HTTP route and no credential ever reaches the browser. Streaming STT
 * would cut latency further but needs short-lived Deepgram keys.
 *
 * ONE LOOP, TWO SURFACES. Classic Voice Chat (lib/chat/voice-session.js,
 * Deepgram routes) and Agentic v2 voice mode (lib/agentic-v2/voice-session.js,
 * gateway routes) were near-copies that needed every fix twice. They now
 * differ only in what they pass here: the two endpoints, how a failed
 * transcription becomes a sentence, and a cap on the text sent to speak.
 */

"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/** Preference order — first supported wins. Deepgram accepts all of these. */
const PREFERRED_TYPES = [
  "audio/webm;codecs=opus", // Chrome, Firefox, Edge
  "audio/webm",
  "audio/mp4", // Safari
  "audio/ogg;codecs=opus",
];

/** Input level (0..1) above which we consider the user to be talking. */
const SPEECH_LEVEL = 0.08;
/** Silence this long ends a turn. Long enough to survive mid-sentence pauses. */
const SILENCE_MS = 1200;
/** Ignore blips of noise shorter than this — stops a cough sending a turn. */
const MIN_SPEECH_MS = 400;
/** Sustained speech needed to interrupt a spoken reply. */
const BARGE_IN_MS = 250;
/**
 * BUG-073: on laptop speakers the reply's own voice reaches the mic (the
 * browser's echo cancellation often ignores an <audio> element), and it cut
 * every reply off after a quarter of a second. The first ECHO_LEARN_MS of
 * playback measure how loud that echo is; interrupting then needs a voice
 * ECHO_MARGIN times louder.
 */
const ECHO_LEARN_MS = 600;
const ECHO_MARGIN = 1.6;
/** Hard cap on a single utterance. */
const MAX_TURN_MS = 60_000;

export const VoicePhase = {
  IDLE: "idle",
  CONNECTING: "connecting",
  LISTENING: "listening",
  TRANSCRIBING: "transcribing",
  THINKING: "thinking",
  SPEAKING: "speaking",
  ERROR: "error",
};

/** True when this browser can record at all. */
export function voiceChatSupported() {
  return (
    typeof window !== "undefined" &&
    typeof window.MediaRecorder !== "undefined" &&
    Boolean(navigator?.mediaDevices?.getUserMedia)
  );
}

/** The first recording type this browser supports ("" lets the browser choose). */
export function pickMimeType() {
  for (const type of PREFERRED_TYPES) {
    if (MediaRecorder.isTypeSupported(type)) return type;
  }
  return "";
}

/** English defaults; each surface passes its own translated `text` (see useVoiceSessionCore). */
const DEFAULT_TEXT = {
  micBlocked: () => "Microphone access is blocked. Allow microphone access in your browser settings to use voice chat.",
  noMic: () => "No microphone detected. Connect a microphone and try again.",
  micBusy: () => "Your microphone is being used by another app. Close that app and try again.",
  startFailed: () => "We couldn’t start voice chat. Please try again.",
  network: () => "Network problem during voice chat.",
  unsupported: () => "Voice chat isn't supported in this browser.",
};

function sayWith(text, id) {
  const fn = typeof text?.[id] === "function" ? text[id] : DEFAULT_TEXT[id];
  return fn();
}

function describeMicError(err, text) {
  switch (err?.name) {
    case "NotAllowedError":
    case "SecurityError":
      return sayWith(text, "micBlocked");
    case "NotFoundError":
    case "OverconstrainedError":
      return sayWith(text, "noMic");
    case "NotReadableError":
      return sayWith(text, "micBusy");
    default:
      return sayWith(text, "startFailed");
  }
}

/**
 * @param {object} opts
 * @param {(text: string) => Promise<string>} opts.onUtterance
 *        Send the transcript and resolve with the assistant's reply text.
 * @param {string} opts.transcribeUrl  POST raw audio → {text}
 * @param {string} opts.speakUrl       POST {text} → audio bytes
 * @param {(status: number, data: object) => string} opts.transcribeErrorMessage
 *        The sentence shown when transcription fails. ⚠️ It must be a
 *        sentence the person can read, never the server's raw text.
 * @param {number} [opts.speakMaxChars] longer replies are read from their start
 * @param {Record<string, () => string>} [opts.text] the call's own sentences
 *        (micBlocked, noMic, micBusy, startFailed, network, unsupported), in
 *        the reader's language; missing ones fall back to English.
 *
 * ⚠️ PASS MODULE CONSTANTS for the options: they are hook dependencies, so
 * a fresh function or URL each render would rebuild the whole loop.
 */
export function useVoiceSessionCore({ onUtterance, transcribeUrl, speakUrl, transcribeErrorMessage, speakMaxChars = Infinity, text = DEFAULT_TEXT } = {}) {
  const [phase, setPhase] = useState(VoicePhase.IDLE);
  const [error, setError] = useState(null);
  const [level, setLevel] = useState(0);
  /** Last few turns, for the overlay transcript. */
  const [turns, setTurns] = useState([]);

  const streamRef = useRef(null);
  const recorderRef = useRef(null);
  const audioCtxRef = useRef(null);
  const frameRef = useRef(null);
  const chunksRef = useRef([]);
  const playerRef = useRef(null);
  /** performance.now() when the spoken reply started to be heard; 0 while none is. */
  const playingSinceRef = useRef(0);
  // `active` gates the loop: hanging up must stop it even mid-request.
  const activeRef = useRef(false);
  const phaseRef = useRef(VoicePhase.IDLE);
  /**
   * Barge-in can start turn N+1 while turn N is still finishing, and the
   * older turn must not then overwrite the newer one's phase. Each turn
   * takes a ticket and only acts if it still holds the latest one.
   */
  const turnRef = useRef(0);
  /**
   * Bumped by every teardown (hang up, failure, unmount, a new start): a
   * start() still waiting on the permission prompt sees it changed and
   * closes the mic it got instead of starting a call nobody sees (A3).
   */
  const sessionRef = useRef(0);
  /** A clip too short to be speech: its data (delivered after stop) is dropped, not sent (A6). */
  const discardRef = useRef(false);
  const onUtteranceRef = useRef(onUtterance);
  useEffect(() => {
    onUtteranceRef.current = onUtterance;
  }, [onUtterance]);

  const setPhaseSafe = useCallback((next) => {
    phaseRef.current = next;
    setPhase(next);
  }, []);

  /** Stop any in-flight spoken reply (used by hang-up and barge-in). */
  const stopSpeaking = useCallback(() => {
    playingSinceRef.current = 0;
    if (playerRef.current) {
      playerRef.current.pause();
      playerRef.current.src = "";
      playerRef.current = null;
    }
    if (typeof window !== "undefined" && window.speechSynthesis) {
      window.speechSynthesis.cancel();
    }
  }, []);

  /** Release the mic, meters and timers. Safe to call repeatedly. */
  const teardown = useCallback(() => {
    activeRef.current = false;
    sessionRef.current += 1;
    cancelAnimationFrame(frameRef.current);
    frameRef.current = null;
    try {
      recorderRef.current?.state !== "inactive" && recorderRef.current?.stop();
    } catch {
      /* already stopped */
    }
    recorderRef.current = null;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    audioCtxRef.current?.close().catch(() => {});
    audioCtxRef.current = null;
    stopSpeaking();
    setLevel(0);
  }, [stopSpeaking]);

  // The browser shows a recording indicator until every track is stopped,
  // so releasing on unmount matters.
  useEffect(() => teardown, [teardown]);

  /**
   * Speak a reply. Falls back to the browser voice if the speech route fails —
   * a silent assistant is worse than a plainer-sounding one.
   */
  const speak = useCallback(async (text, current = () => activeRef.current) => {
    if (!text || !current()) return;
    setPhaseSafe(VoicePhase.SPEAKING);

    try {
      const res = await fetch(speakUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: Number.isFinite(speakMaxChars) ? String(text).slice(0, speakMaxChars) : text }),
      });
      if (!res.ok) throw new Error(String(res.status));

      const blob = await res.blob();
      // The user may have interrupted while the audio was downloading —
      // playing it now would talk over them.
      if (!current()) return;
      const url = URL.createObjectURL(blob);
      await new Promise((resolve) => {
        const audio = new Audio(url);
        playerRef.current = audio;
        const done = () => {
          URL.revokeObjectURL(url);
          resolve();
        };
        audio.onended = done;
        audio.onerror = done;
        audio.play().then(() => {
          if (playerRef.current === audio) playingSinceRef.current = performance.now();
        }, done); // autoplay blocked — don't hang the loop
      });
    } catch {
      // Browser fallback.
      if (!current()) return;
      await new Promise((resolve) => {
        try {
          const utterance = new SpeechSynthesisUtterance(text);
          utterance.onstart = () => {
            playingSinceRef.current = performance.now();
          };
          utterance.onend = resolve;
          utterance.onerror = resolve;
          window.speechSynthesis.speak(utterance);
        } catch {
          resolve();
        }
      });
    } finally {
      // After a barge-in a newer turn may own the player by now.
      if (current()) {
        playerRef.current = null;
        playingSinceRef.current = 0;
      }
    }
  }, [setPhaseSafe, speakUrl, speakMaxChars]);

  /** One captured utterance -> transcript -> reply -> spoken answer. */
  const handleUtterance = useCallback(
    async (blob) => {
      if (!activeRef.current || blob.size === 0) return;

      const turn = ++turnRef.current;
      // A failure that lands after a hang-up (or a new call) must not end the newer call.
      const session = sessionRef.current;
      /** False once a newer turn has started (barge-in) or we hung up. */
      const current = () => activeRef.current && turnRef.current === turn;

      setPhaseSafe(VoicePhase.TRANSCRIBING);
      let transcript = "";
      try {
        const res = await fetch(transcribeUrl, {
          method: "POST",
          headers: { "Content-Type": blob.type || "audio/webm" },
          body: blob,
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          if (session !== sessionRef.current) return;
          setError(transcribeErrorMessage(res.status, data));
          setPhaseSafe(VoicePhase.ERROR);
          // ⚠️ Release the mic too: the call is over, and the browser's recording indicator stays until every track stops.
          teardown();
          return;
        }
        transcript = (data.text || "").trim();
      } catch {
        if (session !== sessionRef.current) return;
        setError(sayWith(text, "network"));
        setPhaseSafe(VoicePhase.ERROR);
        teardown();
        return;
      }

      // Silence or unintelligible audio: just keep listening rather than
      // sending an empty message to the model.
      if (!transcript) {
        if (current()) setPhaseSafe(VoicePhase.LISTENING);
        return;
      }

      setTurns((t) => [...t.slice(-6), { role: "user", text: transcript }]);
      if (!current()) return;
      setPhaseSafe(VoicePhase.THINKING);

      let reply = "";
      try {
        reply = (await onUtteranceRef.current?.(transcript)) || "";
      } catch {
        reply = "";
      }
      if (!current()) return;

      if (reply) {
        setTurns((t) => [...t.slice(-6), { role: "assistant", text: reply }]);
        await speak(reply, current);
      }
      if (current()) setPhaseSafe(VoicePhase.LISTENING);
    },
    [setPhaseSafe, speak, teardown, transcribeUrl, transcribeErrorMessage, text],
  );

  /** Begin the call: open the mic and run the listen/answer loop. */
  const start = useCallback(async () => {
    // A call already open (Try again after an error, a double click) is closed first, never stacked.
    teardown();
    const session = sessionRef.current;
    if (!voiceChatSupported()) {
      setError(sayWith(text, "unsupported"));
      setPhaseSafe(VoicePhase.ERROR);
      return;
    }

    setError(null);
    setTurns([]);
    setPhaseSafe(VoicePhase.CONNECTING);

    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        // Echo cancellation is ESSENTIAL here, not a nicety: on speakers
        // the assistant's own voice reaches the mic and would trip the
        // barge-in check, cutting the reply off mid-sentence every time.
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
    } catch (err) {
      if (session !== sessionRef.current) return; // hung up while the prompt was open
      setError(describeMicError(err, text));
      setPhaseSafe(VoicePhase.ERROR);
      return;
    }
    // ⚠️ Hung up (or unmounted) while the permission prompt was open: close the mic it granted.
    if (session !== sessionRef.current) {
      stream?.getTracks?.().forEach((t) => t.stop());
      return;
    }
    streamRef.current = stream;
    activeRef.current = true;

    const mimeType = pickMimeType();
    const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
    recorderRef.current = recorder;
    recorder.ondataavailable = (e) => {
      if (e.data?.size) chunksRef.current.push(e.data);
    };
    recorder.onstop = () => {
      if (discardRef.current) {
        discardRef.current = false;
        chunksRef.current = [];
        return;
      }
      const blob = new Blob(chunksRef.current, {
        type: recorder.mimeType || mimeType || "audio/webm",
      });
      chunksRef.current = [];
      handleUtterance(blob);
    };

    // Level meter drives BOTH the visual and the turn-taking.
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    audioCtxRef.current = ctx;
    // Created after the permission prompt, so outside the click: Safari (and Chrome without a prior click) start it suspended, and a suspended meter never hears speech.
    if (ctx.state === "suspended") ctx.resume?.().catch?.(() => {});
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 512;
    ctx.createMediaStreamSource(stream).connect(analyser);
    const data = new Uint8Array(analyser.frequencyBinCount);

    let speechStartedAt = 0;
    let lastLoudAt = 0;
    let bargeInSince = 0;
    let echo = 0;
    let lastLevel = 0;

    const tick = () => {
      if (!activeRef.current) return;
      analyser.getByteFrequencyData(data);
      const avg = data.reduce((a, b) => a + b, 0) / data.length / 255;

      // Only re-render on a visible change — this runs at 60fps and the
      // meter is the only thing that reads it.
      const next = Math.min(1, avg * 3);
      if (Math.abs(next - lastLevel) > 0.02) {
        lastLevel = next;
        setLevel(next);
      }

      const now = performance.now();
      const loud = avg >= SPEECH_LEVEL;
      const current = phaseRef.current;

      if (current === VoicePhase.SPEAKING) {
        const playingFor = playingSinceRef.current ? now - playingSinceRef.current : -1;
        if (playingFor >= 0 && playingFor < ECHO_LEARN_MS) {
          echo = Math.max(echo, avg);
          bargeInSince = 0;
        } else if (avg < Math.max(SPEECH_LEVEL, playingFor >= 0 ? echo * ECHO_MARGIN : 0)) {
          bargeInSince = 0;
        } else {
          // Barge-in, but only for sustained speech: a single loud frame is
          // a cough or a door, and cutting the reply off for that is worse
          // than ignoring it.
          if (!bargeInSince) bargeInSince = now;
          if (now - bargeInSince >= BARGE_IN_MS) {
            bargeInSince = 0;
            // A reply still downloading must not start playing over the user later.
            turnRef.current += 1;
            stopSpeaking();
            setPhaseSafe(VoicePhase.LISTENING);
          }
        }
      } else {
        bargeInSince = 0;
        echo = 0;
      }

      if (current === VoicePhase.LISTENING) {
        if (loud) {
          lastLoudAt = now;
          if (!speechStartedAt) {
            speechStartedAt = now;
            if (recorderRef.current?.state === "inactive") {
              chunksRef.current = [];
              discardRef.current = false;
              recorderRef.current.start();
            }
          }
        } else if (speechStartedAt) {
          const spoken = lastLoudAt - speechStartedAt;
          const quietFor = now - lastLoudAt;
          // End the turn on a real pause, ignoring brief noise.
          if (quietFor >= SILENCE_MS) {
            const enough = spoken >= MIN_SPEECH_MS;
            speechStartedAt = 0;
            if (recorderRef.current?.state === "recording") {
              if (enough) recorderRef.current.stop();
              else {
                // Too short to be speech — discard and keep listening.
                // ⚠️ Clearing the chunks here is not enough: the recorder hands
                // its data over in dataavailable AFTER stop(), so onstop would
                // still send the clip. The flag makes onstop drop it.
                discardRef.current = true;
                recorderRef.current.stop();
              }
            }
          }
        }
        // Runaway utterance guard.
        if (speechStartedAt && now - speechStartedAt > MAX_TURN_MS) {
          speechStartedAt = 0;
          if (recorderRef.current?.state === "recording") recorderRef.current.stop();
        }
      }

      frameRef.current = requestAnimationFrame(tick);
    };

    setPhaseSafe(VoicePhase.LISTENING);
    tick();
  }, [handleUtterance, setPhaseSafe, stopSpeaking, teardown, text]);

  /** Hang up. */
  const stop = useCallback(() => {
    teardown();
    setPhaseSafe(VoicePhase.IDLE);
  }, [setPhaseSafe, teardown]);

  return {
    phase,
    error,
    level,
    turns,
    isActive: phase !== VoicePhase.IDLE && phase !== VoicePhase.ERROR,
    start,
    stop,
    dismissError: () => {
      teardown();
      setError(null);
      setPhaseSafe(VoicePhase.IDLE);
    },
  };
}
