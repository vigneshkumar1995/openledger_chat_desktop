/**
 * The ONE model offered when a generation fails.
 * ------------------------------------------------------------------
 * A model that declines a prompt will decline it again, so "try again"
 * is useless advice on its own — the only thing that can change the
 * outcome is a different model. This file decides which one.
 *
 * ⚠️ ONE BUTTON, NEVER TWO (2026-11-23). It used to offer both a
 * filtered and an unfiltered alternative side by side and let the
 * reader choose. The brief asked for the choice to be made here, from
 * what we actually know about the failure, so this returns an array of
 * AT MOST ONE entry. The array shape is kept because the card maps over
 * it and an empty list already means "no button".
 *
 * ⚠️ OFFERED, NEVER APPLIED. Nothing here switches a model by itself.
 * The id becomes a button; a generation only ever restarts because the
 * reader pressed it. Auto-substituting a model the reader did not
 * choose is the exact bug that was removed from Auto for video, and an
 * UNFILTERED substitution would be a considerably worse version of it.
 *
 * ⚠️ IDS, VERIFIED AGAINST THE LIVE CATALOGUE (re-checked 2026-11-23).
 * Traps in there:
 *   • `grok-imagine-video` and `Grok-Imagine-Video` are DIFFERENT ids
 *     with the SAME label, same tier, same capabilities. The lowercase
 *     one is used, matching every other id's spelling; picking by label
 *     would be a coin toss.
 *   • there is no plain "wan-3.0-pro" — the Pro variant exists only as
 *     `wan-3.0-pro-uncensored` ("Wan 3.0 Pro (Unfiltered)"), which is
 *     the unfiltered model this wants anyway.
 *
 * ⚠️ ALL SIX ARE PRO-TIER. The button is shown to everyone and the plan
 * is checked when it is PRESSED, which is how the model picker already
 * behaves: a locked row is clickable and explains itself rather than
 * being silently absent. Hiding it would leave a Free reader looking at
 * a refusal with no way forward and no reason given.
 */

import {
  IMAGE_TO_IMAGE,
  IMAGE_TO_VIDEO,
  TEXT_TO_IMAGE,
  TEXT_TO_VIDEO,
  hasCapability,
} from "@/lib/ai/capabilities";
import {
  CONTENT_BLOCKED,
  GENERATION_FAILED,
  UPSTREAM_UNAVAILABLE,
} from "./provider-error";

/** @typedef {"sensored"|"unsensored"} FallbackFlavour */

/**
 * Keyed by GENERATION DIRECTION, not by kind.
 *
 * ⚠️ THIS IS THE DEFECT THE DIRECTION KEY FIXES. Keyed by kind, the two
 * image entries were `grok-imagine-image-2.0` and `lustify-v10-krea2` —
 * both `text-to-image` ONLY. So every failure on any of the TEN
 * image-to-image models in the catalogue offered two alternatives that
 * cannot edit a picture at all. Measured 2026-11-23.
 *
 * ⚠️ NO `video-to-video` ROW, DELIBERATELY. The catalogue carries four
 * such models and NONE of them is uncensored, so one of the two columns
 * could not be filled honestly; the direction simply gets no button.
 * The tab is behind VIDEO_TO_VIDEO_ENABLED anyway.
 */
export const BLOCKED_FALLBACKS = Object.freeze({
  [TEXT_TO_VIDEO]: Object.freeze({
    sensored: "grok-imagine-video",
    unsensored: "wan-3.0-pro-uncensored",
  }),
  [TEXT_TO_IMAGE]: Object.freeze({
    sensored: "grok-imagine-image-2.0",
    unsensored: "lustify-v10-krea2",
  }),
});

/**
 * The two directions served by ONE model, with no category labels.
 * ------------------------------------------------------------------
 * Specified 2026-11-23: "For Image-to-Image and Image-to-Video … we
 * currently have only one supported model for both censored and
 * uncensored use cases. Therefore, do not display separate Censored
 * Model and Uncensored Model labels or buttons."
 *
 * ⚠️ IT MATCHES THE ORIGINAL MAPPING TABLE, which named a PAIR for the
 * two text directions and a SINGLE model for these two. A censored
 * image-to-image entry was added here on the first pass and is what
 * this removes; the pair never existed in the product's own table.
 *
 * ⚠️ FILTERED ONLY (2026-12-01). These two directions start from a
 * picture the person uploaded, often of a real face. An unfiltered
 * model there is how fake intimate images of real people get made, so
 * the product decided to stop offering one after a failure. Both ids
 * are filtered models, and `fallbacksFor` also refuses any model the
 * catalogue marks unfiltered on these directions, in case a flag
 * changes under a stable id. When the filtered model is the one that
 * just failed there is no button; the card's wording still explains.
 *
 * ⚠️ STAND-INS RESTORED (2026-12-15), FILTERED ONLY. When the designated
 * model is the one that failed, the stand-in answers instead, so those
 * failures get a button again. Both stand-ins are filtered models on a
 * DIFFERENT provider from the designated one, so a refused provider key
 * still leaves a working retry. Checked against the live catalogue on
 * 2026-12-15: kling-v3.0-std and gpt-image-2-edit both publish
 * `["Incognito"]` and the direction they stand in for. The filtered-only
 * check in `usable` still applies to them, so a stand-in the catalogue
 * later tags uncensored is dropped, not offered.
 */
export const SINGLE_MODEL_FALLBACKS = Object.freeze({
  [IMAGE_TO_VIDEO]: Object.freeze({
    model: "grok-imagine-video",
    standIn: "kling-v3.0-std",
  }),
  [IMAGE_TO_IMAGE]: Object.freeze({
    model: "flux-3-klein-edit",
    standIn: "gpt-image-2-edit",
  }),
});

/** The two content categories a fallback can belong to. */
export const FALLBACK_FLAVOURS = Object.freeze(["sensored", "unsensored"]);

/** What the button calls itself. */
export const FLAVOUR_LABELS = Object.freeze({
  sensored: "Sensored",
  unsensored: "Unsensored",
});

/** The image-input direction of each kind, and its text-input twin. */
const DIRECTIONS_BY_KIND = Object.freeze({
  video: Object.freeze({ fromImage: IMAGE_TO_VIDEO, fromText: TEXT_TO_VIDEO }),
  image: Object.freeze({ fromImage: IMAGE_TO_IMAGE, fromText: TEXT_TO_IMAGE }),
});

/** Directions whose retry cannot run without a picture to work from. */
const NEEDS_IMAGE = Object.freeze([IMAGE_TO_IMAGE, IMAGE_TO_VIDEO]);

/**
 * Is this model an UNFILTERED one?
 *
 * ⚠️ READ FROM THE CATALOGUE, NEVER FROM THE NAME. The gateway
 * publishes it on `visibility` — e.g. `["Incognito","uncensored"]` —
 * and `lib/ai/registry.js` already turns that same flag into the
 * "(Unfiltered)" suffix on the label, so this is the field the product
 * has always meant by the distinction, not a new convention.
 *
 * ⚠️ A NAME TEST WOULD GET IT WRONG TODAY. `lustify-v10-krea2`, which
 * this file configures as the UNSENSORED image fallback, carries no
 * "uncensored" or "unfiltered" anywhere in its id or label — only in
 * `visibility`. Checked against the live catalogue: all six fallbacks
 * above agree with their flag, derived independently of this config.
 *
 * ⚠️ "UNFILTERED" IS NOT A THIRD CATEGORY. The brief that asked for
 * this listed "Qwen Image Edit (Unfiltered)" as its own classification;
 * the catalogue publishes ONE boolean flag and that model carries it,
 * so it IS the uncensored image-to-image model. A third class would
 * have no field behind it. Settled with the user on 2026-11-23.
 *
 * @param {{visibility?: string[]}} model
 */
export function isUncensored(model) {
  return (model?.visibility || []).some(
    (v) => String(v).trim().toLowerCase() === "uncensored",
  );
}

/**
 * Does the catalogue actually SAY what category this model is?
 *
 * ⚠️ ABSENT IS NOT "FILTERED". `isUncensored` answers false both for a
 * model the gateway published as filtered and for one that published
 * nothing, and those are different facts. Measured: five models in the
 * live catalogue publish no `visibility` at all. All five are
 * embeddings or speech, so none can reach this card today; the check
 * costs a line and stops that being load-bearing.
 */
function knowsCategory(model) {
  return Array.isArray(model?.visibility);
}

/**
 * Which of the four directions did this run use?
 *
 * ⚠️ FROM THE MODEL'S OWN CAPABILITIES, and only ambiguous when the
 * model genuinely serves both. Most video models publish
 * `["text-to-video","image-to-video"]`, so for those the picture
 * decides; `heygen-avatar-iv` — the model in the report this was
 * written for — publishes `["image-to-video"]` alone and needs no
 * evidence at all.
 *
 * ⚠️ null IS A REAL ANSWER AND MEANS "NO BUTTON". A video-to-video-only
 * model, a model withdrawn from the catalogue since the failure, a chat
 * model: none of them has a configured alternative, and guessing a
 * direction would offer a model that does something else.
 *
 * @param {object} model
 * @param {{hadImage?: boolean}} [evidence]  did the run carry a picture
 * @returns {string|null}
 */
export function directionOf(model, { hadImage = false } = {}) {
  const pair = DIRECTIONS_BY_KIND[model?.kind];
  if (!pair) return null;
  const fromImage = hasCapability(model, pair.fromImage);
  const fromText = hasCapability(model, pair.fromText);
  if (fromImage && !fromText) return pair.fromImage;
  if (fromText && !fromImage) return pair.fromText;
  if (fromImage && fromText) return hadImage ? pair.fromImage : pair.fromText;
  return null;
}

/**
 * The category to offer when the error NAMES one.
 *
 * ⚠️ ONLY A CONFIRMED REFUSAL NAMES A CATEGORY. A filtered model that
 * declined the prompt tells you something about every other filtered
 * model, so the answer is the other category. Nothing else does: a
 * crash, an overload, a refused credential and an unclassified failure
 * all say nothing whatsoever about content, and those now show BOTH
 * buttons rather than a guess — specified 2026-11-23, "if the
 * application cannot reliably determine whether the error is related to
 * censored or uncensored content, display both".
 *
 * ⚠️ THIS REPLACED A LIKE-FOR-LIKE RULE, DELIBERATELY. Until that brief
 * a provider failure offered the SAME category as the failed model. It
 * was a defensible guess and it was still a guess; the product's answer
 * is to stop guessing and let the reader choose.
 */
function oppositeCategory(failedModel) {
  return isUncensored(failedModel) ? "sensored" : "unsensored";
}

/** Same upstream, so the same credentials, so the same failure. */
function sameProvider(a, b) {
  const one = String(a?.provider || "").trim().toLowerCase();
  const two = String(b?.provider || "").trim().toLowerCase();
  /* ⚠️ UNKNOWN COUNTS AS SAME. This is only consulted when the fault IS
     the provider's credentials, where an unprovable difference is not a
     difference — offering it would repeat the identical failure. */
  if (!one || !two) return true;
  return one === two;
}

/**
 * The single model to offer, resolved against the catalogue the reader
 * actually has.
 *
 * ⚠️ A MODEL THAT IS NOT IN THE CATALOGUE GETS NO BUTTON. The gateway's
 * list changes — models are withdrawn, and `isModelHiddenByConfig` can
 * remove one deliberately — so an id hardcoded above is a wish, not a
 * fact. Offering a button that cannot run would turn one failure into
 * two, with the second one unexplained. `available: false` is treated
 * the same way: the picker dims those rows because the gateway cannot
 * serve them today.
 *
 * @param {object[]} catalog
 * @param {object} [opts]
 * @param {object} [opts.failedModel]  catalogue entry that just failed
 * @param {boolean} [opts.refusal]  the failure was a content refusal
 * @param {boolean} [opts.requireDifferentProvider]  upstream credentials
 * @param {boolean} [opts.canSupplyImage]  can this retry path carry the
 *   reference picture? False on the two thread renderers, which call
 *   startMediaJob with no attachments.
 * @param {boolean} [opts.hadImage]  did the failed run carry one
 * @returns {{flavour: FallbackFlavour|null, model: object}[]}  0, 1 or 2
 *   entries — 2 only when the error names no content category, and never
 *   on the image-input directions
 */
export function fallbacksFor(catalog, opts = {}) {
  const {
    failedModel,
    refusal = false,
    requireDifferentProvider = false,
    canSupplyImage = true,
    hadImage = false,
  } = opts;
  if (!Array.isArray(catalog)) return [];

  const direction = directionOf(failedModel, { hadImage });
  if (!direction) return [];

  /**
   * One configured id, checked against the catalogue the reader has.
   * Returns null for every reason a button would not work.
   *
   * @param {string} id
   * @param {FallbackFlavour|null} flavour  null on the single-model
   *   directions, where the card shows no category label
   */
  const usable = (id, flavour) => {
    const model = catalog.find((m) => m?.id === id && m?.available !== false);
    if (!model) return null;

    /**
     * ⚠️ NEVER OFFER THE MODEL THAT JUST FAILED. It is a configured
     * fallback for its own direction, so without this a failure FROM
     * Grok Imagine Video answered with a button reading "try Grok
     * Imagine Video" — seen in a report. Applies whatever the reason
     * was: re-running the identical request on the identical model is
     * not an alternative, it is the same thing again.
     */
    if (failedModel?.id && model.id === failedModel.id) return null;

    /**
     * ⚠️ THE ALTERNATIVE MUST ACTUALLY DO THIS DIRECTION. The config
     * says it does; the catalogue is the authority, and the two can
     * drift when the gateway changes a model's capabilities under a
     * stable id.
     */
    if (!hasCapability(model, direction)) return null;

    /**
     * ⚠️ FOR AN UPSTREAM CREDENTIAL FAILURE ONLY. A provider's key being
     * refused says nothing about any OTHER provider, and everything
     * about its own models. An ordinary 500 is the opposite, so this
     * must not apply there — it would withhold a good retry.
     */
    if (requireDifferentProvider && sameProvider(model, failedModel)) return null;

    /**
     * ⚠️ NO BUTTON WHEN THE RETRY CANNOT CARRY THE PICTURE. An
     * image-to-image or image-to-video retry needs the original image;
     * the live media-job card has it (retryMediaJobWith passes
     * job.attachments) but the two thread renderers call startMediaJob
     * without attachments, so pressing the button there would either
     * fail on a model that requires an image or silently run a
     * DIFFERENT, text-only generation.
     */
    if (!canSupplyImage && (NEEDS_IMAGE.includes(direction) || model.requiresImage)) {
      return null;
    }

    /** ⚠️ NEVER AN UNFILTERED MODEL FOR A PERSON'S OWN PICTURE. */
    if ((NEEDS_IMAGE.includes(direction) || hadImage) && isUncensored(model)) return null;

    return { flavour, model };
  };

  /**
   * ⚠️ THE IMAGE-INPUT DIRECTIONS GET ONE UNLABELLED BUTTON, WHATEVER
   * WENT WRONG. One model serves both content categories here, so a
   * "for Sensored / for Unsensored" pair would be a distinction the
   * product does not make — see SINGLE_MODEL_FALLBACKS. `flavour` is
   * null and the card renders a neutral eyebrow for it.
   */
  const single = SINGLE_MODEL_FALLBACKS[direction];
  if (single) {
    const hit = usable(single.model, null) || (single.standIn ? usable(single.standIn, null) : null);
    return hit ? [hit] : [];
  }

  const ids = BLOCKED_FALLBACKS[direction];
  if (!ids) return [];

  /**
   * ⚠️ ONE BUTTON ONLY WHEN THE ERROR NAMES A CATEGORY — a confirmed
   * content refusal, from a model whose own category the catalogue
   * publishes. Both of those are required: an unpublished category
   * ("absent is not filtered") leaves us with nothing to be opposite TO.
   */
  if (refusal && knowsCategory(failedModel)) {
    const flavour = oppositeCategory(failedModel);
    const hit = usable(ids[flavour], flavour);
    return hit ? [hit] : [];
  }

  /**
   * ⚠️ OTHERWISE BOTH, IN FILTERED-FIRST ORDER. Each is still filtered
   * by everything above, so "both" routinely resolves to one — e.g. a
   * refused credential where only one alternative is on another
   * provider.
   */
  return FALLBACK_FLAVOURS.map((flavour) => usable(ids[flavour], flavour)).filter(Boolean);
}

/**
 * Does this failure get the card at all?
 *
 * ⚠️ ONE PLACE, BECAUSE THREE RENDERERS ASK IT. PendingMediaJobs, the
 * live thread failure and the restored one each decide independently
 * whether to draw the card or the ordinary notice, and a rule written
 * three times is a rule that will be three rules.
 *
 * ⚠️ AN UPSTREAM CREDENTIAL FAILURE GETS THE CARD ONLY WITH A BUTTON.
 * Its existing notice already says what happened and that it needs
 * attention on the server, which is MORE than a card with no action
 * would say. A refusal and a provider failure still get the card either
 * way: their wording is the point, and "another model" remains the
 * right advice even when this file cannot name one.
 */
export function offersCard(errorCode, fallbacks = []) {
  if (errorCode === CONTENT_BLOCKED || errorCode === GENERATION_FAILED) {
    return true;
  }
  if (errorCode === UPSTREAM_UNAVAILABLE) return fallbacks.length > 0;
  return false;
}
