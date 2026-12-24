"use client";

/**
 * A handle on the composer's attachment adapter.
 * ------------------------------------------------------------------
 * ⚠️ EXISTS BECAUSE THE COMPOSER'S OWN STATE IS A CACHED SNAPSHOT.
 * `composer.getState().attachmentAccept` is served by a
 * LazyMemoizeSubject, which recomputes only when the COMPOSER notifies
 * — typing, adding an attachment. Selecting a different MODEL never
 * touches the composer, so that value stays frozen at whatever it was
 * when the page loaded. The file dialog built from it then offers the
 * wrong types for the whole session: a video-to-video model was shown
 * `image/*` and its own .mp4 was greyed out.
 *
 * The adapters themselves answer correctly every time they are asked
 * (see audio/image/text/video-attachment-adapter.js). This hands the
 * attach button the SAME composite instance the runtime holds, so it
 * can ask at click time and bypass the snapshot entirely.
 *
 * ⚠️ THE SAME INSTANCE, NOT A SECOND COPY — that is the point. A
 * reimplementation of the join would be a second source of truth for
 * the file filter, free to drift from the one that actually validates
 * the file on its way in.
 *
 * Module state, so per tab, set once when the runtime's adapters are
 * built and replaced if they ever are again.
 */

let current = null;

/** Called by the chat runtime provider as it builds its adapters. */
export function setComposerAttachmentAdapter(adapter) {
  current = adapter || null;
}

/** The live adapter, or null before the runtime has mounted. */
export function getComposerAttachmentAdapter() {
  return current;
}
