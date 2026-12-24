"use client";

import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { IMAGE_TYPES, acceptsFile, fileTooLarge } from "@/lib/tools-hub/client/fields";
import { prepareImage } from "@/lib/tools-hub/client/image";
import { objectUrl, releaseObjectUrl } from "../parts/object-url";
import { DropZone } from "./drop-zone";
import { Optional } from "./optional";

const pastedImages = (e) => Array.from(e.clipboardData?.files ?? []).filter((f) => f.type.startsWith("image/"));

/** Photo upload: drop, browse or paste; shrunk to the field's max_mb in the browser; previews with remove. */
export function ImageField({ field, value, onChange, domId, error, disabled = false }) {
  const { t } = useTranslation("tools");
  const files = Array.isArray(value) ? value : [];
  const [notice, setNotice] = useState(null);
  const [busy, setBusy] = useState(false);
  const latest = useRef({ files, add: null, disabled });

  async function add(picked) {
    const usable = picked.filter((f) => acceptsFile(field, f));
    setNotice(usable.length < picked.length ? t("tools:form.image.type", "Use a PNG, JPEG or WebP photo.") : null);
    if (!usable.length) return;
    setBusy(true);
    const fitted = await Promise.all(usable.map((f) => prepareImage(f, field)));
    setBusy(false);
    const small = fitted.filter((f) => !fileTooLarge(field, f));
    if (small.length < fitted.length) setNotice(t("tools:form.image.tooLarge", "That photo is too large even after shrinking. Use one under {{mb}} MB.", { mb: field.max_mb }));
    if (!small.length) return;
    const kept = field.count === 1 ? [] : latest.current.files;
    if (field.count === 1) latest.current.files.forEach(releaseObjectUrl);
    onChange([...kept, ...small].slice(0, field.count));
  }

  useEffect(() => {
    latest.current = { files, add, disabled };
  });

  useEffect(() => {
    if (!field.pasteTarget) return undefined;
    const onPaste = (e) => {
      if (latest.current.disabled) return;
      const images = pastedImages(e);
      if (!images.length) return;
      e.preventDefault();
      latest.current.add?.(images);
    };
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  }, [field.pasteTarget]);

  const remove = (file) => {
    releaseObjectUrl(file);
    onChange(files.filter((f) => f !== file));
  };
  const room = files.length < field.count || field.count === 1;
  const errorId = error || notice ? `${domId}-error` : undefined;
  /* preview "inline" (one photo): the picked photo fills the drop zone itself, so the field keeps its size before and after. */
  const inline = field.preview === "inline" && field.count === 1;
  const picked = inline ? files[0] : null;
  const inlinePreview = picked ? (
    <>
      {/* eslint-disable-next-line @next/next/no-img-element -- local blob preview */}
      <img src={objectUrl(picked) ?? undefined} alt="" aria-hidden className="ws-drop-backdrop" />
      {/* eslint-disable-next-line @next/next/no-img-element -- local blob preview */}
      <img src={objectUrl(picked) ?? undefined} alt={field.label} className="ws-drop-photo" />
      <button type="button" className="ws-thumb-x" onClick={() => remove(picked)} aria-label={t("tools:form.image.removeAria", "Remove {{label}} {{n}}", { label: field.label.toLowerCase(), n: 1 })}>
        <X className="h-4 w-4" aria-hidden />
      </button>
    </>
  ) : null;

  return (
    <div className="ws-field">
      <p className="ws-lbl" id={`${domId}-label`}>
        {field.label}
        {field.required || field.hideOptional ? null : <Optional />}
      </p>
      {files.length && !inline ? (
        <ul className={`ws-thumbs${field.count === 1 ? " ws-thumbs-one" : ""}`} aria-label={t("tools:form.image.pickedAria", "{{label}}, picked", { label: field.label })}>
          {files.map((f, i) => (
            <li key={`${f.name}-${f.size}-${i}`} className="ws-thumb">
              {/* eslint-disable-next-line @next/next/no-img-element -- local blob preview */}
              <img src={objectUrl(f) ?? undefined} alt={`${field.label} ${i + 1}`} />
              <button type="button" className="ws-thumb-x" onClick={() => remove(f)} aria-label={t("tools:form.image.removeAria", "Remove {{label}} {{n}}", { label: field.label.toLowerCase(), n: i + 1 })}>
                <X className="h-4 w-4" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {room ? (
        <DropZone
          domId={domId}
          accept={IMAGE_TYPES.join(",")}
          multiple={field.count > 1}
          onFiles={add}
          compact={files.length > 0 && !inline}
          preview={inlinePreview}
          browseLabel={picked ? t("tools:form.image.replaceButton", "Replace photo") : null}
          title={!files.length ? t("tools:form.image.drop", "Drop a photo here") : field.count === 1 ? t("tools:form.image.replace", "Drop a new photo to replace it") : t("tools:form.image.another", "Add another photo")}
          note={
            field.pasteTarget
              ? t("tools:form.image.notePaste", "PNG, JPEG or WebP, or paste one. Up to {{mb}} MB.", { mb: field.max_mb })
              : t("tools:form.image.note", "PNG, JPEG or WebP. Up to {{mb}} MB.", { mb: field.max_mb })
          }
          invalid={Boolean(error)}
          disabled={disabled}
          describedBy={[`${domId}-label`, errorId].filter(Boolean).join(" ")}
        />
      ) : null}
      {busy ? (
        <p className="ws-help" role="status">
          {t("tools:form.image.preparing", "Preparing your photo…")}
        </p>
      ) : null}
      {field.help ? <p className="ws-help">{field.help}</p> : null}
      {error || notice ? (
        <p id={`${domId}-error`} className="ws-field-error">
          {error || notice}
        </p>
      ) : null}
    </div>
  );
}
