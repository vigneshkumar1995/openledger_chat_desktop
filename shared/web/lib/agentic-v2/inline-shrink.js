/**
 * Earlier pictures sent back inline, made smaller first — CLIENT.
 * ------------------------------------------------------------------
 * A picture that was never stored (temporary and on-device chats, private
 * models) lives only in this tab, so every later message carries it again
 * as a data URL (labels.js inlineThreadImages → `thread_images`). A private
 * model's PNG is often 4–8 MB of base64; sending that on every turn is slow
 * on a phone and runs into the body caps. Pictures over SHRINK_OVER_CHARS
 * are re-encoded once (WebP, else JPEG, longest edge ≤ MAX_EDGE) and the
 * result is reused for the rest of the chat.
 *
 * Anything that can't be re-encoded (no canvas: the server, a test DOM; a
 * GIF, which would lose its animation; a re-encode that isn't smaller) is
 * sent as it was.
 */

export const SHRINK_OVER_CHARS = 1.5 * 1024 * 1024;
const MAX_EDGE = 2048;
const QUALITY = 0.85;
const CACHE_MAX = 6;
const SHRUNK_PREFIXES = ["data:image/webp;base64,", "data:image/jpeg;base64,"];

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

/** The browser's re-encode, or null where there is no usable canvas. */
export async function canvasReencode(dataUrl) {
  if (typeof document === "undefined" || typeof Image === "undefined") return null;
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext?.("2d");
  if (!ctx) return null;
  const img = await loadImage(dataUrl);
  const scale = Math.min(1, MAX_EDGE / Math.max(img.naturalWidth, img.naturalHeight));
  canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  const webp = canvas.toDataURL("image/webp", QUALITY);
  if (webp.startsWith("data:image/webp")) return webp;
  // No WebP encoder: JPEG has no alpha, so put white behind the picture first.
  ctx.globalCompositeOperation = "destination-over";
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", QUALITY);
}

const isShrunk = (candidate, original) =>
  typeof candidate === "string" && candidate.length < original.length && SHRUNK_PREFIXES.some((p) => candidate.startsWith(p));

/**
 * @param {{encode?: (dataUrl: string) => Promise<string|null>, overChars?: number}} [deps]
 * @returns {(dataUrl: string) => Promise<string>} the smaller picture, or the same one
 */
export function createInlineShrinker({ encode = canvasReencode, overChars = SHRINK_OVER_CHARS } = {}) {
  const cache = new Map();
  return function shrink(dataUrl) {
    if (typeof dataUrl !== "string" || dataUrl.length <= overChars || dataUrl.startsWith("data:image/gif")) return Promise.resolve(dataUrl);
    if (!cache.has(dataUrl)) {
      const result = Promise.resolve()
        .then(() => encode(dataUrl))
        .then(
          (out) => (isShrunk(out, dataUrl) ? out : dataUrl),
          () => dataUrl,
        );
      cache.set(dataUrl, result);
      if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
    }
    return cache.get(dataUrl);
  };
}

export const shrinkInlineDataUrl = createInlineShrinker();
