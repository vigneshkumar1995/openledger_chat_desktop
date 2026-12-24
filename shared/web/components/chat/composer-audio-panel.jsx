"use client";

/**
 * The composer's audio input, for a transcription model.
 * ------------------------------------------------------------------
 * Replaces the message textarea entirely while an audio model is
 * selected: a drop zone with Choose file and Record, the live recorder,
 * and the attached clip. The textarea that remains below this is a
 * small OPTIONAL hint field, not the input.
 *
 * ⚠️ WHY THE TEXTAREA IS NOT JUST RE-LABELLED. It was, first: an audio
 * placeholder on the ordinary message box, with the controls as two
 * bare icons. It still read as "type here", because that is what a
 * big empty text box means — and the thing the model actually needs
 * was two unlabelled glyphs in the corner.
 *
 * ⚠️ THE DROP ZONE IS THE PRIMITIVE'S, NOT HAND-ROLLED.
 * ComposerPrimitive.AttachmentDropzone already does dragenter /
 * dragover / dragleave / drop with the capture-phase ordering and the
 * thread-disabled checks, and marks itself `data-dragging` while a file
 * is over it. Writing that again here would be a second implementation
 * of drag and drop in one composer.
 *
 * ⚠️ BUT IT SWALLOWS A REFUSED DROP — `catch {}` around addAttachment.
 * Dropping a PDF on it does nothing whatsoever: no attachment, no
 * error, no sign the app saw the file at all. The notice below is this
 * component's own, raised from a capture-phase look at the dropped
 * files BEFORE the primitive gets them, because by the time it has
 * finished there is nothing left to report.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { AttachmentPrimitive, ComposerPrimitive } from "@assistant-ui/react";
import { useAuiState } from "@assistant-ui/store";
import { FileAudio, Mic, Square, Upload, X } from "lucide-react";
import { useAudioRecorder } from "@/lib/tools/use-audio-recorder";
import { probeAudioDuration } from "@/lib/tools/audio-meta";
import { recordingToWavFile } from "@/lib/chat/audio-wav";
import { useTranslation } from "react-i18next";
import { tx } from "@/lib/i18n/translate";

/** `0:03`, `1:07` — the same reading as the recorder's own timer. */
function clock(total) {
  const secs = Math.max(0, Math.round(Number(total) || 0));
  return `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")}`;
}

/** `1.2 MB`, `812 KB` — never "0.0 MB" for a small clip. */
function fileSize(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * ⚠️ NO TEXT COLOUR HERE, ON PURPOSE. It carried `text-ink`, and the
 * Stop button appends `text-danger` — which did NOT win: Tailwind
 * resolves conflicting utilities by their order in the generated
 * stylesheet, not by their order in the class string. The result was a
 * red timer above a white "Stop". Each caller states its own colour.
 */
const PILL =
  "inline-flex items-center gap-1.5 rounded-lg border border-line px-3 py-1.5 text-sm font-medium transition hover:bg-selected disabled:opacity-50";

/**
 * One attached clip.
 *
 * Rendered through ComposerPrimitive.Attachments, so removing it goes
 * through the composer runtime exactly as an image attachment does —
 * there is no second way to detach a file.
 */
function AudioAttachmentChip() {
  const { t } = useTranslation("chat");
  const attachment = useAuiState((s) => s.attachment);
  const file = attachment?.file;
  const [duration, setDuration] = useState(null);

  /**
   * Measured from the decoded audio, not counted — a freshly recorded
   * blob often carries no duration in its header, and a WAV we wrote
   * ourselves is the only case where the header is trustworthy anyway.
   *
   * ⚠️ CREATED AND REVOKED IN THE SAME EFFECT, for the reason spelled
   * out on ComposerAttachment in thread.jsx: a memo here leaves a dead
   * blob: URL behind under StrictMode's mount → cleanup → mount.
   */
  useEffect(() => {
    if (!file) return undefined;
    let alive = true;
    const url = URL.createObjectURL(file);
    probeAudioDuration(url)
      .then((secs) => {
        if (alive) setDuration(secs ?? null);
      })
      .catch(() => {
        /* An unreadable header is not worth a failure: the row simply
           shows no duration. */
      });
    return () => {
      alive = false;
      URL.revokeObjectURL(url);
    };
  }, [file]);

  if (!attachment) return null;

  return (
    <div
      data-testid="audio-attachment"
      className="flex items-center gap-3 rounded-xl border border-line bg-sunken px-3 py-2.5"
    >
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-accent/10 text-accent">
        <FileAudio className="h-[18px] w-[18px]" />
      </span>
      <span className="flex min-w-0 flex-col">
        <span className="truncate text-sm font-medium text-ink">{attachment.name}</span>
        <span className="text-xs text-faint">
          {duration != null ? `${clock(duration)} · ` : ""}
          {fileSize(file?.size)}
        </span>
      </span>
      <AttachmentPrimitive.Remove
        aria-label={t("audioPanel.remove", "Remove this recording")}
        title={t("audioPanel.remove", "Remove this recording")}
        className="ml-auto grid h-8 w-8 shrink-0 place-items-center rounded-lg text-muted transition hover:bg-selected hover:text-ink"
      >
        <X className="h-4 w-4" />
      </AttachmentPrimitive.Remove>
    </div>
  );
}

/**
 * The audio input panel.
 *
 * @param {object} props
 * @param {import("@assistant-ui/react").ComposerRuntime} props.composer
 * @param {boolean} props.hasClip   whether a clip is already attached
 */
export function ComposerAudioPanel({ composer, hasClip }) {
  const { t } = useTranslation("chat");
  const inputRef = useRef(null);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  const attach = useCallback(
    async (file) => {
      try {
        await composer.addAttachment(file);
        setNotice("");
      } catch (err) {
        console.error("[chat] Could not attach audio:", err);
        setNotice(tx("chat:audioPanel.attachFailed", "That file could not be attached."));
      }
    },
    [composer],
  );

  const onPick = useCallback(
    async (event) => {
      const files = Array.from(event.target.files || []);
      /* Cleared so choosing the SAME file twice still fires a change. */
      event.target.value = "";
      for (const file of files) await attach(file);
    },
    [attach],
  );

  /**
   * ⚠️ CAPTURE PHASE, AND IT ONLY REPORTS — IT NEVER ATTACHES. The
   * primitive's own handler does the attaching; this runs first purely
   * so a refused file can be named. Calling preventDefault here would
   * take the working drops away with the broken ones.
   */
  const onDropCapture = useCallback((event) => {
    const files = Array.from(event.dataTransfer?.files || []);
    if (!files.length) return;
    const rejected = files.filter((f) => !String(f.type || "").startsWith("audio/"));
    setNotice(
      rejected.length === files.length
        ? tx("chat:audioPanel.notAudio", "That isn’t an audio file.")
        : rejected.length
          ? tx("chat:audioPanel.skipped", {
            count: rejected.length,
            defaultValue_one: "Skipped {{count}} file that isn’t audio.",
            defaultValue_other: "Skipped {{count}} files that aren’t audio.",
          })
          : "",
    );
  }, []);

  const onRecorded = useCallback(
    async (clip) => {
      setBusy(true);
      try {
        /* The hook hands back a tracked object URL rather than the blob,
           and it is shared with the Tools canvas — so the blob is read
           back here instead of changing a file Tools depends on. */
        const blob = await fetch(clip.url).then((r) => r.blob());
        await attach(await recordingToWavFile(blob, clip.name));
      } catch (err) {
        console.error("[chat] Could not attach the recording:", err);
        setNotice(tx("chat:audioPanel.recordingFailed", "That recording could not be attached."));
      } finally {
        setBusy(false);
      }
    },
    [attach],
  );

  const recorder = useAudioRecorder({ onComplete: onRecorded });

  return (
    <ComposerPrimitive.AttachmentDropzone
      data-testid="audio-dropzone"
      onDropCapture={onDropCapture}
      className="rounded-xl border border-dashed border-line transition data-[dragging=true]:border-accent data-[dragging=true]:bg-accent/5"
    >
      {hasClip ? (
        <div className="p-2">
          <ComposerPrimitive.Attachments
            components={{ Attachment: AudioAttachmentChip }}
          />
        </div>
      ) : recorder.isRecording ? (
        <div
          data-testid="audio-recording"
          className="flex flex-col items-center gap-3 px-4 py-6"
        >
          <span className="flex items-center gap-2 text-danger">
            <span className="relative flex h-2.5 w-2.5">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-danger/70" />
              <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-danger" />
            </span>
            <span className="tabular-nums text-sm font-medium">
              {clock(recorder.seconds)}
            </span>
          </span>
          <button
            type="button"
            aria-label={t("audioPanel.stop.aria", "Stop recording")}
            title={t("audioPanel.stop.title", "Stop recording and attach the clip")}
            onClick={recorder.stop}
            className={`${PILL} border-danger/40 text-danger hover:bg-danger/10`}
          >
            <Square className="h-3.5 w-3.5 fill-current" />
            {t("audioPanel.stop.label", "Stop")}
          </button>
        </div>
      ) : (
        <div className="flex flex-col items-center gap-3 px-4 py-6 text-center">
          <Upload className="h-5 w-5 text-faint" />
          <p className="text-sm text-muted">
            {t("audioPanel.drop", "Drop an audio file here")}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2">
            <input
              ref={inputRef}
              type="file"
              accept="audio/*"
              hidden
              onChange={onPick}
            />
            <button
              type="button"
              disabled={busy}
              aria-label={t("audioPanel.attach", "Attach audio")}
              onClick={() => inputRef.current?.click()}
              className={`${PILL} text-ink`}
            >
              <FileAudio className="h-4 w-4" />
              {t("audioPanel.chooseFile", "Choose file")}
            </button>
            <button
              type="button"
              disabled={busy}
              aria-label={t("audioPanel.record.aria", "Record audio")}
              onClick={recorder.start}
              className={`${PILL} text-ink`}
            >
              <Mic className="h-4 w-4" />
              {t("audioPanel.record.label", "Record")}
            </button>
          </div>
        </div>
      )}

      {notice ? (
        <p
          role="status"
          className="border-t border-line px-3 py-2 text-center text-xs text-danger"
        >
          {notice}
        </p>
      ) : null}
    </ComposerPrimitive.AttachmentDropzone>
  );
}
