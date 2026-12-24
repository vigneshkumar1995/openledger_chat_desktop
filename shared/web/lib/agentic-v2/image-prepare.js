/**
 * Pictures are shrunk in the browser, never refused just for size.
 * ------------------------------------------------------------------
 * A picture over the message limit (6 MB) or longer than 4096 px on its
 * long side is decoded (createImageBitmap with the EXIF orientation, else
 * an <img>), drawn to a canvas with its long side ≤ 4096 px, and exported
 * as JPEG at 0.9 — or kept as PNG / WebP when it has transparency — then
 * stepped down in quality and size until it fits. HEIC/HEIF (iPhone) is
 * converted to JPEG when the browser can decode it (Safari can); when it
 * can't, the plain HEIC message is shown. Originals up to 50 MB are taken.
 *
 * Encoding uses an OffscreenCanvas when the browser has one (its
 * convertToBlob encodes off the main thread), else a <canvas>; the
 * composer shows the chip as "Preparing…" meanwhile. Browser-only APIs are
 * injectable (`env`) so the rules are unit-tested with fakes.
 */

import { MAX_IMAGE_BYTES, detectContainer, heicProblem, imageType, readHead, shortName } from "./files";
import { tx } from "@/lib/i18n/translate";

const MB = 1024 * 1024;
export const MAX_SOURCE_IMAGE_BYTES = 50 * MB;
export const MAX_IMAGE_SIDE = 4096;
/**
 * A picture sent inline (temporary / on-device chats): 6 000 000 bytes is
 * 8 000 000 base64 characters, under the run route's 8 MiB data-URL cap.
 */
export const INLINE_IMAGE_BYTES = 6_000_000;

export const TOO_LARGE_SOURCE = "This picture is too large (over 50 MB).";

/** What the browser can send as is. */
const SENDABLE = new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]);
const SYNCED_SENDABLE = new Set(["image/avif", "image/bmp"]);
const HEIC_TYPES = new Set(["image/heic", "image/heif", "image/heic-sequence", "image/heif-sequence"]);
/** Types worth trying to decode and convert (the rest are refused up front). */
const DECODABLE = new Set([...SENDABLE, ...SYNCED_SENDABLE, ...HEIC_TYPES]);
const ALPHA_TYPES = new Set(["image/png", "image/webp", "image/gif", "image/avif"]);
const IMAGE_CONTAINERS = new Set(["png", "jpeg", "gif", "webp", "heic", "avif", "bmp"]);
const CONTAINER_TYPE = { png: "image/png", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", heic: "image/heic", avif: "image/avif", bmp: "image/bmp" };

const JPEG_QUALITIES = [0.9, 0.82, 0.74, 0.66, 0.58];
const SIDE_STEPS = [1, 0.75, 0.56, 0.42, 0.32];

export class ImagePrepareError extends Error {
  constructor(message) {
    super(message);
    this.name = "ImagePrepareError";
    this.userMessage = message;
  }
}

const EXT = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

/** The original name with the new extension ("IMG_0001.HEIC" → "IMG_0001.jpg"). */
export function renamed(name, type) {
  const base = String(name || "picture").replace(/\.[A-Za-z0-9]{1,10}$/, "") || "picture";
  return `${base}.${EXT[type] || "jpg"}`;
}

function defaultEnv() {
  const g = globalThis;
  return {
    createImageBitmap: typeof g.createImageBitmap === "function" ? (src, opts) => g.createImageBitmap(src, opts) : null,
    createCanvas: (w, h) => {
      if (typeof g.OffscreenCanvas === "function") return new g.OffscreenCanvas(w, h);
      if (typeof document !== "undefined") {
        const c = document.createElement("canvas");
        c.width = w;
        c.height = h;
        return c;
      }
      return null;
    },
    loadImage: typeof Image === "function" && typeof URL?.createObjectURL === "function" ? loadWithImg : null,
  };
}

const IMG_DECODE_TIMEOUT_MS = 20_000;

/** <img> fallback decode (EXIF orientation is applied by modern browsers by default); gives up after 20 s. */
async function loadWithImg(file) {
  const url = URL.createObjectURL(file);
  let timer;
  try {
    const img = new Image();
    img.decoding = "async";
    const loaded = typeof img.decode === "function" ? null : new Promise((resolve, reject) => ((img.onload = resolve), (img.onerror = reject)));
    img.src = url;
    const timeout = new Promise((_, reject) => (timer = setTimeout(() => reject(new Error("decode timeout")), IMG_DECODE_TIMEOUT_MS)));
    await Promise.race([loaded || img.decode(), timeout]);
    return { source: img, width: img.naturalWidth, height: img.naturalHeight, close: () => {} };
  } finally {
    clearTimeout(timer);
    URL.revokeObjectURL(url);
  }
}

/**
 * {source, width, height, close} or null when the browser can't decode it.
 * `fallback`: also try an <img> (only when the picture must be re-encoded;
 * a mere size check isn't worth a slow decode).
 */
async function decode(file, env, { fallback = true } = {}) {
  if (env.createImageBitmap) {
    try {
      const bmp = await env.createImageBitmap(file, { imageOrientation: "from-image" });
      if (bmp && Number.isFinite(bmp.width) && Number.isFinite(bmp.height) && bmp.width > 0 && bmp.height > 0) return { source: bmp, width: bmp.width, height: bmp.height, close: () => bmp.close?.() };
    } catch {
      /* try the <img> path */
    }
  }
  if (fallback && env.loadImage) {
    try {
      const img = await env.loadImage(file);
      if (img && Number.isFinite(img.width) && Number.isFinite(img.height) && img.width > 0 && img.height > 0) return img;
    } catch {
      /* undecodable */
    }
  }
  return null;
}

async function toBlob(canvas, type, quality) {
  if (typeof canvas.convertToBlob === "function") return canvas.convertToBlob({ type, quality });
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

/** Does the picture have any transparent pixel? Checked on a small copy. */
function hasAlpha(decoded, env) {
  try {
    const c = env.createCanvas(32, 32);
    const ctx = c?.getContext("2d");
    if (!ctx) return false;
    ctx.clearRect(0, 0, 32, 32);
    ctx.drawImage(decoded.source, 0, 0, 32, 32);
    const { data } = ctx.getImageData(0, 0, 32, 32);
    for (let i = 3; i < data.length; i += 4) if (data[i] < 255) return true;
    return false;
  } catch {
    return false;
  }
}

function draw(decoded, scale, env, { opaque }) {
  const w = Math.max(1, Math.round(decoded.width * scale));
  const h = Math.max(1, Math.round(decoded.height * scale));
  const canvas = env.createCanvas(w, h);
  const ctx = canvas?.getContext("2d");
  if (!ctx) return null;
  if (opaque) {
    // JPEG has no transparency: a white background, not black.
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, w, h);
  }
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(decoded.source, 0, 0, w, h);
  return canvas;
}

/**
 * The picture to send: the original when it already fits, else a shrunk
 * (or converted) copy. Throws ImagePrepareError with a plain sentence when
 * it can't be used. `onPreparing()` is called once before any re-encoding.
 *
 * @param {File} file
 * @param {{maxBytes?:number, maxSide?:number, synced?:boolean, env?:object, onPreparing?:() => void}} [opts]
 * @returns {Promise<{file: File, changed: boolean}>}
 */
export async function prepareImage(file, { maxBytes = MAX_IMAGE_BYTES, maxSide = MAX_IMAGE_SIDE, synced = false, env: envIn, onPreparing } = {}) {
  const env = { ...defaultEnv(), ...(envIn || {}) };
  const name = shortName(file?.name);
  const size = Number(file?.size);
  if (!Number.isFinite(size) || size <= 0) throw new ImagePrepareError(tx("agents:lib.files.empty", "{{name}} is empty.", { name }));
  if (size > MAX_SOURCE_IMAGE_BYTES) throw new ImagePrepareError(tx("agents:lib.imagePrepare.tooLargeSource", "{{name}}: This picture is too large (over 50 MB).", { name }));

  let type = imageType(file);
  if (type === "image/svg+xml") throw new ImagePrepareError(tx("agents:lib.imagePrepare.svg", "{{name}}: SVG pictures can't be attached. Use a PNG or JPEG.", { name }));
  // The bytes decide what it really is (an iPhone ".jpg" may be HEIC).
  const head = await readHead(file);
  const found = head?.length ? detectContainer(head) : null;
  if (head?.length && !IMAGE_CONTAINERS.has(found)) {
    throw new ImagePrepareError(tx("agents:lib.files.notPictureDamaged", "{{name}} doesn't look like a picture. It may be damaged. Attach a JPEG, PNG, WebP or GIF.", { name }));
  }
  if (found) type = CONTAINER_TYPE[found];
  if (!DECODABLE.has(type)) throw new ImagePrepareError(tx("agents:lib.files.notPicture", "{{name}} isn't a picture we can use. Attach a JPEG, PNG, WebP or GIF.", { name }));

  const sendable = SENDABLE.has(type) || (synced && SYNCED_SENDABLE.has(type));
  const mustConvert = !sendable;
  const tooBig = size > maxBytes;

  const decoded = await decode(file, env, { fallback: mustConvert || tooBig });
  if (!decoded) {
    if (HEIC_TYPES.has(type)) throw new ImagePrepareError(heicProblem(name));
    if (mustConvert || tooBig) throw new ImagePrepareError(tx("agents:lib.imagePrepare.cantOpen", "{{name}} couldn't be opened. Save it as JPEG or PNG and try again.", { name }));
    // Fits as it is, and this browser just can't decode it here: let the server check it.
    return { file, changed: false };
  }
  try {
    const long = Math.max(decoded.width, decoded.height);
    if (!mustConvert && !tooBig && long <= maxSide) return { file, changed: false };

    onPreparing?.();
    const keepAlpha = ALPHA_TYPES.has(type) && hasAlpha(decoded, env);
    const fit = Math.min(1, maxSide / long);
    const plan = [];
    for (const step of SIDE_STEPS) {
      const scale = fit * step;
      if (keepAlpha) {
        plan.push({ scale, type: "image/png" });
        for (const q of JPEG_QUALITIES) plan.push({ scale, type: "image/webp", quality: q });
      } else {
        for (const q of JPEG_QUALITIES) plan.push({ scale, type: "image/jpeg", quality: q });
      }
    }
    let lastScale = null;
    let canvas = null;
    for (const p of plan) {
      if (p.scale !== lastScale) {
        canvas = draw(decoded, p.scale, env, { opaque: !keepAlpha });
        lastScale = p.scale;
      }
      if (!canvas) break;
      const blob = await toBlob(canvas, p.type, p.quality);
      // A browser that can't write WebP hands back PNG: only a blob of the asked type counts.
      if (blob && blob.size > 0 && blob.size <= maxBytes && (!blob.type || blob.type === p.type)) {
        const out = new File([blob], renamed(file.name, p.type), { type: p.type, lastModified: file.lastModified || Date.now() });
        return { file: out, changed: true };
      }
    }
    throw new ImagePrepareError(tx("agents:lib.imagePrepare.cantShrink", "{{name}} couldn't be made small enough to send. Try a smaller picture.", { name }));
  } catch (err) {
    if (err instanceof ImagePrepareError) throw err;
    // A canvas or encoder that throws (a damaged picture, out of memory) is a plain sentence, never a browser error.
    throw new ImagePrepareError(tx("agents:lib.imagePrepare.cantOpen", "{{name}} couldn't be opened. Save it as JPEG or PNG and try again.", { name }));
  } finally {
    decoded.close?.();
  }
}
