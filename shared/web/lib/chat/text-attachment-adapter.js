"use client";

/**
 * GatedTextAttachmentAdapter — text files, except where they make no
 * sense.
 * ------------------------------------------------------------------
 * assistant-ui's SimpleTextAttachmentAdapter accepts
 * `text/plain,text/html,text/markdown,text/csv,text/xml,text/json,
 * application/json,text/css`, and contributes all of it to the
 * composite's joined `accept`.
 *
 * ⚠️ WHICH IS WHY "VIDEO ONLY" NEEDED THIS TOO. A video-to-video model
 * cannot read a .csv any more than it can read a .png, but the file
 * dialog offered both — the union is permissive by construction, so
 * every adapter has to opt out for the filter to mean anything. Same
 * live-getter pattern as the audio and image adapters.
 *
 * The behaviour is otherwise untouched: every other model keeps the
 * full list, and nothing about add/send/remove changes.
 */

import { SimpleTextAttachmentAdapter } from "@assistant-ui/react";
import { videoOnlyModelSelected } from "@/lib/chat/video-attachment-adapter";

/** Matches no real file — see the note in audio-attachment-adapter.js. */
const ACCEPT_NOTHING = "text/x-none-selected";

/* Read once from the base instance rather than restated here: the list
   is the library's to change, and a second copy would silently stop
   matching it. */
const DEFAULT_TEXT_ACCEPT = new SimpleTextAttachmentAdapter().accept;

export class GatedTextAttachmentAdapter extends SimpleTextAttachmentAdapter {
  /**
   * ⚠️ REDEFINED ON THE INSTANCE, for the same reason as the image
   * adapter: SimpleTextAttachmentAdapter declares `accept` as a class
   * FIELD, whose own data property shadows any prototype accessor. A
   * `get accept()` here was dead code and this adapter kept offering
   * .csv and .json to a model that reads neither.
   */
  constructor(...args) {
    super(...args);
    Object.defineProperty(this, "accept", {
      configurable: true,
      get: () => (videoOnlyModelSelected() ? ACCEPT_NOTHING : DEFAULT_TEXT_ACCEPT),
      set: () => {},
    });
  }
}
