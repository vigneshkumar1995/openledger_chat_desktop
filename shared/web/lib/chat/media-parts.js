/**
 * The generated media on a message, normalised.
 * ------------------------------------------------------------------
 * A file part's `data` is either already a URL (a data: URL, an
 * /api/media path, or an absolute one) or raw base64 that has to be
 * wrapped in one. Lifted out of thread.jsx so the rule lives somewhere
 * nameable rather than inline in a hook.
 *
 * ⚠️ NOT what the full-size viewer pages through. That reads the
 * RENDERED images instead, because two generations can be byte-identical
 * and a list keyed on the source URL cannot tell them apart — see
 * lib/chat/image-viewer-store.js.
 */

import { isShareableType } from "@/lib/feed/share";

/**
 * @param {{id?: string, content?: Array}} message
 * @returns {Array<{src: string, kind: "image"|"video", requestId: string}>}
 *   in the order they appear on the message
 */
export function mediaPartsOfMessage(message) {
  const out = [];
  const parts = message?.content || [];
  for (let i = 0; i < parts.length; i += 1) {
    const part = parts[i];
    if (part?.type !== "file" || !isShareableType(part.mimeType)) continue;

    const data = part.data;
    if (!data) continue;
    const src =
      data.startsWith("data:") || data.startsWith("/") || data.startsWith("http")
        ? data
        : `data:${part.mimeType};base64,${data}`;

    out.push({
      // Which medium, for callers that offer different actions: there is
      // no clipboard equivalent for a video, so Copy is image-only.
      src,
      kind: String(part.mimeType || "").startsWith("video/") ? "video" : "image",
      // Stable per message+part so a double-click cannot publish twice.
      requestId: `${message?.id}-${i}`,
    });
  }
  return out;
}
