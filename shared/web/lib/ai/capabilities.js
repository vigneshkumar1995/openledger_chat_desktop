/**
 * Generation capability identifiers — CLIENT-SAFE.
 * ------------------------------------------------------------------
 * The four categories a model can serve, plus video-to-video:
 *
 *   text -> image     text -> video
 *   image -> image    image -> video     video -> video
 *
 * Deliberately its own module: the picker, the composer and the tab
 * config (all client) need these constants, while the metadata that
 * produces them lives in lib/ai/video-models.js and lib/ai/image-models.js,
 * which are server-only (they read process.env).
 *
 * These strings travel on each model's `capabilities` array, from
 * /model/info -> catalogForRequest (rendered into the page) -> the model store.
 *
 * Was lib/ai/video-capabilities.js, which carried only the two video
 * constants; image models had no capability concept at all, so an
 * image-editing model was indistinguishable from a text-to-image one.
 */

export const TEXT_TO_VIDEO = "text-to-video";
export const IMAGE_TO_VIDEO = "image-to-video";
export const VIDEO_TO_VIDEO = "video-to-video";
export const TEXT_TO_IMAGE = "text-to-image";
export const IMAGE_TO_IMAGE = "image-to-image";

/** True when a model advertises the given capability. */
export function hasCapability(model, capability) {
  return (
    Array.isArray(model?.capabilities) && model.capabilities.includes(capability)
  );
}

/**
 * How well a model matches a chosen direction — lower sorts first.
 *
 *   0  dedicated — it does this and nothing else of its kind
 *   1  versatile — it does this AND another direction
 *   2  no match  — defensive; a filtered list cannot contain one
 *
 * ⚠️ IT RANKS, IT DOES NOT FILTER, AND THE DIFFERENCE IS THE POINT. A
 * model that does both text-to-video and image-to-video is eligible for
 * BOTH filters and must stay in both lists; picking a direction should
 * change the ORDER, not the membership. Ranking dedicated models first
 * surfaces the specialists for the direction actually chosen, while the
 * versatile ones remain one scroll away instead of disappearing.
 *
 * `siblings` is the other directions of the SAME KIND — video has three,
 * image has two — so "does it do anything else?" is asked against the
 * right set rather than against every capability that exists.
 *
 * @param {{capabilities?: string[]}} model
 * @param {string} capability   the selected direction
 * @param {string[]} siblings   every direction this kind offers
 */
export function capabilityRank(model, capability, siblings) {
  if (!hasCapability(model, capability)) return 2;
  const others = (siblings || []).filter((c) => c !== capability);
  return others.some((c) => hasCapability(model, c)) ? 1 : 0;
}

/**
 * True when a model takes an IMAGE as input — the single question the
 * composer's attach button asks.
 *
 * Covers both directions a reference image is used: editing an image
 * (image -> image) and animating one (image -> video). Chat models are
 * not included; they gate on `vision` instead, which the gateway does
 * publish for them.
 */
export function acceptsImageInput(model) {
  return (
    hasCapability(model, IMAGE_TO_IMAGE) || hasCapability(model, IMAGE_TO_VIDEO)
  );
}

/**
 * True when a model takes a VIDEO as input.
 *
 * ⚠️ THIS IS WHY THE PAPERCLIP WAS MISSING ON ALEPH 2. The composer
 * asked only acceptsImageInput(), whose two capabilities are
 * IMAGE_TO_IMAGE and IMAGE_TO_VIDEO — VIDEO_TO_VIDEO is in neither, so
 * a model whose entire purpose is editing an uploaded clip offered no
 * way to upload one. The attach control now asks both questions.
 *
 * Deliberately a SEPARATE predicate rather than a third branch of
 * acceptsImageInput: the two answers pick different file types for the
 * `accept` attribute, and a caller that conflated them would offer a
 * video-to-video model a .png.
 */
export function acceptsVideoInput(model) {
  return hasCapability(model, VIDEO_TO_VIDEO);
}
