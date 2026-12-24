/**
 * resizeImageFile
 * ------------------------------------------------------------------
 * Shrinks an image only as far as it must to fit the request budget
 * (lib/payload-budget.js), before it is sent anywhere. Small images and
 * non-rasterizable formats (gif, svg) pass through untouched.
 *
 * Shared by the chat image attachment adapter, the reuse of a generated
 * picture, and the Tools canvas upload path — see
 * lib/chat/image-attachment-adapter.js,
 * lib/chat/latest-response-media.js and lib/tools/generation-service.js.
 *
 * ⚠️ IT USED TO FORCE **EVERY** IMAGE OVER 600KB DOWN TO 1024px / JPEG
 * q0.8, AND THAT WAS A QUALITY CEILING MASQUERADING AS A SIZE GUARD.
 * The budget is 50MB; a 2MB photo was being reduced to a few hundred
 * KB for no reason anyone asked for, and the edit models received a
 * downscaled copy of a picture the reader had supplied at full
 * resolution. Fitting the budget is the job — not reaching some fixed
 * dimension.
 *
 * ⚠️ WHAT THIS CANNOT DO IS RAISE THE GATEWAY'S OWN CAP. The
 * "Payload Too Large" this area keeps meeting comes back from the
 * gateway on the hop our server makes outward, not from our own
 * layers (see lib/payload-budget.js). Sending larger images because we
 * are now allowed to may meet that cap more often, not less; the
 * budget env var is the knob, and the 413 branch in
 * lib/chat/provider-error.js is what makes the failure legible.
 */

"use client";

import { exceedsBudget, maxFileBytes } from "@/lib/payload-budget";

/** JPEG quality for a re-encode. Unchanged: it was never the problem. */
const QUALITY = 0.8;

/**
 * Never go below this on the longest edge, however tight the budget.
 *
 * ⚠️ A GUARD AGAINST A USELESS PICTURE, not a target. Shrinking to fit
 * is iterative, and an absurd budget (a misconfigured env var of, say,
 * 0.01) would otherwise converge on a few pixels and hand the model
 * something it cannot use. Better to send a too-large image and let the
 * explicit over-budget refusal say so.
 */
const MIN_DIM = 512;

/** How many halvings to try before giving up. */
const MAX_PASSES = 6;

function readAsDataURL(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function loadImage(dataUrl) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = dataUrl;
  });
}

function drawToBlob(img, w, h) {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  canvas.getContext("2d").drawImage(img, 0, 0, w, h);
  return new Promise((res) => canvas.toBlob(res, "image/jpeg", QUALITY));
}

/**
 * Should this file be touched at all?
 *
 * Pure and exported so the decision can be tested without a canvas,
 * a FileReader or a DOM — none of which exist on the server or in a
 * plain unit test.
 *
 * @param {{type?: string, size?: number}} file
 */
export function needsResize(file) {
  const type = String(file?.type || "");
  if (!type.startsWith("image/")) return false;
  /* Rasterizing these destroys them: an animation becomes one frame and
     a vector becomes a bitmap. Left alone whatever their size — if one
     is genuinely over budget, the explicit refusal is the honest
     answer, not a silent flattening. */
  if (type === "image/gif" || type === "image/svg+xml") return false;
  return exceedsBudget(file?.size);
}

/**
 * @param {File|Blob} file
 * @returns {Promise<File|Blob>} the original, or a smaller JPEG copy
 */
export async function resizeImageFile(file) {
  if (!needsResize(file)) return file;

  const target = maxFileBytes();

  try {
    const img = await loadImage(await readAsDataURL(file));
    let longest = Math.max(img.width, img.height);
    if (!Number.isFinite(longest) || longest <= 0) return file;

    /**
     * ⚠️ MEASURED EACH PASS, NOT CALCULATED ONCE. JPEG size does not
     * scale predictably with pixel count — it depends on the content —
     * so a single "scale by sqrt(target/size)" guess lands over budget
     * on a detailed photograph and needlessly far under it on a flat
     * one. Each pass encodes and checks the real byte count.
     */
    let best = null;
    for (let pass = 0; pass < MAX_PASSES; pass += 1) {
      const scale = Math.min(1, longest / Math.max(img.width, img.height));
      const w = Math.max(1, Math.round(img.width * scale));
      const h = Math.max(1, Math.round(img.height * scale));
      const blob = await drawToBlob(img, w, h);
      if (!blob) break;
      best = blob;
      if (blob.size <= target) break;
      if (longest <= MIN_DIM) break;
      longest = Math.max(MIN_DIM, Math.round(longest / 2));
    }

    /* No real gain — a re-encode that is no smaller is pure loss. */
    if (!best || best.size >= file.size) return file;

    const base = (file.name || "image").replace(/\.[^.]+$/, "") || "image";
    return new File([best], `${base}.jpg`, { type: "image/jpeg" });
  } catch {
    return file; // fall back to the original on any failure
  }
}
