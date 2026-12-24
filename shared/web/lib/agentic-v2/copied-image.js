/**
 * The picture last copied from an Agentic image card, so pasting it back
 * into the chat box tags the original (`@img2`) instead of uploading it again.
 * ------------------------------------------------------------------
 * The clipboard only carries the picture's pixels (image/png): no asset id,
 * no label. Pasted, it used to arrive as an anonymous `image.png`, was
 * uploaded again as a new asset and took the next label (`@img4`).
 *
 * So the card remembers what it copied (asset id + label) with a small
 * fingerprint of the PNG it put on the clipboard, and the composer compares a
 * pasted picture against it. Not a hidden clipboard marker: Safari and
 * Firefox refuse custom clipboard types, and an HTML version would make
 * other apps paste a link that needs our sign-in.
 *
 * The fingerprint is the picture's size plus a 16×16 thumbnail. The browser
 * may re-encode a clipboard PNG (colour profile dropped), so the thumbnails
 * are compared with a small tolerance; a different picture of the same size
 * is far outside it.
 *
 * One record per tab (module state): copying in one tab and pasting in
 * another still uploads, as before.
 */

/** A copy older than this is not matched. */
export const COPIED_IMAGE_TTL_MS = 30 * 60_000;
const SIDE = 16;
/** Mean per-channel difference (0–255) still counted as the same picture. */
const TOLERANCE = 4;

let last = null; // { asset_id, label, src, at, print: Promise<print|null> }

/** Size + 16×16 RGBA thumbnail of an image blob. */
export async function imagePrint(blob) {
  const bitmap = await createImageBitmap(blob);
  try {
    const canvas = document.createElement("canvas");
    canvas.width = SIDE;
    canvas.height = SIDE;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(bitmap, 0, 0, SIDE, SIDE);
    return { w: bitmap.width, h: bitmap.height, cells: ctx.getImageData(0, 0, SIDE, SIDE).data };
  } finally {
    bitmap.close?.();
  }
}

export function samePrint(a, b) {
  if (!a || !b || a.w !== b.w || a.h !== b.h || a.cells?.length !== b.cells?.length || !a.cells.length) return false;
  let sum = 0;
  for (let i = 0; i < a.cells.length; i += 1) sum += Math.abs(a.cells[i] - b.cells[i]);
  return sum / a.cells.length <= TOLERANCE;
}

/**
 * Called by the card's Copy, synchronously from the click, with the PNG
 * promise it hands to the clipboard (no await before the clipboard call).
 */
export function rememberCopiedImage({ asset_id, label, src }, png, { print = imagePrint } = {}) {
  if (!asset_id || !png || typeof png.then !== "function") return;
  const record = { asset_id, label: label || null, src: src || null, at: Date.now(), print: null };
  record.print = Promise.resolve(png)
    .then((blob) => print(blob))
    .catch(() => {
      if (last === record) last = null;
      return null;
    });
  last = record;
}

/** Is there a recent copy worth comparing a paste against? (Sync: normal pastes are not delayed.) */
export function hasCopiedImage(now = Date.now()) {
  return Boolean(last) && now - last.at <= COPIED_IMAGE_TTL_MS;
}

/** The copied picture this pasted file is, or null. */
export async function matchCopiedImage(file, { print = imagePrint, now = Date.now() } = {}) {
  const record = last;
  if (!record || now - record.at > COPIED_IMAGE_TTL_MS || !file) return null;
  const [copied, pasted] = await Promise.all([record.print, Promise.resolve(file).then(print).catch(() => null)]);
  if (!samePrint(copied, pasted)) return null;
  return { asset_id: record.asset_id, label: record.label, src: record.src };
}

/** Tests only. */
export function __resetCopiedImageForTests() {
  last = null;
}
