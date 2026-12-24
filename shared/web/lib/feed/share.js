/**
 * Share a generated image or video to the community feed.
 * ------------------------------------------------------------------
 * POST /feeds/feeds-storages (multipart):
 *   file            required — the media bytes
 *   media           required — "image" | "video", must match the file
 *   conversation_id optional UUID
 *   request_id      optional caller-side tracking id
 *
 * Auth rides on nodeServerAxios, which attaches `Bearer <token>` from the
 * session cookie — nothing is passed in or hardcoded.
 *
 * ⚠️ The API accepts NO prompt or title. Shared items therefore carry
 * media + timestamp + user only; the prompt cannot be sent even though we
 * have it locally. Adding a `prompt` field here is a backend change.
 */

import nodeServerAxios from "@/lib/auth/node-server-axios";
import { tx } from "@/lib/i18n/translate";

/** What the API will accept, mapped to the extension we send. */
const IMAGE_TYPES = {
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
};
const VIDEO_TYPES = {
  "video/mp4": "mp4",
  "video/webm": "webm",
  "video/quicktime": "mov",
};

/** Server-backed conversations are UUIDs; device-local ids (t_ab12cd34) are not. */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isShareableType(mimeType) {
  const type = String(mimeType || "").split(";")[0].trim().toLowerCase();
  return Boolean(IMAGE_TYPES[type] || VIDEO_TYPES[type]);
}

/**
 * Fetch the media as a blob.
 *
 * Covers all three forms the chat produces: a `data:` URL (freshly
 * generated or restored image), our cookie-authed video proxy
 * (/api/video?id=…), and /api/media/<id>. The proxy is same-origin, so
 * credentials travel with the request.
 */
async function fetchMedia(src) {
  const res = await fetch(src, { credentials: "same-origin" });
  if (!res.ok) throw new Error(tx("explore:share.errors.readFailed", "We couldn’t read this file ({{status}}).", { status: res.status }));
  return res.blob();
}

/**
 * @param {object} opts
 * @param {string} opts.src            data: URL or same-origin media URL
 * @param {string} [opts.conversationId] included only when it is a UUID
 * @param {string} [opts.requestId]    caller-side id, for de-duplication
 * @returns {Promise<object>} the created feed item
 */
export async function shareToCommunity({ src, conversationId, requestId }) {
  const blob = await fetchMedia(src);

  // Derive `media` from the ACTUAL bytes rather than trusting the caller:
  // the API rejects a mismatch between the file and this field.
  const type = String(blob.type || "").split(";")[0].trim().toLowerCase();
  const imageExt = IMAGE_TYPES[type];
  const videoExt = VIDEO_TYPES[type];
  if (!imageExt && !videoExt) {
    throw new Error(
      type
        ? tx("explore:share.errors.unsupportedType", "{{type}} can't be shared to the Community Feed.", { type })
        : tx("explore:share.errors.unsupportedUnknown", "This file type can't be shared to the Community Feed."),
    );
  }

  const form = new FormData();
  const kind = imageExt ? "image" : "video";
  form.append("file", blob, `generation.${imageExt || videoExt}`);
  form.append("media", kind);
  // Omitted rather than sent empty when the thread is device-local: the
  // field is typed as a UUID and a local id would be rejected.
  if (conversationId && UUID.test(conversationId)) {
    form.append("conversation_id", conversationId);
  }
  if (requestId) form.append("request_id", requestId);

  const res = await nodeServerAxios.post("/feeds/feeds-storages", form);
  return res.data?.data ?? res.data;
}

/** Human-readable reason for a failed share. */
export function shareErrorMessage(err) {
  const status = err?.response?.status;
  if (status === 401) return tx("explore:share.errors.signIn", "Sign in to share to the community.");
  if (status === 413) return tx("explore:share.errors.tooLarge", "That file is too large to share.");
  const apiMessage = err?.response?.data?.message;
  if (typeof apiMessage === "string" && apiMessage) return apiMessage;
  return err?.message || tx("explore:share.errors.generic", "Couldn’t share this to the community.");
}
