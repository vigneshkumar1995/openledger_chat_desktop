"use client";

/**
 * "This model needs a file before it can run."
 * ------------------------------------------------------------------
 * The client-side half of the rule lib/ai/reference-image.js enforces
 * on the server. The route already refuses a send with no source and
 * says why — but only after the request has gone out, which costs a
 * round trip and puts a refusal in the thread for something the
 * composer could see. This answers before the send.
 *
 * ⚠️ IT DOES NOT REPLACE THE SERVER RULE. A client check is a courtesy;
 * the route stays authoritative, because nothing stops a caller posting
 * directly. The two are allowed to word things differently — these
 * sentences are the ones the brief specified, and the route's are
 * written for an error channel.
 *
 * ⚠️ THE DIRECTION IS NAMED FROM `capabilities`, NOT FROM `kind`. An
 * image model and a video model can both demand an image, and the
 * sentence has to say which kind of model is asking or it reads as a
 * non-sequitur beside a video picker.
 */

import {
  IMAGE_TO_IMAGE,
  IMAGE_TO_VIDEO,
  TEXT_TO_VIDEO,
  VIDEO_TO_VIDEO,
  hasCapability,
} from "@/lib/ai/capabilities";
import { tx } from "@/lib/i18n/translate";

/**
 * @param {object} args
 * @param {object|null} args.model     the selected catalogue entry
 * @param {boolean} args.hasImage      an image is attached
 * @param {boolean} args.hasVideo      a video is attached
 * @returns {string|null} the sentence to show, or null when the send
 *   may proceed.
 */
export function requiredInputProblem({ model, hasImage = false, hasVideo = false }) {
  if (!model) return null;

  /**
   * A model that edits video needs the clip.
   *
   * ⚠️ UNLESS IT CAN ALSO START FROM TEXT. A model advertising both
   * VIDEO_TO_VIDEO and TEXT_TO_VIDEO has a legitimate empty-composer
   * case, and demanding a file there would block a send the model
   * would have served.
   */
  if (hasCapability(model, VIDEO_TO_VIDEO) && !hasCapability(model, TEXT_TO_VIDEO)) {
    if (hasVideo) return null;
    return tx("chat:requiredInput.video", "This Video-to-Video model requires a video. Please upload a video to continue.");
  }

  /**
   * `requiresImage` is resolved by lib/ai/image-models.js and
   * lib/ai/video-models.js — an image EDITOR, or an animator that
   * cannot go text-only. Both need a picture; only the name differs.
   */
  if (model.requiresImage && !hasImage) {
    /**
     * ⚠️ THE DIRECTION NO LONGER APPEARS IN THE SENTENCE, BUT IT STILL
     * DECIDES IT. The wording used to be one template with the
     * direction in its head ("This Image-to-Video model requires…");
     * reworded 2026-11-21, the two now differ only in their TAIL —
     * the video one says what the image is for.
     *
     * So this lookup stays, and so does the null below: a model with
     * `requiresImage` but neither capability published is a catalogue
     * we cannot describe, and inventing a sentence for it would demand
     * an upload the model may not even take.
     */
    if (hasCapability(model, IMAGE_TO_VIDEO)) {
      return tx(
        "chat:requiredInput.imageForVideo",
        "This model requires an input image. Please upload an image to get started with video generation.",
      );
    }
    if (hasCapability(model, IMAGE_TO_IMAGE)) {
      return tx("chat:requiredInput.image", "This model requires an input image. Please upload an image to get started.");
    }
    return null;
  }

  return null;
}
