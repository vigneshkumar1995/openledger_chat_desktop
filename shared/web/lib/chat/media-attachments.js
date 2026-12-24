/**
 * Composer image attachments -> message parts for a media job.
 * ------------------------------------------------------------------
 * Image and video generations skip the chat runtime (see startMediaJob),
 * so the runtime never turns the composer's attachments into message
 * parts for them. Without this, an image attached for image-to-video was
 * silently dropped: the job went out as text only, the model generated
 * from the prompt alone, and the picture stayed behind in the composer.
 *
 * The same resize the chat path applies is reused, and the result is a
 * `data:` URL part — the shape app/api/chat/route.js (lastUserImage)
 * reads the reference frame from.
 */
import { ResizedImageAttachmentAdapter } from "@/lib/chat/image-attachment-adapter";
import { tx } from "@/lib/i18n/translate";

const imageAdapter = new ResizedImageAttachmentAdapter();

const typeOf = (attachment) =>
  String(attachment?.contentType || attachment?.file?.type || "");

function isImageAttachment(attachment) {
  return attachment?.type === "image" || typeOf(attachment).startsWith("image/");
}

/**
 * ⚠️ VIDEO HAD NO BRANCH HERE AT ALL, AND THAT SILENTLY BROKE
 * VIDEO-TO-VIDEO UPLOADS. This function fed every media job's
 * attachments and kept only images, so a clip attached for a
 * video-to-video model was dropped on the way out: the job went as text
 * only and the model generated from the prompt, which is the exact
 * failure its own doc comment describes for images.
 *
 * A video is NOT resized — nothing in the browser can re-encode one —
 * so it is read straight to a data: URL, which is the shape
 * lastUserVideo() in app/api/chat/route.js reads.
 */
function isVideoAttachment(attachment) {
  return typeOf(attachment).startsWith("video/");
}

function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error || new Error(tx("chat:attachments.readFailed", "Could not read the file.")));
    reader.onload = () => resolve(String(reader.result || ""));
    reader.readAsDataURL(file);
  });
}

async function imageDataUrl(attachment) {
  const done = attachment.content?.length
    ? attachment
    : await imageAdapter.send(attachment);
  const part = (done.content || []).find((p) => p?.type === "image" && p.image);
  return part?.image || null;
}

/**
 * @param {ReadonlyArray<object>} attachments  composer state `attachments`
 * @returns {Promise<Array<{type: "file", mediaType: string, url: string, filename: string}>>}
 */
export async function attachmentsToImageParts(attachments) {
  const parts = [];
  for (const attachment of attachments || []) {
    let url = null;
    let fallbackName = "reference.png";

    if (isImageAttachment(attachment)) {
      url = await imageDataUrl(attachment);
    } else if (isVideoAttachment(attachment)) {
      fallbackName = "source.mp4";
      const existing = (attachment.content || []).find(
        (p) => p?.type === "file" && typeof p.data === "string",
      );
      url = existing?.data || (attachment.file ? await fileToDataUrl(attachment.file) : null);
    } else {
      continue;
    }

    const match = /^data:([^;,]+);base64,/.exec(url || "");
    if (!match) continue;
    parts.push({
      type: "file",
      mediaType: match[1],
      url,
      filename: attachment.name || fallbackName,
    });
  }
  return parts;
}
