/**
 * Privacy filter — how much of the catalogue the reader is willing to use.
 * ------------------------------------------------------------------
 * Three levels, loosest first, because the control is a SCALE and the
 * order is its meaning:
 *
 *   min   everything the catalogue offers
 *   mid   Private, TEE and E2EE
 *   max   TEE and E2EE only
 *
 * ⚠️ THE TAGS ARE THE GATEWAY'S, READ OFF EACH MODEL. Nothing here
 * names a model. Eligibility is decided by the `visibility` values the
 * API publishes, through visibilityValuesOf/matchesVisibility in
 * lib/ai/model-visibility.js — the same parse the picker's pills and
 * its visibility menu already use, so a row can never display a tag
 * this file disagrees with.
 *
 * Measured against the live gateway 2026-10-30, 124 models:
 *
 *   Incognito 110 · web 30 · uncensored 17 · TEE 8 · E2EE 5
 *   Private 3 · Public 1 · vision 1 · untagged 1
 *
 *   min 124 → mid 11 → max 8
 *
 * ⚠️ AUTO IS NOT EXEMPT, UNLIKE THE SPEED MODE. lib/ai/modes.js exempts
 * `auto-model` because blocking it would stop a paying user sending at
 * all. The same exemption here would be a lie: Auto resolves to a
 * concrete model server-side, so nothing can promise that model runs in
 * a TEE. Auto carries ["Private"] and therefore survives `mid` and is
 * blocked at `max`, which is the honest answer. The free-tier model
 * carries ["Public"] and is blocked from `mid` up, for the same reason
 * — a guest at `mid` has no model, and that is the filter working.
 */

import { matchesVisibility } from "./model-visibility";
import { msg } from "@/lib/i18n/msg";

/** ORDER IS SLIDER ORDER: loosest to strictest. */
export const PRIVACY_LEVELS = ["min", "mid", "max"];

/** The default, and a true no-op: nothing is filtered until it moves. */
export const DEFAULT_PRIVACY = "min";

/* Translatable forms of the two maps below, for display (render with
   tm(t, …)). The plain-string maps stay as they were: they are the
   English, and the code that reads them as strings keeps working. */
export const PRIVACY_LABEL_MSGS = {
  min: msg("chat:privacy.levels.min.label", "Min"),
  mid: msg("chat:privacy.levels.mid.label", "Mid"),
  max: msg("chat:privacy.levels.max.label", "Max"),
};

export const PRIVACY_DESCRIPTION_MSGS = {
  min: msg("chat:privacy.levels.min.description", "Every model, whatever it is tagged."),
  mid: msg("chat:privacy.levels.mid.description", "Private, TEE and E2EE models only."),
  max: msg("chat:privacy.levels.max.description", "TEE and E2EE models only — hardware-protected prompts."),
};

const englishOf = (msgs) => Object.fromEntries(Object.entries(msgs).map(([id, m]) => [id, m.defaultValue]));

export const PRIVACY_LABELS = englishOf(PRIVACY_LABEL_MSGS);

export const PRIVACY_DESCRIPTIONS = englishOf(PRIVACY_DESCRIPTION_MSGS);

/**
 * The visibility tags each level accepts.
 *
 * ⚠️ null MEANS "NO FILTER", NOT "NO TAGS". `min` has to short-circuit
 * before the tag test, or it would block the one model the gateway
 * publishes with no visibility at all.
 *
 * Lower-case because matchesVisibility compares lower-case: the gateway
 * is not consistent about casing and sends "Private" and "TEE" beside
 * "uncensored".
 */
const ACCEPTED_TAGS = {
  min: null,
  mid: ["private", "tee", "e2ee"],
  max: ["tee", "e2ee"],
};

/** @returns {boolean} true for a level this build knows. */
export function isPrivacyLevel(value) {
  return typeof value === "string" && PRIVACY_LEVELS.includes(value);
}

/** The level, or the default when it is missing or from an older build. */
export function normalisePrivacy(value) {
  return isPrivacyLevel(value) ? value : DEFAULT_PRIVACY;
}

/**
 * Is this model excluded by the active privacy level?
 *
 * ⚠️ UNTAGGED MEANS BLOCKED above `min`, the same stance isModeBlocked
 * takes. A model the gateway publishes no `visibility` for cannot be
 * shown as satisfying a privacy promise — "we don't know" is not "yes".
 *
 * @param {{visibility?: string[]|string|null}|null|undefined} model
 * @param {string|null|undefined} level
 * @returns {boolean} false at `min`, so the default never blocks
 */
export function isPrivacyBlocked(model, level) {
  const accepted = ACCEPTED_TAGS[normalisePrivacy(level)];
  if (!accepted || !model) return false;
  return !accepted.some((tag) => matchesVisibility(model, tag));
}

/** The models the active level allows. */
export function eligibleForPrivacy(models, level) {
  const list = Array.isArray(models) ? models : [];
  const accepted = ACCEPTED_TAGS[normalisePrivacy(level)];
  if (!accepted) return list;
  return list.filter((m) => !isPrivacyBlocked(m, level));
}

/** The stops, in order, for the slider. */
export const PRIVACY_CHOICES = PRIVACY_LEVELS.map((id) => ({
  id,
  label: PRIVACY_LABELS[id],
  description: PRIVACY_DESCRIPTIONS[id],
  labelMsg: PRIVACY_LABEL_MSGS[id],
  descriptionMsg: PRIVACY_DESCRIPTION_MSGS[id],
}));
