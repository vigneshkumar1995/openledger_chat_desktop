/**
 * Request modes — which vendor serves a completion.
 * ------------------------------------------------------------------
 * The gateway routes by LiteLLM tag: send `x-litellm-tags: boost` and
 * the request goes to that mode's primary vendor, with an in-mode
 * backup if the primary fails. Sending nothing is the current
 * behaviour, exactly — which is what lets this ship with no default.
 *
 *   lazy   Surplus → OpenRouter     (image: Surplus → OrcaRouter)
 *   mid    Infron → OpenRouter      (image: AIML → OpenRouter)
 *   boost  OpenRouter → Infron      (image: OpenRouter → Surplus)
 *
 * ⚠️ THE TAG STRINGS ARE THE GATEWAY'S, NOT OURS. They are matched
 * server-side against each deployment's own `tags`, so renaming one
 * here silently stops routing rather than failing — the gateway just
 * falls through to the default deployment. Change them only with a
 * backend change.
 *
 * The control is hidden unless NEXT_PUBLIC_MODES_ENABLED is set — see
 * MODES_ENABLED. It was off while no deployment carried `tags` and
 * every mode resolved to the same vendor; measured 2026-10-27 the
 * gateway publishes one deployment per mode (517 records across 124
 * model names), so it is on, and the flag remains the way to take it
 * back off if the rollout is reverted.
 */

import { AUTO_MODEL_ID, GATEWAY_AUTO_POOL_ID } from "./auto-model-client";
import { FREE_TIER_MODEL_ID } from "./model-access";
import { msg } from "@/lib/i18n/msg";

/**
 * The tag values the gateway routes on. ORDER IS PICKER ORDER, and it
 * is the only thing that decides it — MODE_CHOICES is built from this
 * list, so a mode added or moved here moves in the UI with no UI edit.
 *
 * ⚠️ CHEAPEST FIRST, which is what makes the picker a SCALE rather than
 * a menu: left to right is "spend less" to "go faster", with Default
 * ahead of all three. Listed fastest-first once, which read as an
 * arbitrary sequence and contradicted the slider's own comment.
 */
export const MODE_IDS = ["lazy", "mid", "boost"];

/**
 * The mode a session starts in when nothing is stored.
 *
 * ⚠️ IT USED TO BE null — "send no tag", the gateway's own default
 * chain — and that is no longer true. Every request now carries
 * `boost` unless the reader says otherwise, which changes routing for
 * everyone and makes isModeBlocked() live by default: measured against
 * the live gateway on 2026-10-30, 62 of 66 chat models publish `boost`,
 * but only 14 of 23 image models do, so the whole flux family is
 * greyed out of the box. Auto and the free-tier model are exempt
 * (MODE_EXEMPT_IDS), so the DEFAULT SELECTION always remains sendable.
 *
 * One place decides this. lib/chat/mode-store.js reads it for both the
 * initial value and the restore fallback.
 */
export const DEFAULT_MODE = "boost";

/**
 * How each mode reads, in one place, so a picker and any later surface
 * cannot describe the same mode differently.
 */
/* Translatable forms (render with tm(t, …)); the plain-string maps
   below are their English and keep every string reader working. */
export const MODE_LABEL_MSGS = {
  lazy: msg("chat:modes.lazy.label", "Saver"),
  mid: msg("chat:modes.mid.label", "Balanced"),
  boost: msg("chat:modes.boost.label", "Boost"),
};

export const MODE_DESCRIPTION_MSGS = {
  lazy: msg("chat:modes.lazy.description", "Cheapest providers first."),
  mid: msg("chat:modes.mid.description", "A balance of speed and cost."),
  boost: msg("chat:modes.boost.description", "Fastest providers first."),
};

const englishOf = (msgs) => Object.fromEntries(Object.entries(msgs).map(([id, m]) => [id, m.defaultValue]));

export const MODE_LABELS = englishOf(MODE_LABEL_MSGS);

export const MODE_DESCRIPTIONS = englishOf(MODE_DESCRIPTION_MSGS);

/**
 * No mode, as a first-class choice rather than the absence of one.
 *
 * ⚠️ IT IS NOT CALLED "AUTO". It was, and "Auto" is already the Auto
 * MODEL sitting in the same composer row — two controls one centimetre
 * apart both reading "Auto" and meaning different things. "Default" says
 * the same thing about routing without borrowing the model's name.
 *
 * Its id is null, which is what mode-store persists and what the
 * transport sends as `undefined`: no tag, the gateway's default chain,
 * and every model visible.
 */
export const DEFAULT_MODE_CHOICE = {
  id: null,
  label: "Default",
  description: "Every model; the gateway picks the vendor.",
};

/**
 * The slider's stops, in order: Saver, Balanced, Boost.
 *
 * Built here rather than in the control so that a mode added to
 * MODE_IDS appears in the picker without touching the UI.
 *
 * ⚠️ DEFAULT IS NO LONGER A STOP. It was the first one, and it was
 * removed on request — three named speeds, no "no preference".
 * DEFAULT_MODE_CHOICE above is KEPT, not deleted: it is still what
 * `null` means to the transport, and putting the stop back is adding
 * one entry here rather than rebuilding the idea.
 *
 * ⚠️ ANYONE WHO HAD CHOSEN IT IS MIGRATED TO BOOST, ONCE, ON LOAD —
 * see restore() in lib/chat/mode-store.js. That rewrite is one-way and
 * deliberately so; the consequence is recorded there.
 */
export const MODE_CHOICES = [
  ...MODE_IDS.map((id) => ({
    id,
    label: MODE_LABELS[id],
    description: MODE_DESCRIPTIONS[id],
    labelMsg: MODE_LABEL_MSGS[id],
    descriptionMsg: MODE_DESCRIPTION_MSGS[id],
  })),
];

/**
 * Is this a mode this build knows about?
 *
 * ⚠️ THE ROUTE MUST CALL THIS BEFORE USING A MODE FROM A REQUEST BODY.
 * Tags are joined straight into an outbound header
 * (sessionHeaders in lib/ai/providers.js) and are also what the
 * gateway's spend log is keyed on, so an unchecked value lets a client
 * write arbitrary labels into our billing records.
 *
 * @param {unknown} value
 * @returns {boolean}
 */
export function isMode(value) {
  return typeof value === "string" && MODE_IDS.includes(value);
}

/** A mode as a tag list, or [] — shaped for spreading into `tags`. */
export function modeTags(value) {
  return isMode(value) ? [value] : [];
}

/**
 * The models a mode can serve.
 *
 * ⚠️ THIS NO LONGER DECIDES WHAT THE PICKER SHOWS — isModeBlocked()
 * below does. It is kept because filtering a list and judging ONE model
 * are different questions, and callers that genuinely want the subset
 * (a server-side pool, a count) should not have to re-derive it.
 *
 * An EXPLICITLY empty list (`modes: []`) means "no mode serves this"
 * and is filtered out; a null means the deployment said nothing. Those
 * two are treated differently here only in that null is kept — see
 * isModeBlocked for the rule the UI applies.
 *
 * @param {Array<{modes?: string[]|null}>} models
 * @param {string|null|undefined} mode
 */
export function forMode(models, mode) {
  const list = Array.isArray(models) ? models : [];
  if (!isMode(mode)) return list;
  return list.filter((m) => (m?.modes == null ? true : m.modes.includes(mode)));
}

/**
 * Models the mode rule does NOT apply to, by id.
 *
 * ⚠️ THESE ARE NOT CONVENIENCE EXEMPTIONS. Each one would otherwise
 * take away the ONLY model some user has:
 *
 *   auto / auto-model  Auto does not resolve in the browser — the route
 *                      picks a concrete model server-side and the tag
 *                      applies to THAT model. "Let the app choose" is
 *                      valid in every mode, and Auto is the default for
 *                      every paid plan: blocking it means picking Boost
 *                      stops a paying user sending anything at all.
 *
 *   the free-tier id   A guest or Free user can run exactly one chat
 *                      model, and the gateway publishes no `modes` for
 *                      it. Blocking it ends guest chat outside Default.
 *
 * Measured 2026-10-27 against the live gateway: all three ids are among
 * the 39 of 124 model names that publish no `modes` at all.
 */
const MODE_EXEMPT_IDS = new Set([
  AUTO_MODEL_ID,
  GATEWAY_AUTO_POOL_ID,
  FREE_TIER_MODEL_ID,
]);

/**
 * Kinds the mode rule does not apply to.
 *
 * ⚠️ VIDEO IS EXEMPT BECAUSE IT WAS NEVER ENROLLED. 0 of 33 video
 * deployments carry `modes` (measured 2026-10-27) — not a stalled
 * rollout but a whole kind the backend appears not to route this way.
 * Applying the rule would make video generation impossible in every
 * mode but Default. Raised with backend; remove this the day they
 * publish modes for video.
 *
 * ⚠️ AUDIO IS EXEMPT FOR THE SAME MEASURED REASON. 0 of the 4 audio
 * deployments carry `modes` (measured 2026-11-07 against the live
 * /model/info: 669 of 914 rows carry it, and not one of the audio
 * rows is among them). Without this, every row on the new Audio tab
 * renders greyed with "Not in Boost" and cannot be selected at all —
 * the tab would ship visibly broken, and the cause would look like the
 * tab rather than like a tag the backend never applied.
 *
 * Raised with backend alongside video; remove both the day they
 * publish modes for these kinds.
 */
const MODE_EXEMPT_KINDS = new Set([
  "video",
  "audio_speech",
  "audio_transcription",
]);

/**
 * Is this model unable to serve the active mode?
 *
 * ⚠️ UNLABELLED NOW MEANS BLOCKED, WHICH REVERSES forMode()'s RULE.
 * The gateway serves an unlabelled model under any tag — measured:
 * `qwen3-vl-32b-instruct` answers 200 with boost, lazy and no tag alike
 * — so nothing FAILS when one is used in a mode it does not publish.
 * What happens instead is that the request quietly takes the model's
 * default deployment, and the mode the user chose does nothing. Saying
 * so is the point of this function: a control that silently does
 * nothing is worse than one that says it cannot.
 *
 * @param {{id?: string, kind?: string, modes?: string[]|null}|null|undefined} model
 * @param {string|null|undefined} mode
 * @returns {boolean} false whenever no mode is active, so Default never blocks
 */
export function isModeBlocked(model, mode) {
  if (!isMode(mode) || !model) return false;
  if (MODE_EXEMPT_IDS.has(model.id)) return false;
  if (MODE_EXEMPT_KINDS.has(model.kind)) return false;
  return !(Array.isArray(model.modes) && model.modes.includes(mode));
}

/** The models the active mode can actually be used with. */
export function eligibleForMode(models, mode) {
  const list = Array.isArray(models) ? models : [];
  if (!isMode(mode)) return list;
  return list.filter((m) => !isModeBlocked(m, mode));
}

/** Warned once per process, like the Consensus drift warning. */
let warnedPartial = false;

/**
 * ⚠️ A HALF-LABELLED CATALOGUE IS INVISIBLE OTHERWISE. forMode() keeps
 * unlabelled models deliberately, which means a rollout that stalls
 * part-way looks exactly like one that finished: the picker is full
 * either way. This says which it is, once, in development.
 *
 * @param {Array<{id?: string, modes?: string[]|null}>} models
 */
export function warnPartialModeRollout(models) {
  if (process.env.NODE_ENV === "production" || warnedPartial) return;
  const list = Array.isArray(models) ? models : [];
  if (list.length === 0) return;
  const labelled = list.filter((m) => m?.modes != null);
  if (labelled.length === 0 || labelled.length === list.length) return;
  warnedPartial = true;
  console.warn(
    `[modes] ${labelled.length} of ${list.length} models publish \`modes\`; ` +
      "the rest are shown in every mode (see forMode in lib/ai/modes.js).",
  );
}

/**
 * Whether the mode control is shown at all.
 *
 * Read from the environment rather than hardcoded so the switch can be
 * flipped per deployment the moment the gateway starts tagging its
 * deployments, with no release. Set NEXT_PUBLIC_MODES_ENABLED=1 in
 * .env.local to turn it on.
 *
 * ⚠️ INLINE `process.env.<NAME>`, NOT A COMPUTED LOOKUP. Next replaces
 * NEXT_PUBLIC_* by literal text substitution at build time; read
 * indirectly (`process.env[name]`) it is undefined in the browser and
 * the control would never appear however the variable is set.
 */
export const MODES_ENABLED = process.env.NEXT_PUBLIC_MODES_ENABLED === "1";
