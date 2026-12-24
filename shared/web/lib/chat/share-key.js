/**
 * Stable identity for a piece of generated media.
 * ------------------------------------------------------------------
 * Needed so "already shared" survives a reload. The obvious candidates
 * do NOT survive:
 *
 *   message id   regenerated on every load ("restored-3")
 *   src          a data: URL is huge, and identical bytes must match
 *   array index  changes when a conversation is re-read
 *
 * So:
 *   video  the provider's own id, carried in our proxy URL
 *   image  a hash of the bytes — the picture IS its identity, and the
 *          same generation hashes the same on any device
 *
 * The key doubles as the API's `request_id`, which is what makes the
 * upload idempotent once the backend enforces uniqueness on it.
 */

import { sha256Hex } from "./sha";

/** Video proxy URLs look like /api/video?id=video_xxx. */
function videoIdFrom(src) {
  try {
    const url = new URL(src, window.location.origin);
    return url.searchParams.get("id");
  } catch {
    return null;
  }
}

/**
 * @param {string} src   data: URL or same-origin media URL
 * @param {"image"|"video"} kind
 * @returns {Promise<string|null>} null when it cannot be derived
 */
export async function mediaShareKey(src, kind) {
  if (!src) return null;

  if (kind === "video") {
    const id = videoIdFrom(src);
    // Fall back to hashing only if there is no provider id: downloading a
    // whole video just to fingerprint it is not worth it otherwise.
    if (id) return `video:${id}`;
  }

  try {
    const res = await fetch(src, { credentials: "same-origin" });
    if (!res.ok) return null;
    return `${kind === "video" ? "video" : "img"}:${await sha256Hex(await res.blob())}`;
  } catch {
    return null;
  }
}
