/**
 * What each visibility tag means, in words.
 * ------------------------------------------------------------------
 * The gateway publishes these as bare labels ("Incognito", "TEE") and a
 * bare label tells a reader nothing about what happens to their prompt —
 * which is the one thing these tags exist to communicate. The copy lives
 * here rather than in the picker so the tooltip and the info card cannot
 * describe the same tag differently.
 *
 * Keyed lower-case because the gateway's casing is not consistent
 * ("uncensored" alongside "Incognito"). An UNKNOWN value falls through
 * to null and the pill keeps its plain label — a tag the backend adds
 * later renders correctly, it simply has no explanation until someone
 * writes one.
 */

import { msg } from "@/lib/i18n/msg";

/* Translatable form; DESCRIPTIONS below is its English. Render with
   tm(t, visibilityDescriptionMsg(value)). */
const DESCRIPTION_MSGS = {
  incognito: msg(
    "chat:visibility.incognito.description",
    "The model provider may retain your prompt data, but it is not associated with your identity.",
  ),
  tee: msg(
    "chat:visibility.tee.description",
    "Prompts are processed in a secure Trusted Execution Environment (TEE), so the model provider can’t access your data.",
  ),
  anonymous: msg(
    "chat:visibility.anonymous.description",
    "Your requests are sent to the provider without any account or identity information.",
  ),
  web: msg(
    "chat:visibility.web.description",
    "This model can search the web, so parts of your prompt may be shared with search providers.",
  ),
  uncensored: msg(
    "chat:visibility.uncensored.description",
    "This model applies little or no content filtering. Responses may be explicit or offensive.",
  ),
};

const DESCRIPTIONS = Object.fromEntries(Object.entries(DESCRIPTION_MSGS).map(([k, m]) => [k, m.defaultValue]));

/**
 * How a visibility value is SPELLED on the pill.
 *
 * The API sends raw lowercase values ("uncensored", "web", "vision"),
 * which were rendered verbatim — so the pills read "uncensored" beside
 * properly-cased model names. This is the one place that decides, so the
 * pill and the info card can never disagree, exactly as the descriptions
 * above already do.
 *
 * ⚠️ "Uncensored", NOT "Unfiltered". The style guide prefers Unfiltered,
 * but the content review's own decision on this row was to keep the
 * recognizable capability term unless Unfiltered becomes the official
 * model label.
 */
/* Translatable word labels (TEE and E2EE are acronyms and stay as they are). */
const LABEL_MSGS = {
  incognito: msg("chat:visibility.incognito.label", "Incognito"),
  anonymous: msg("chat:visibility.anonymous.label", "Anonymous"),
  web: msg("chat:visibility.web.label", "Web"),
  uncensored: msg("chat:visibility.uncensored.label", "Uncensored"),
  vision: msg("chat:visibility.vision.label", "Vision"),
};

const LABELS = {
  tee: "TEE",
  /* Sent upper-case by the gateway, and NOT derivable: see the acronym
     note in visibilityLabel for what the fallback used to make of it. */
  e2ee: "E2EE",
  ...Object.fromEntries(Object.entries(LABEL_MSGS).map(([k, m]) => [k, m.defaultValue])),
};

/**
 * The label for DISPLAY: a msg() descriptor for a tag we have words
 * for, otherwise the plain label (render either with tm(t, …)).
 * `fallback` is used for an unknown value when given (a filter row's
 * own label), else visibilityLabel(value).
 */
export function visibilityLabelMsg(value, fallback) {
  const key = typeof value === "string" ? value.trim().toLowerCase() : "";
  return LABEL_MSGS[key] || fallback || visibilityLabel(value);
}

/** The explanation as a msg() descriptor, or null when we have none. */
export function visibilityDescriptionMsg(value) {
  if (typeof value !== "string") return null;
  return DESCRIPTION_MSGS[value.trim().toLowerCase()] ?? null;
}

/**
 * @param {string} value a raw visibility value from the API
 * @returns {string} the label to render; unknown values keep the API's
 *   own spelling rather than being dropped, so a new tag still reads
 *   like the others.
 */
export function visibilityLabel(value) {
  if (typeof value !== "string" || !value.trim()) return "";
  const raw = value.trim();
  const key = raw.toLowerCase();
  if (LABELS[key]) return LABELS[key];
  /**
   * ⚠️ AN ACRONYM KEEPS THE CASING THE API SENT. Lower-casing and then
   * capitalizing the first letter is right for a word and wrong for
   * every acronym — measured: "E2EE" came out "E2ee" and "NSFW" came
   * out "Nsfw". A value that already carries an upper-case letter was
   * spelled that way deliberately upstream, so it is left exactly as
   * sent; only an all-lower-case value ("uncensored") is capitalized.
   *
   * It matters more than it did: these labels now name the FILTER rows
   * too (visibilityFiltersFor), not just the pills.
   */
  if (/[A-Z]/.test(raw)) return raw;
  return key.charAt(0).toUpperCase() + key.slice(1);
}

/** @returns {string|null} the explanation, or null when we have none. */
export function visibilityDescription(value) {
  if (typeof value !== "string") return null;
  return DESCRIPTIONS[value.trim().toLowerCase()] ?? null;
}

/**
 * The model's visibility values, cleaned up.
 *
 * Accepts the array the API sends (["TEE","uncensored"]) and a comma
 * string, since one deployment sending the other shape should not blank
 * the tags. Blanks and duplicates are dropped.
 *
 * ⚠️ ONE DEFINITION, because the pills and the FILTER must agree. This
 * used to live privately in model-selector.jsx; a filter that parsed
 * `visibility` even slightly differently would hide a model whose own
 * row displayed the very tag being filtered on.
 *
 * @returns {string[]} empty when the field is missing or has no values
 */
export function visibilityValuesOf(model) {
  const raw = model?.visibility;
  const parts = Array.isArray(raw) ? raw : String(raw ?? "").split(",");
  const seen = new Set();
  for (const part of parts) {
    const value = String(part ?? "").trim();
    if (value) seen.add(value);
  }
  return [...seen];
}

/**
 * Is this model one the backend has tagged UNCENSORED?
 *
 * ⚠️ THE TAG IS THE BACKEND'S, NOT A NAME MATCH, and the difference is
 * four models. Fifteen ids end in "-uncensored", but NINETEEN carry the
 * tag — `Qwen3-27b`, `qwen3.8-27b`, `gemma-4-26b` and the image model
 * `lustify-v10-krea2` say nothing about it in their id or their label.
 * Matching the id suffix would have let an image generator publish
 * straight to the public feed. Measured against the live catalogue.
 *
 * Reuses visibilityValuesOf so there is ONE reading of this field; the
 * pills, the filters and this all agree, and a model the backend
 * reclassifies changes here the same day.
 */
export function isUncensoredModel(model) {
  return visibilityValuesOf(model).some(
    (value) => value.trim().toLowerCase() === "uncensored",
  );
}

const UNFILTERED_ID = /uncensored|unfiltered/i;

/**
 * The backend's uncensored tag OR an id that says so: the one test for
 * "never serve this in the mobile app" and for Auto's guest text pick, so a
 * model whose tag is missing from a catalogue entry is still caught by name.
 */
export function isUnfilteredModel(model) {
  return isUncensoredModel(model) || UNFILTERED_ID.test(String(model?.id ?? ""));
}

/**
 * What the mobile app never lists or runs: an uncensored model, or one the
 * gateway says has no safety filter (`safety_filter: false`, e.g. our
 * self-hosted image models).
 */
export function isMobileUnsafeModel(model) {
  return isUnfilteredModel(model) || model?.safetyFilter === false;
}

/** No filter — every model, whatever it is tagged. */
export const VISIBILITY_ALL = "all";

/** What the "everything" row is called. */
export const VISIBILITY_ALL_LABEL_MSG = msg("chat:visibility.all", "All models");
const VISIBILITY_ALL_LABEL = VISIBILITY_ALL_LABEL_MSG.defaultValue;

/**
 * Reading order for the tags we already know about.
 *
 * ⚠️ THIS DECIDES ORDER, NOT WHICH OPTIONS EXIST. Which tags the menu
 * offers is answered by the catalogue (visibilityFiltersFor below), so
 * one the gateway adds tomorrow still appears — it simply sorts after
 * the known ones instead of having a place assigned here. Same split as
 * DIRECTION_LABELS in lib/ai/model-tabs.js, for the same reason.
 *
 * The sequence is how a reader scans the question these tags answer:
 * what happens to my prompt (Incognito, Anonymous, E2EE, TEE), what the
 * model may reach (Web, Vision), then the content warning (Uncensored).
 */
const VISIBILITY_ORDER = ["incognito", "anonymous", "e2ee", "tee", "web", "vision", "uncensored"];

/**
 * The visibility filters a set of models can offer.
 *
 * ⚠️ DERIVED, NEVER LISTED. This was a hardcoded three-row list — All,
 * Incognito, Web — while the gateway published E2EE, TEE, Anonymous,
 * Uncensored and Vision besides, so a row could display a pill the menu
 * flatly refused to filter on. Reading the values off the models means
 * a tag the backend adds ships with no client change, which is the same
 * reason directionsForKind derives the capability menu.
 *
 * ⚠️ KEYED LOWER-CASE, LABELLED FROM THE FIRST SPELLING SEEN. The
 * gateway's casing is not consistent ("Incognito" beside "uncensored"),
 * and two casings of one tag must not become two rows: matchesVisibility
 * compares lower-case, so both rows would return the same list. The raw
 * spelling is kept only to label the row, which is what lets an unknown
 * acronym read as the API writes it.
 *
 * @param {object[]} models the models the menu is offering
 * @returns {{id: string, label: string}[]} always at least the "All" row
 */
export function visibilityFiltersFor(models) {
  /* lower-case id -> the first spelling the catalogue used for it */
  const present = new Map();
  for (const model of Array.isArray(models) ? models : []) {
    for (const value of visibilityValuesOf(model)) {
      const id = value.toLowerCase();
      if (!present.has(id)) present.set(id, value);
    }
  }

  const known = VISIBILITY_ORDER.filter((id) => present.has(id));
  const extra = [...present.keys()].filter((id) => !VISIBILITY_ORDER.includes(id)).sort();

  return [
    { id: VISIBILITY_ALL, label: VISIBILITY_ALL_LABEL },
    ...[...known, ...extra].map((id) => ({ id, label: visibilityLabel(present.get(id)) })),
  ];
}

/**
 * Does this model carry the given visibility tag?
 *
 * ⚠️ COMPARED LOWER-CASE. The gateway's casing is not consistent — it
 * sends "Incognito" beside "uncensored" — so a literal match would drop
 * whichever spelling the backend changed its mind about.
 */
export function matchesVisibility(model, filterId) {
  if (!filterId || filterId === VISIBILITY_ALL) return true;
  const wanted = String(filterId).toLowerCase();
  return visibilityValuesOf(model).some((v) => v.toLowerCase() === wanted);
}
