"use client";

import { useState } from "react";
import { FileAudio, FileText, FileVideo, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { msg, tm } from "@/lib/i18n/msg";
import { MB, acceptsFile, fileTooLarge } from "@/lib/tools-hub/client/fields";
import { DropZone } from "./drop-zone";
import { Optional } from "./optional";

/* Whole sentences per kind of file (drop title, size limit), so each language words them its own way. */
const KIND = Object.freeze({
  audio: {
    accept: "audio/*,.mp3,.m4a,.wav,.ogg,.webm,.flac",
    types: msg("tools:form.media.audio.types", "MP3, M4A, WAV or OGG"),
    drop: msg("tools:form.media.audio.drop", "Drop a recording here"),
    tooLarge: msg("tools:form.media.audio.tooLarge", "This recording is {{size}}. The limit is {{mb}} MB."),
    Icon: FileAudio,
  },
  video: {
    accept: "video/*,.mp4,.mov,.webm",
    types: msg("tools:form.media.video.types", "MP4, MOV or WebM"),
    drop: msg("tools:form.media.video.drop", "Drop a video here"),
    tooLarge: msg("tools:form.media.video.tooLarge", "This video is {{size}}. The limit is {{mb}} MB."),
    Icon: FileVideo,
  },
  file: {
    accept: null,
    types: null,
    drop: msg("tools:form.media.file.drop", "Drop a file here"),
    tooLarge: msg("tools:form.media.file.tooLarge", "This file is {{size}}. The limit is {{mb}} MB."),
    Icon: FileText,
  },
});

const sizeText = (bytes) => (bytes >= MB ? `${(bytes / MB).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);

/** Audio, video and document pickers with type and size checks before anything is sent. */
export function MediaField({ field, value, onChange, domId, error, disabled = false }) {
  const { t } = useTranslation("tools");
  const kind = KIND[field.type];
  const accept = kind.accept ?? field.accept.map((ext) => `.${ext}`).join(",");
  const types = kind.types ? tm(t, kind.types) : field.accept.map((ext) => ext.toUpperCase()).join(", ");
  const [notice, setNotice] = useState(null);
  const message = error || notice;

  const pick = ([file]) => {
    if (!acceptsFile(field, file)) return setNotice(t("tools:form.media.type", "Use a {{types}} file.", { types }));
    if (fileTooLarge(field, file)) return setNotice(tm(t, kind.tooLarge, { size: sizeText(file.size), mb: field.max_mb }));
    setNotice(null);
    onChange(file);
  };

  return (
    <div className="ws-field">
      <p className="ws-lbl" id={`${domId}-label`}>
        {field.label}
        {field.required || field.hideOptional ? null : <Optional />}
      </p>
      {value ? (
        <div className="ws-file-chip">
          <kind.Icon className="h-4 w-4 shrink-0" aria-hidden />
          <span className="min-w-0 truncate">{value.name}</span>
          <span className="ws-file-size">{sizeText(value.size)}</span>
          <button type="button" id={domId} className="ws-icon-btn" onClick={() => onChange(null)} aria-label={t("tools:form.media.removeAria", "Remove {{name}}", { name: value.name })}>
            <X className="h-4 w-4" aria-hidden />
          </button>
        </div>
      ) : (
        <DropZone
          domId={domId}
          accept={accept}
          onFiles={pick}
          title={tm(t, kind.drop)}
          note={t("tools:form.media.note", "{{types}}. Up to {{mb}} MB.", { types, mb: field.max_mb })}
          invalid={Boolean(message)}
          disabled={disabled}
          describedBy={[`${domId}-label`, message ? `${domId}-error` : null].filter(Boolean).join(" ")}
        />
      )}
      {field.help ? <p className="ws-help">{field.help}</p> : null}
      {message ? (
        <p id={`${domId}-error`} className="ws-field-error">
          {message}
        </p>
      ) : null}
    </div>
  );
}
