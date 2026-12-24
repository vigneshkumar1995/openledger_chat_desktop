/** Field values: defaults, restoring kept inputs, and validation before a run. */

import { tx } from "@/lib/i18n/translate";
import { charCount, isBlankText, requiredMessage, tooLongMessage } from "../text-input";

export const MB = 1024 * 1024;
export const IMAGE_TYPES = Object.freeze(["image/png", "image/jpeg", "image/webp"]);
const FILE_EXT = Object.freeze({ pdf: ["application/pdf"], docx: ["application/vnd.openxmlformats-officedocument.wordprocessingml.document"], txt: ["text/plain"], md: ["text/markdown"] });

const optionValues = (field) => field.options.map((o) => o.value);
const isOption = (field, value) => optionValues(field).includes(field.numeric ? String(value) : value);
/** Workspace controls marked `numeric` keep numbers in their values while options stay strings. */
export const fromOption = (field, raw) => (field.numeric ? Number(raw) : raw);
const asList = (value) => (Array.isArray(value) ? value : value ? [value] : []);
const extensionOf = (name) => String(name || "").toLowerCase().split(".").pop();

export function defaultValue(field) {
  switch (field.type) {
    case "text":
    case "textarea":
      return field.default ?? "";
    case "url":
      return "";
    case "select":
    case "segmented":
      return fromOption(field, field.default && optionValues(field).includes(field.default) ? field.default : field.options[0].value);
    case "toggle":
      return field.default ?? false;
    case "number":
      return field.default ?? field.min;
    case "image":
      return [];
    default:
      return null;
  }
}

function restorable(field, value) {
  switch (field.type) {
    case "text":
    case "textarea":
    case "url":
      return typeof value === "string";
    case "select":
    case "segmented":
      return isOption(field, value) && typeof value === (field.numeric ? "number" : "string");
    case "toggle":
      return typeof value === "boolean";
    case "number":
      return typeof value === "number" && value >= field.min && value <= field.max;
    default:
      return false;
  }
}

/** Defaults, with any kept value that still fits its field laid over them. */
export function initialValues(fields, saved = null) {
  return Object.fromEntries(fields.map((f) => [f.id, saved && restorable(f, saved[f.id]) ? saved[f.id] : defaultValue(f)]));
}

function isHttpUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
}

export function acceptsFile(field, file) {
  const type = String(file?.type || "");
  if (field.type === "image") return IMAGE_TYPES.includes(type);
  if (field.type === "audio") return type.startsWith("audio/") || ["mp3", "m4a", "wav", "ogg", "webm", "flac"].includes(extensionOf(file?.name));
  if (field.type === "video") return type.startsWith("video/") || ["mp4", "mov", "webm"].includes(extensionOf(file?.name));
  if (field.type === "file") return field.accept.some((ext) => extensionOf(file?.name) === ext || FILE_EXT[ext].includes(type));
  return true;
}

export const fileTooLarge = (field, file) => typeof field.max_mb === "number" && (file?.size ?? 0) > field.max_mb * MB;

function fileError(field, value, t) {
  const files = asList(value);
  if (!files.length) return field.required ? t("tools:form.addFile", "Add {{label}}.", { label: field.label.toLowerCase() }) : null;
  if (field.type === "image" && files.length > field.count)
    return t("tools:form.tooManyImages", { count: field.count, defaultValue_one: "Add at most {{count}} image.", defaultValue_other: "Add at most {{count}} images." });
  if (files.some((f) => !acceptsFile(field, f))) return t("tools:form.fileType", "That file type isn't supported here.");
  if (files.some((f) => fileTooLarge(field, f))) return t("tools:form.fileSize", "Each file must be {{mb}} MB or smaller.", { mb: field.max_mb });
  return null;
}

/** The message for one field, or null when it is fine. Submit-time, so tx() (the page's language) is the default. */
export function validateField(field, value, t = tx) {
  switch (field.type) {
    case "text":
    case "textarea": {
      const text = typeof value === "string" ? value : "";
      if (field.required && isBlankText(text)) return requiredMessage(field.label, t);
      if (charCount(text) > field.max_length) return tooLongMessage(field.label, field.max_length, t);
      return null;
    }
    case "url": {
      const text = typeof value === "string" ? value.trim() : "";
      if (!text) return field.required ? requiredMessage(field.label, t) : null;
      return isHttpUrl(text) ? null : t("tools:form.url", "Enter a full link that starts with https://");
    }
    case "select":
    case "segmented":
      return isOption(field, value) || !field.required ? null : t("tools:form.pickOption", "Pick an option.");
    case "toggle":
      return field.required && value !== true ? t("tools:form.tick", "Tick this box to continue.") : null;
    case "number":
      if (typeof value !== "number" || !Number.isFinite(value)) return t("tools:form.number", "Enter a number.");
      return value < field.min || value > field.max ? t("tools:form.numberRange", "Use a number from {{min}} to {{max}}.", { min: field.min, max: field.max }) : null;
    case "mask":
      return field.required && !value?.strokes?.length ? t("tools:form.maskRequired", "Paint over the part you want to change.") : null;
    default:
      return fileError(field, value, t);
  }
}

/** A text field holding more characters than it allows: checked as the person types, not only on Run. */
export const isTooLong = (field, value) => (field.type === "text" || field.type === "textarea") && typeof value === "string" && charCount(value) > field.max_length;

/** True while any text field is over its limit; Run stays disabled until it is not. */
export const anyTooLong = (fields, values) => fields.some((f) => isTooLong(f, values[f.id]));

/** {fieldId: message} for every field that is not fine (empty when all are). */
export function validateAll(fields, values, t = tx) {
  return Object.fromEntries(fields.map((f) => [f.id, validateField(f, values[f.id], t)]).filter(([, message]) => message));
}

/**
 * Browser-only hints on the tool's fields: the first photo field takes pasted
 * images, and photos a mask is painted over are uploaded upright.
 */
export function withFieldHints(fields) {
  const firstImage = fields.find((f) => f.type === "image");
  const painted = new Set(fields.filter((f) => f.type === "mask").map((f) => f.of));
  return fields.map((f) => (f.type === "image" ? { ...f, pasteTarget: f === firstImage, upright: painted.has(f.id) } : f));
}
