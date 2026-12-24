/**
 * Moving generated media OUT of the chat — clipboard and OS share sheet.
 * ------------------------------------------------------------------
 * Both APIs are fussier than they look, and the awkward parts here are
 * deliberate:
 *
 *  - Clipboard images are only reliably accepted as image/png, so
 *    anything else is converted first.
 *  - Safari rejects a ClipboardItem built after an await, so the blob is
 *    handed over as a PROMISE and `write()` is called synchronously
 *    inside the click.
 *  - navigator.share() must run in the same user gesture; iOS throws
 *    NotAllowedError if you await a fetch first. Hence prepareShareFile(),
 *    which lets the UI fetch ahead of the click.
 */

import { tx } from "@/lib/i18n/translate";

/** Types the OS share sheet / clipboard can take from us. */
const EXT = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
  "video/mp4": "mp4",
  "video/webm": "webm",
  "video/quicktime": "mov",
};

async function fetchBlob(src) {
  const res = await fetch(agenticAssetBytesUrl(src) || src, { credentials: "same-origin" });
  if (!res.ok) throw new Error(`We couldn’t read this file (${res.status}).`);
  return res.blob();
}

/** Clipboard support for image/* is effectively PNG-only; convert. */
async function toPngBlob(blob) {
  if (blob.type === "image/png") return blob;

  const bitmap = await createImageBitmap(blob);
  const canvas = document.createElement("canvas");
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  canvas.getContext("2d").drawImage(bitmap, 0, 0);
  bitmap.close?.();

  const png = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!png) throw new Error("Could not convert the image.");
  return png;
}

export function clipboardImageSupported() {
  return (
    typeof window !== "undefined" &&
    typeof window.ClipboardItem !== "undefined" &&
    Boolean(navigator?.clipboard?.write)
  );
}

/**
 * Copy an image so it can be pasted into the composer, which turns a
 * pasted file into an attachment (ComposerPrimitive.Input handles that).
 *
 * MUST be called directly from a click: the ClipboardItem is constructed
 * with an unresolved promise precisely so no await happens first.
 */
export async function copyImageToClipboard(src, { onPng } = {}) {
  if (!clipboardImageSupported()) throw new Error("Clipboard images aren’t supported here.");
  const png = fetchBlob(src).then(toPngBlob);
  // The caller may keep the same PNG (Agentic remembers what was copied: lib/agentic-v2/copied-image.js).
  // Synchronous on purpose: nothing may be awaited before clipboard.write.
  try {
    onPng?.(png);
  } catch {
    /* the caller's bookkeeping must not stop the copy */
  }
  await navigator.clipboard.write([new ClipboardItem({ "image/png": png })]);
}

function parseUrl(src, base) {
  try {
    return new URL(src, base);
  } catch {
    return null;
  }
}

const AGENTIC_ASSET_PATH = /^\/api\/agentic\/v2\/assets\/[^/]+$/;

/**
 * `/api/agentic/v2/assets/<id>?download=1` for a same-origin agentic asset
 * URL, else null. That route redirects to R2, which sends no CORS headers,
 * so fetching it as a blob fails; with `download=1` the signed URL carries
 * an attachment disposition and a plain navigation saves the file.
 */
export function agenticAssetDownloadUrl(src) {
  if (typeof src !== "string" || typeof window === "undefined") return null;
  const url = parseUrl(src, window.location.href);
  if (!url || url.origin !== window.location.origin || !AGENTIC_ASSET_PATH.test(url.pathname)) return null;
  url.searchParams.set("download", "1");
  return `${url.pathname}${url.search}`;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * `/api/tools/assets/<id>` for a same-origin agentic asset URL, else null.
 *
 * ⚠️ WHY COPY AND SHARE FAILED ON AGENTIC IMAGES. Both need the bytes in
 * the page, and `/api/agentic/v2/assets/<id>` answers with a redirect to
 * R2, which sends no CORS headers — so fetch() rejected and Copy turned
 * red. The tools route reads the caller's own asset on the server and
 * streams it from this origin. Download does not need this: it navigates
 * with `?download=1` instead (agenticAssetDownloadUrl).
 */
export function agenticAssetBytesUrl(src) {
  if (typeof src !== "string" || typeof window === "undefined") return null;
  const url = parseUrl(src, window.location.href);
  if (!url || url.origin !== window.location.origin || !AGENTIC_ASSET_PATH.test(url.pathname)) return null;
  const id = decodeURIComponent(url.pathname.split("/").pop());
  return UUID.test(id) ? `/api/tools/assets/${encodeURIComponent(id)}` : null;
}

function clickHiddenLink(href, filename) {
  const link = document.createElement("a");
  link.href = href;
  link.download = filename;
  link.hidden = true;
  // Firefox only acts on an anchor that is in the document.
  document.body.appendChild(link);
  link.click();
  link.remove();
}

/**
 * Save media to the reader's device. An agentic asset is navigated to with
 * `?download=1` (no fetch). Anything else is fetched into a Blob first,
 * because the `download` attribute is ignored on a cross-origin URL and a
 * long `data:` URL can exceed an anchor's href limit.
 *
 * @returns {Promise<() => void>} releases the object URL, if one was made
 */
export async function downloadMedia(src, fallbackName = "download") {
  const direct = agenticAssetDownloadUrl(src);
  if (direct) {
    // No suggested name: the signed URL's Content-Disposition names the file, extension included.
    clickHiddenLink(direct, "");
    return () => {};
  }
  const file = await prepareShareFile(src, fallbackName);
  const url = URL.createObjectURL(file);
  clickHiddenLink(url, file.name);
  return () => URL.revokeObjectURL(url);
}

/** Build the File the share sheet will carry. Safe to call ahead of time. */
export async function prepareShareFile(src, fallbackName = "generation") {
  const blob = await fetchBlob(src);
  const ext = EXT[blob.type] || "bin";
  return new File([blob], `${fallbackName}.${ext}`, { type: blob.type });
}

/**
 * True when this browser can share FILES. Desktop browsers mostly cannot,
 * which is why the caller hides the control rather than offering a button
 * that does nothing.
 *
 * Passing a real File matters: Safari reports canShare({files: []}) very
 * differently from a populated list.
 */
export function canShareFile(file) {
  if (typeof navigator === "undefined" || !navigator.share || !navigator.canShare) {
    return false;
  }
  try {
    return navigator.canShare({ files: [file] });
  } catch {
    return false;
  }
}

/** Open the OS share sheet. Call from within the click that requested it. */
export async function shareFile(file, { title } = {}) {
  await navigator.share({ files: [file], title: title || tx("chat:media.shareTitle", "Generated with OpenLedger") });
}

/** A cancelled share sheet is a normal outcome, not an error to report. */
export function isShareAbort(err) {
  return err?.name === "AbortError";
}
