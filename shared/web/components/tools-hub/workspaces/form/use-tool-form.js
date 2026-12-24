"use client";

import { useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { anyTooLong, initialValues, validateAll, withFieldHints } from "@/lib/tools-hub/client/fields";
import { clipText } from "@/lib/tools-hub/text-input";
import { fieldDomId } from "./field";

const defaultFields = (tool) => tool.inputs;
const nothing = () => {};

export const mainTextField = (fields) => fields.find((f) => f.type === "textarea") ?? fields.find((f) => f.type === "text") ?? null;

/** Fields holding a picked file (or a mask painted on one): nothing in history can refill them. */
export const UPLOAD_TYPES = new Set(["image", "audio", "video", "file", "mask"]);
/** Kept as they are by restore(): the files picked now, and the permission box that speaks for them. */
const keepsCurrent = (f) => UPLOAD_TYPES.has(f.type) || f.id === "consent";

const masksOf = (fields, field) => (field.type === "image" ? Object.fromEntries(fields.filter((f) => f.type === "mask" && f.of === field.id).map((f) => [f.id, null])) : {});

/**
 * A tool's form state: values (with kept inputs restored), errors, and
 * `validate(extraErrors)` that marks every bad field and focuses the first.
 * Editing a field clears its own error and every extra (cross-field) one.
 * `fieldsFor(tool)` must be stable (module level). `mainField` picks the box
 * examples fill (default: the first textarea, else the first text field).
 * `onEdit()` runs on every change, typed or filled from an example.
 * `tooLong` is true while a text field is over its limit (Run is disabled for it).
 */
export function useToolForm(tool, saved, { fieldsFor = defaultFields, mainField = mainTextField, onEdit = nothing } = {}) {
  const { t } = useTranslation("tools");
  const fields = useMemo(() => withFieldHints(fieldsFor(tool, t)), [tool, fieldsFor, t]);
  const [values, setValues] = useState(() => initialValues(fields, saved));
  const [errors, setErrors] = useState({});
  const extraIds = useRef([]);
  const main = mainField(fields);

  const setValue = (field, value) => {
    const stale = new Set([field.id, ...extraIds.current]);
    extraIds.current = [];
    setValues((prev) => ({ ...prev, [field.id]: value, ...masksOf(fields, field) }));
    setErrors((prev) => (Object.keys(prev).some((id) => stale.has(id)) ? Object.fromEntries(Object.entries(prev).filter(([id]) => !stale.has(id))) : prev));
    onEdit();
  };

  const validate = (extra = {}) => {
    extraIds.current = Object.keys(extra);
    const found = { ...validateAll(fields, values, t), ...extra };
    setErrors(found);
    const firstBad = fields.find((f) => found[f.id]);
    if (firstBad) document.getElementById(fieldDomId(tool.slug, firstBad.id))?.focus();
    return !firstBad;
  };

  const fillMain = (text) => {
    if (!main) return;
    setValue(main, clipText(text, main.max_length));
    document.getElementById(fieldDomId(tool.slug, main.id))?.focus();
  };

  const tooLong = anyTooLong(fields, values);

  /**
   * Puts earlier inputs back in the form. Files are never kept in history, so an upload
   * field keeps whatever is picked now instead of being emptied (with its painted mask).
   */
  const restore = (saved) => {
    extraIds.current = [];
    setValues((prev) => {
      const next = initialValues(fields, saved);
      for (const f of fields) if (keepsCurrent(f) && f.id in prev) next[f.id] = prev[f.id];
      return next;
    });
    setErrors({});
    onEdit();
  };

  /** Puts kept files and masks back ({fieldId: value}, upload fields only), e.g. after a sign-in. */
  const fillUploads = (uploads) => {
    const ids = new Set(fields.filter((f) => UPLOAD_TYPES.has(f.type)).map((f) => f.id));
    const next = Object.fromEntries(Object.entries(uploads).filter(([id]) => ids.has(id)));
    if (Object.keys(next).length) setValues((prev) => ({ ...prev, ...next }));
  };

  return { fields, values, errors, setValue, validate, main, fillMain, tooLong, restore, fillUploads };
}
