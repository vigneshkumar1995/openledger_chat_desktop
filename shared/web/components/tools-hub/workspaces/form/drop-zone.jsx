"use client";

import { useRef, useState } from "react";
import { Upload } from "lucide-react";
import { useTranslation } from "react-i18next";

/** A drag-and-drop area with a real button for keyboard and touch use. */
/** `disabled` (a run in progress): dropped files are ignored; the fieldset around it disables the button. */
/** `preview`: the picked photo shown inside the zone (same size as the empty zone), with `browseLabel` on the button. */
/** The whole zone opens the file picker on click (user, 2026-12-23), not just the button; clicks on
    its own controls (the button, the remove cross) keep their job. Keyboard users still Tab to the
    button, so the zone itself takes no focus or role. Dropping anywhere on it adds the file. */
export function DropZone({ domId, accept, multiple = false, onFiles, title, note, invalid, describedBy, compact = false, disabled = false, preview = null, browseLabel = null }) {
  const { t } = useTranslation("tools");
  const input = useRef(null);
  const [over, setOver] = useState(false);
  const take = (list) => {
    if (disabled) return;
    const files = Array.from(list ?? []);
    if (files.length) onFiles(files);
  };
  const open = (e) => {
    if (disabled || e.target.closest("button, a, input, label")) return;
    input.current?.click();
  };
  return (
    <div
      onClick={open}
      data-drop-zone=""
      className={`ws-drop ${over && !disabled ? "ws-drop-over" : ""} ${compact ? "ws-drop-compact" : ""} ${preview ? "ws-drop-filled" : ""} ${invalid ? "ws-drop-invalid" : ""}`}
      onDragOver={(e) => {
        e.preventDefault();
        if (!disabled) setOver(true);
      }}
      /* Only when the pointer leaves the zone itself, not when it crosses onto the icon, text or button. */
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setOver(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        take(e.dataTransfer?.files);
      }}
    >
      {preview ?? (
        <>
          <Upload className="ws-drop-icon" aria-hidden />
          <p className="ws-drop-title">{title}</p>
          {note ? <p className="ws-drop-note">{note}</p> : null}
        </>
      )}
      <button type="button" id={domId} className="ws-btn ws-btn-sm" onClick={() => input.current?.click()} aria-describedby={describedBy}>
        {preview ? <Upload className="h-4 w-4" aria-hidden /> : null}
        {browseLabel ?? t("tools:form.browse", "Browse files")}
      </button>
      <input
        ref={input}
        type="file"
        accept={accept}
        multiple={multiple}
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        onChange={(e) => {
          take(e.target.files);
          e.target.value = "";
        }}
      />
    </div>
  );
}
