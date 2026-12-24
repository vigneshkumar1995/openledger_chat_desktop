/** Typed text as the reader sees it, shared by the browser form and the run endpoint. */

import { tx } from "@/lib/i18n/translate";

const BLANK = "\\p{White_Space}\\p{Cf}\\u115F\\u1160\\u3164\\uFFA0\\u2800";
const MODIFIERS = "\\u034F\\u180B-\\u180D\\u180F\\uFE00-\\uFE0F\\u{E0100}-\\u{E01EF}";
const EDGES = new RegExp(`^[${BLANK}]+|[${BLANK}]+$`, "gu");
const UNSEEN = new RegExp(`[${BLANK}${MODIFIERS}]`, "gu");

/** Nothing a person can see: only spaces, zero-width or other invisible characters. */
export const isBlankText = (text) => !text.replace(UNSEEN, "");

/** Spaces and invisible characters cut from both ends; "" when nothing visible is left. */
export const cleanText = (text) => (isBlankText(text) ? "" : text.replace(EDGES, ""));

/** Length in characters as the reader counts them (an emoji is one, not two). */
export function charCount(text) {
  let count = 0;
  for (const _ of text) count += 1;
  return count;
}

/** The first `max` characters, never splitting an emoji in half. */
export const clipText = (text, max) => (text.length <= max ? text : Array.from(text).slice(0, max).join(""));

/** A field's label without a trailing "(optional)". */
export const fieldName = (label) => label.replace(/\s*\(optional\)\s*$/i, "");
const endsSentence = (label) => /[.?!]$/.test(fieldName(label));

/**
 * The form's messages. `t` is the component's t() when one renders the
 * message; without it, tx(): the page's language in the browser, English on
 * the server (the run endpoint's own check).
 */
export const requiredMessage = (label, t = tx) =>
  endsSentence(label)
    ? t("tools:form.requiredQuestion", "Fill in “{{label}}”", { label: fieldName(label) })
    : t("tools:form.required", "Fill in “{{label}}”.", { label: fieldName(label) });
export const tooLongMessage = (label, max, t = tx) =>
  t("tools:form.tooLong", "“{{label}}” is too long (max {{max}} characters).", { label: fieldName(label), max: max.toLocaleString("en-US") });
