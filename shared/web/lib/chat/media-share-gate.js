"use client";

/**
 * May this piece of generated media be published to the Community Feed?
 * ------------------------------------------------------------------
 * ⚠️ ONE ANSWER, FOUR SURFACES. The Share button is rendered from the
 * message action row, the hover overlay on an individual image, the
 * pending-media-job card and the page-wide image viewer — and each
 * knows something different about what produced the media. Without a
 * shared rule they would drift, and the one that drifts is the one that
 * publishes.
 *
 * ⚠️ IT FAILS CLOSED, BY DECISION. A model that is not in the catalogue
 * — an old conversation whose model has since been retired, or media
 * stored before the model was recorded — cannot be shown to be safe, so
 * it is not offered. The alternative was to publish anything we could
 * not identify.
 *
 * ⚠️ THE TAG IS THE BACKEND'S. See isUncensoredModel: nineteen models
 * carry it and only fifteen say so in their id, so nothing here reads
 * names.
 *
 * ⚠️ PROMPT RATING (user, 2026-12-17, same day). Hiding Share on every
 * filterless result also hid it on a world map. A model with no safety
 * filter (flux-3-klein, its edit twin, the retired qwen-image-2-1 pair,
 * or safety_filter false) is now shareable when the message's
 * `custom.contentPolicy` is "STANDARD" —
 * Auto's classifier rating, or the explicit-words test for a hand-picked
 * model (rateImagePrompt). Anything else, or no rating at all (older
 * messages, media jobs, Compare), stays unshareable. The uncensored side
 * (tag, id, LUSTIFY, the uncensored edit) is never shareable.
 *
 * ⚠️ NO SAFETY FILTER IS NOT SHAREABLE EITHER (user, 2026-12-17). Auto's
 * "censored" image model, then qwen-image-2-1, is self-hosted with no filter
 * and returned a nude image that offered Share, because it carries no
 * uncensored tag. So the gate also refuses the mobile app's rule
 * (isMobileUnsafeModel: the tag, an unfiltered id, or safety_filter
 * false) and, since the gateway's flags are not reliable, Auto's four
 * Private image models by id. Every result of those models loses Share,
 * harmless ones too: one picture cannot be judged, and the gate fails
 * closed.
 */

import { getModel } from "@/lib/ai/registry";
import { isUnfilteredModel } from "@/lib/ai/model-visibility";
import {
  CENSORED_IMAGE_EDIT_ID,
  CENSORED_IMAGE_ID,
  RETIRED_CENSORED_IMAGE_IDS,
  UNCENSORED_IMAGE_EDIT_ID,
  UNCENSORED_IMAGE_ID,
} from "@/lib/ai/auto-model-client";

/* Auto's uncensored image side: never shareable, whatever the prompt. */
const NEVER_IDS = [UNCENSORED_IMAGE_ID, UNCENSORED_IMAGE_EDIT_ID];
/* No safety filter, but the censored side: shareable for a STANDARD prompt only. */
const FILTERLESS_IDS = [CENSORED_IMAGE_ID, CENSORED_IMAGE_EDIT_ID, ...RETIRED_CENSORED_IMAGE_IDS];
import { useModelCatalog } from "@/lib/chat/model-store";

/**
 * @param {string|null|undefined} modelId the model that produced the media
 * @param {Array} catalog the live model catalogue
 * @param {string|null} [contentPolicy] the message's prompt rating (custom.contentPolicy)
 * @returns {boolean} true ONLY when the model is known and permitted
 */
export function canShareFromModel(modelId, catalog, contentPolicy = null) {
  if (typeof modelId !== "string" || !modelId.trim()) return false;
  if (NEVER_IDS.includes(modelId)) return false;
  if (!Array.isArray(catalog) || catalog.length === 0) return false;
  const entry = getModel(modelId, catalog);
  if (!entry) return false;
  if (NEVER_IDS.includes(entry.id) || isUnfilteredModel(entry)) return false;
  const filterless = FILTERLESS_IDS.includes(modelId) || FILTERLESS_IDS.includes(entry.id) || entry.safetyFilter === false;
  return filterless ? contentPolicy === "STANDARD" : true;
}

/** Hook form, for the surfaces that render inside React. */
export function useCanShareFromModel(modelId, contentPolicy = null) {
  const catalog = useModelCatalog();
  return canShareFromModel(modelId, catalog, contentPolicy);
}

/**
 * Marks an <img> the viewer may offer Share on.
 *
 * ⚠️ POSITIVE, NOT NEGATIVE, BECAUSE THE GATE FAILS CLOSED. The image
 * viewer collects pictures by scanning the DOM (see
 * lib/chat/image-viewer-store.js) and so has no message to consult. A
 * "do not share" mark would mean every unmarked image anywhere — a
 * Council column, an upload, anything added later — silently became
 * shareable. An opt-in mark means the default is no.
 */
export const SHARE_OK_ATTR = "data-share-ok";

/** Spread onto an <img> that may be shared. Renders nothing when not. */
export function shareOkAttrs(canShare) {
  return canShare ? { [SHARE_OK_ATTR]: "true" } : {};
}
