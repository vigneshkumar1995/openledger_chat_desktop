/**
 * Which generated image is open full-size, and what it can page through.
 * ------------------------------------------------------------------
 * The image that gets clicked is rendered deep inside a message; the
 * dialog that shows it has to be ONE instance at the thread level, or a
 * long conversation mounts a hidden dialog per picture. Nothing owns
 * both ends, so the open image is published here — the same
 * useSyncExternalStore pattern as composer-expand-store and
 * media-availability.
 *
 * ⚠️ IT SNAPSHOTS THE RENDERED GALLERY, AND NOT BY SOURCE URL. The
 * obvious design — remember the open image's src, and find it again in a
 * list rebuilt from the thread — breaks the moment two images are
 * IDENTICAL, which is not exotic: the same prompt, a regenerate, or any
 * repeat of a deterministic model produces byte-identical data: URLs.
 * `indexOf` then answers 0 for every one of them, so the arrows appear,
 * respond, and change nothing. Measured: three images in a thread, the
 * counter stuck on "1 / 3" through every click.
 *
 * Taking the position from the CLICKED ELEMENT among the rendered images
 * is what makes duplicates distinguishable — two identical pictures are
 * still two different nodes. The list is a snapshot, so a generation
 * that lands while the viewer is open does not renumber it underneath
 * the reader.
 */

"use client";

import { useSyncExternalStore } from "react";

/** Marks an image as part of the thread's gallery. */
export const CHAT_IMAGE_ATTR = "data-chat-image";

/* Mirrors SHARE_OK_ATTR in lib/chat/media-share-gate.js. Declared here
   rather than imported so this store keeps no dependency on React. */
const SHARE_OK_ATTR = "data-share-ok";

/** @type {{srcs: string[], index: number}|null} */
let state = null;
const listeners = new Set();

const subscribe = (listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

const emit = () => listeners.forEach((l) => l());

/**
 * Open the viewer on `el`, paging through every image rendered in the
 * thread, in document order.
 *
 * @param {HTMLImageElement} el the image that was clicked
 */
export function openImageViewerFrom(el) {
  if (typeof document === "undefined" || !el) return;
  const nodes = Array.from(document.querySelectorAll(`img[${CHAT_IMAGE_ATTR}]`));
  const index = nodes.indexOf(el);
  if (index < 0) return;
  // currentSrc over src: for a plain <img> they agree, and where they do
  // not, currentSrc is the one the browser actually loaded.
  /**
   * ⚠️ THE SHARE MARK IS COLLECTED HERE BECAUSE NOTHING DOWNSTREAM CAN.
   * This viewer finds its pictures by scanning the DOM, so it has no
   * message, no job and no model — only elements. Whether a picture may
   * be published to the Community Feed is decided where it was
   * rendered, and travels with it as an opt-in attribute.
   *
   * Opt-IN, so an image from any surface that has not been taught this
   * (an upload, anything added later) is NOT offered Share rather than
   * silently being offered it. See lib/chat/media-share-gate.js.
   */
  state = {
    srcs: nodes.map((n) => n.currentSrc || n.src),
    shareOk: nodes.map((n) => n.getAttribute(SHARE_OK_ATTR) === "true"),
    index,
  };
  emit();
}

/** Move by `delta`, wrapping — two live arrows imply no dead ends. */
export function stepImageViewer(delta) {
  if (!state || state.srcs.length < 2) return;
  const next = (state.index + delta + state.srcs.length) % state.srcs.length;
  state = { srcs: state.srcs, shareOk: state.shareOk, index: next };
  emit();
}

export function closeImageViewer() {
  if (state === null) return;
  state = null;
  emit();
}

/**
 * `{srcs, index}` while open, else null.
 *
 * Server snapshot is null: the viewer is opened by a click, so it can
 * never be open during SSR, and claiming otherwise would mismatch
 * hydration.
 */
export function useImageViewer() {
  return useSyncExternalStore(subscribe, () => state, () => null);
}
