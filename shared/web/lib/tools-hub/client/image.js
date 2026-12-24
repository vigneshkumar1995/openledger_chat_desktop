/**
 * Shrinks a picked photo to a field's max_mb before upload.
 * lib/image-resize.js fits the app-wide request budget and takes no target,
 * so this follows its approach (measure every pass, never below MIN_DIM)
 * against the field's own limit.
 */

import { MB } from "./fields";

const MIN_DIM = 512;
const MAX_PASSES = 6;
const QUALITY = 0.85;

export const needsFit = (file, maxMb) => (file?.size ?? 0) > maxMb * MB;

function loadImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = (err) => {
      URL.revokeObjectURL(url);
      reject(err);
    };
    img.src = url;
  });
}

function encode(img, longest) {
  const scale = Math.min(1, longest / Math.max(img.naturalWidth, img.naturalHeight));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) return Promise.resolve(null);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", QUALITY));
}

/** The original when it already fits, else a smaller JPEG copy (or the original if shrinking fails). */
export async function fitImage(file, maxMb) {
  if (!needsFit(file, maxMb)) return file;
  try {
    const img = await loadImage(file);
    const target = maxMb * MB;
    let longest = Math.max(img.naturalWidth, img.naturalHeight);
    let best = null;
    for (let pass = 0; pass < MAX_PASSES; pass += 1) {
      best = (await encode(img, longest)) ?? best;
      if (!best || best.size <= target || longest <= MIN_DIM) break;
      longest = Math.max(MIN_DIM, Math.round(longest * 0.7));
    }
    if (!best || best.size >= file.size) return file;
    const base = String(file.name || "image").replace(/\.[^.]+$/, "") || "image";
    return new File([best], `${base}.jpg`, { type: "image/jpeg" });
  } catch {
    return file;
  }
}

const EXIF_HEAD_BYTES = 128 * 1024;
const ORIENTATION_TAG = 0x0112;

function exifOrientation(view, app1) {
  if (view.getUint32(app1) !== 0x45786966 || view.getUint16(app1 + 4) !== 0) return 1;
  const tiff = app1 + 6;
  const little = view.getUint16(tiff) === 0x4949;
  const ifd = tiff + view.getUint32(tiff + 4, little);
  const count = view.getUint16(ifd, little);
  const entry = Array.from({ length: count }, (_, i) => ifd + 2 + i * 12).find((at) => view.getUint16(at, little) === ORIENTATION_TAG);
  return entry === undefined ? 1 : view.getUint16(entry + 8, little);
}

/** The EXIF orientation (1-8) of JPEG bytes; 1 when there is none or the bytes aren't a JPEG. */
export function jpegOrientation(buffer) {
  try {
    const view = new DataView(buffer);
    if (view.getUint16(0) !== 0xffd8) return 1;
    for (let at = 2; at + 4 <= view.byteLength; at += 2 + view.getUint16(at + 2)) {
      const marker = view.getUint16(at);
      if (marker === 0xffe1) return exifOrientation(view, at + 4);
      if ((marker & 0xff00) !== 0xff00 || marker === 0xffda) return 1;
    }
    return 1;
  } catch {
    return 1;
  }
}

/** Redraws the photo the way browsers show it (EXIF rotation applied, tag dropped). */
async function reencodeUpright(file) {
  const img = await loadImage(file);
  const canvas = document.createElement("canvas");
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  const ctx = canvas.getContext("2d");
  if (!ctx) return file;
  ctx.drawImage(img, 0, 0);
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.92));
  if (!blob) return file;
  const base = String(file.name || "photo").replace(/\.[^.]+$/, "") || "photo";
  return new File([blob], `${base}.jpg`, { type: "image/jpeg" });
}

/**
 * A photo ready to upload. `field.upright` (set for photos a mask is painted
 * over) re-encodes a rotated JPEG so the uploaded pixels have the same
 * orientation and size as the picture the mask was painted on.
 */
export async function prepareImage(file, field, { reencode = reencodeUpright, fit = fitImage } = {}) {
  const rotated = field.upright && file.type === "image/jpeg" && jpegOrientation(await file.slice(0, EXIF_HEAD_BYTES).arrayBuffer()) !== 1;
  const upright = rotated ? await reencode(file).catch(() => file) : file;
  return fit(upright, field.max_mb);
}
