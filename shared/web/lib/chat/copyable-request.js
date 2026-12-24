/**
 * What "copy this request" actually puts on the clipboard.
 * ------------------------------------------------------------------
 * Five surfaces render a user's request — Classic Chat, the media job
 * card, Compare, and Agentic Chat twice — and each holds the same
 * request in a different shape. The DECISION of what to copy is one
 * rule, so it lives here once rather than five times, and can be tested
 * without a DOM, a canvas or a clipboard.
 *
 * ⚠️ A REQUEST MAY HAVE NO TEXT AT ALL, and that is not an edge case
 * invented for completeness. Measured: with an image-to-image model
 * selected, Send is disabled on an empty composer and becomes ENABLED
 * the moment a picture is attached — so an attachment-only request is
 * an ordinary thing to send, and it renders as the picture with no text
 * bubble at all. A copy button gated on text would be missing from
 * exactly the Image and Video requests this feature is for.
 */

/** Attachment shapes, because three of them reach this file. */
const IMAGE_PREFIX = "image/";

/**
 * The text of a request, from whichever part shape carries it.
 *
 * ⚠️ `parts` AND `content` ARE BOTH LIVE. assistant-ui exposes the
 * array under both names depending on the surface — thread.jsx reads
 * `s.message.parts` in one place and `s.message.content` in another —
 * and a reader that knows only one of them returns empty for half the
 * app.
 *
 * Several text parts are joined with a blank line, the way
 * markdownOfParts does in chat-runtime-provider: a paragraph break is
 * what separated them on screen.
 */
export function requestText(message) {
  if (typeof message === "string") return message.trim();
  const parts = message?.parts || message?.content;
  if (!Array.isArray(parts)) return "";
  const blocks = parts
    .filter((p) => p?.type === "text")
    .map((p) => (typeof p.text === "string" ? p.text : ""))
    .filter((t) => t.trim().length > 0);
  return blocks.join("\n\n").trim();
}

/**
 * The first image in a request, normalised, or null.
 *
 * Handles every shape that reaches this file:
 *   assistant-ui attachment  { content: [{ type: "image", image }] }
 *   media job part           { type: "file", url, mediaType, filename }
 *   already normalised       { url, mediaType }
 */
export function requestImage(attachments) {
  if (!Array.isArray(attachments)) return null;

  for (const attachment of attachments) {
    if (!attachment) continue;

    /* assistant-ui keeps a sent attachment's data under content[]. */
    const inner = Array.isArray(attachment.content) ? attachment.content : null;
    if (inner) {
      const image = inner.find((p) => p?.type === "image" && typeof p.image === "string");
      if (image) {
        return {
          url: image.image,
          mediaType: mediaTypeOf(image.image, attachment.contentType),
          filename: attachment.name || "image.png",
        };
      }
    }

    const url = typeof attachment.url === "string" ? attachment.url : null;
    if (!url) continue;
    const mediaType = mediaTypeOf(url, attachment.mediaType || attachment.contentType);
    if (!mediaType.startsWith(IMAGE_PREFIX)) continue;
    return { url, mediaType, filename: attachment.filename || attachment.name || "image.png" };
  }
  return null;
}

/** The type a data URL declares, falling back to what the caller says. */
function mediaTypeOf(url, declared) {
  const match = /^data:([^;,]+)[;,]/.exec(String(url || ""));
  if (match) return match[1];
  return String(declared || "");
}

/**
 * What a copy of this request should place on the clipboard.
 *
 * ⚠️ TEXT WINS WHENEVER THERE IS ANY. A request with both a picture and
 * a prompt is, to the person copying it, the prompt — that is the part
 * they can paste somewhere useful, and the picture is already theirs.
 * Only a request with NO words at all copies as an image.
 *
 * @returns {{kind:"text", text:string}
 *          |{kind:"image", url:string, mediaType:string, filename:string}
 *          |null} null when there is nothing worth copying
 */
export function copyableRequest({ text, attachments } = {}) {
  const words = typeof text === "string" ? text.trim() : "";
  if (words) return { kind: "text", text: words };

  const image = requestImage(attachments);
  if (image) return { kind: "image", ...image };

  return null;
}
