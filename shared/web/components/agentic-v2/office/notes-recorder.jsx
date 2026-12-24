"use client";

/**
 * Record a meeting in the browser (R2 O7) with MediaRecorder.
 * ------------------------------------------------------------------
 * Nothing records until the person presses Start, and while it records
 * the screen says so plainly (a red dot, "Recording", the time) next to a
 * reminder to tell everyone in the meeting. Stop hands a File to the page;
 * nothing is uploaded from here.
 *
 * Audio only, at a low bit rate (speech), so an hour fits under the 25 MB
 * audio upload limit. It stops by itself before that limit.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { Mic, Square } from "lucide-react";
import { useTranslation } from "react-i18next";
import { BUTTON } from "../cards/card-shell";

export const MAX_RECORDING_BYTES = 24 * 1024 * 1024;
export const MAX_RECORDING_SECONDS = 2 * 60 * 60;
const BITS_PER_SECOND = 32_000;

export const RECORDING_REMINDER = "Tell everyone in the meeting that you're recording before you start.";

export function mmss(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rest = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${rest}` : `${m}:${rest}`;
}

/** The first recording type this browser supports, and the file extension that goes with it. */
export function pickRecordingType(Recorder = globalThis.MediaRecorder) {
  const options = [
    ["audio/webm;codecs=opus", "webm"],
    ["audio/webm", "webm"],
    ["audio/mp4", "m4a"],
    ["audio/ogg;codecs=opus", "ogg"],
  ];
  for (const [mime, ext] of options) {
    try {
      if (Recorder?.isTypeSupported?.(mime)) return { mime, ext };
    } catch {
      /* try the next */
    }
  }
  return { mime: "", ext: "webm" };
}

export function recordingName(ext, now = new Date()) {
  const pad = (n) => String(n).padStart(2, "0");
  return `Meeting recording ${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}-${pad(now.getMinutes())}.${ext}`;
}

/**
 * @param {object} p
 * @param {(file: File) => void} p.onRecorded
 * @param {() => Promise<MediaStream>} [p.getStream]   injected in tests
 * @param {typeof MediaRecorder} [p.Recorder]          injected in tests
 * @param {boolean} [p.disabled]
 */
export function NotesRecorder({ onRecorded, getStream, Recorder, disabled = false }) {
  const { t } = useTranslation("agents");
  const [state, setState] = useState("idle"); // idle | asking | recording | error
  const [seconds, setSeconds] = useState(0);
  const [problem, setProblem] = useState(null);
  const rec = useRef(null); // {recorder, stream, chunks, bytes, type, timer, startedAt}

  const release = useCallback(() => {
    const r = rec.current;
    if (!r) return;
    clearInterval(r.timer);
    for (const track of r.stream?.getTracks?.() || []) track.stop();
    rec.current = null;
  }, []);

  // Leaving the page stops the microphone; a reload mid-meeting asks first.
  useEffect(() => release, [release]);
  useEffect(() => {
    if (state !== "recording") return undefined;
    const warn = (e) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [state]);

  const stop = useCallback(() => {
    const r = rec.current;
    if (!r?.recorder || r.recorder.state === "inactive") return;
    r.recorder.stop();
  }, []);

  async function start() {
    setProblem(null);
    const MR = Recorder || globalThis.MediaRecorder;
    const media = getStream || (() => navigator.mediaDevices.getUserMedia({ audio: true }));
    if (!MR || (!getStream && !globalThis.navigator?.mediaDevices?.getUserMedia)) {
      setState("error");
      setProblem(t("office.notes.cantRecord", "This browser can't record. Record on your phone or computer and upload the file instead."));
      return;
    }
    setState("asking");
    let stream;
    try {
      stream = await media();
    } catch {
      setState("error");
      setProblem(t("office.notes.micUnavailable", "The microphone isn't available. Allow microphone access for this site and try again."));
      return;
    }
    const type = pickRecordingType(MR);
    let recorder;
    try {
      recorder = new MR(stream, { ...(type.mime ? { mimeType: type.mime } : {}), audioBitsPerSecond: BITS_PER_SECOND });
    } catch {
      for (const track of stream.getTracks?.() || []) track.stop();
      setState("error");
      setProblem(t("office.notes.cantRecord", "This browser can't record. Record on your phone or computer and upload the file instead."));
      return;
    }
    const r = { recorder, stream, chunks: [], bytes: 0, type, startedAt: Date.now(), timer: null };
    rec.current = r;
    recorder.ondataavailable = (e) => {
      if (!e.data?.size) return;
      r.chunks.push(e.data);
      r.bytes += e.data.size;
      if (r.bytes >= MAX_RECORDING_BYTES) {
        setProblem(t("office.notes.sizeLimit", "The recording reached the size limit, so it stopped."));
        stop();
      }
    };
    recorder.onstop = () => {
      const mime = (recorder.mimeType || type.mime || "audio/webm").split(";")[0];
      const ext = mime === "audio/mp4" ? "m4a" : mime === "audio/ogg" ? "ogg" : type.ext;
      const blob = new Blob(r.chunks, { type: mime });
      release();
      setState("idle");
      setSeconds(0);
      if (blob.size > 0) onRecorded(new File([blob], recordingName(ext), { type: mime }));
      else setProblem(t("office.notes.nothingRecorded", "Nothing was recorded. Check the microphone and try again."));
    };
    r.timer = setInterval(() => {
      const s = (Date.now() - r.startedAt) / 1000;
      setSeconds(s);
      if (s >= MAX_RECORDING_SECONDS) {
        setProblem(t("office.notes.timeLimit", "The recording reached two hours, so it stopped."));
        stop();
      }
    }, 500);
    recorder.start(1000);
    setSeconds(0);
    setState("recording");
  }

  const recording = state === "recording";
  return (
    <div className="flex flex-col gap-2" data-testid="notes-recorder" data-state={state}>
      <p className="text-xs text-muted" data-testid="recording-reminder">
        {t("office.notes.reminder", "Tell everyone in the meeting that you're recording before you start.")}
      </p>
      {recording ? (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-danger bg-danger/10 px-3 py-2" role="status" aria-live="polite" data-testid="recording-live">
          <span className="relative flex h-3 w-3" aria-hidden>
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-danger opacity-60 motion-reduce:animate-none" />
            <span className="relative inline-flex h-3 w-3 rounded-full bg-danger" />
          </span>
          <span className="text-sm font-semibold text-danger">{t("office.notes.recording", "Recording")}</span>
          <span className="font-mono text-sm tabular-nums text-ink" data-testid="recording-time">
            {mmss(seconds)}
          </span>
          <button type="button" className={BUTTON.danger} onClick={stop} data-testid="recording-stop">
            <Square className="h-3.5 w-3.5" aria-hidden /> {t("office.notes.stop", "Stop recording")}
          </button>
        </div>
      ) : (
        <div>
          <button type="button" className={BUTTON.secondary} onClick={start} disabled={disabled || state === "asking"} data-testid="recording-start">
            <Mic className="h-3.5 w-3.5" aria-hidden /> {state === "asking" ? t("office.notes.waitingForMic", "Waiting for the microphone…") : t("office.notes.start", "Start recording")}
          </button>
        </div>
      )}
      {problem ? (
        <p role="alert" className="text-xs text-danger" data-testid="recording-problem">
          {problem}
        </p>
      ) : null}
    </div>
  );
}
