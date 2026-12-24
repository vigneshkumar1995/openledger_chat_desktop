/**
 * ResizedImageAttachmentAdapter
 * ------------------------------------------------------------------
 * Wraps assistant-ui's image attachment adapter and downscales /
 * recompresses large images (to JPEG) before they're sent, so a
 * full-resolution photo doesn't blow the request body size ("Payload
 * Too Large" / 413). Small images pass through untouched. The resize
 * itself lives in lib/image-resize.js, shared with the Tools canvas
 * upload path (lib/tools/generation-service.js), which used to skip it.
 */

"use client";

import { SimpleImageAttachmentAdapter } from "@assistant-ui/react";
import { resizeImageFile } from "@/lib/image-resize";
import { imageInputAllowed } from "@/lib/chat/video-attachment-adapter";
import { tx } from "@/lib/i18n/translate";

/** Matches no real file — see the note in audio-attachment-adapter.js. */
const ACCEPT_NOTHING = "image/x-none-selected";

export class ResizedImageAttachmentAdapter extends SimpleImageAttachmentAdapter {
  /**
   * Images, unless a video-only model is selected.
   *
   * ⚠️ DEFINED ON THE INSTANCE, NOT AS `get accept()` ON THE CLASS —
   * AND THAT DISTINCTION IS THE ENTIRE FIX. SimpleImageAttachmentAdapter
   * declares `accept` as a class FIELD, and a field initialiser creates
   * an OWN DATA PROPERTY on the instance. An own data property shadows
   * an accessor inherited from the prototype, so a `get accept()` here
   * was simply never called and this adapter went on reporting
   * "image/*" for every model. The symptom was indistinguishable from
   * having written no getter at all: the file dialog kept offering
   * pictures to a video-to-video model.
   *
   * LiveAcceptCompositeAdapter hit exactly this and documents it too;
   * redefining the property after super() is the same remedy.
   */
  constructor(...args) {
    super(...args);
    Object.defineProperty(this, "accept", {
      configurable: true,
      /* Asks what the MODEL takes, not merely whether a video model is
         selected: a text-only chat model must refuse a pasted image
         too, and the hidden paperclip was never a restriction. */
      get: () => (imageInputAllowed() ? "image/*" : ACCEPT_NOTHING),
      /* Discarded: the value is derived. A setter is still required —
         the composite assigns to this, and an accessor without one
         throws on assignment in strict mode. */
      set: () => {},
    });
  }

  /**
   * Refuse a picture the selected model cannot read.
   *
   * ⚠️ `accept` IS NOT ENFORCEMENT. The file dialog honours it, but a
   * PASTE goes straight to composer.addAttachment() and a drop can
   * too. Without this check the composite still routes an image here
   * on match, and a text-only model would carry a picture it cannot
   * use. The thrown sentence is what the attach control shows.
   */
  async add(payload) {
    if (!imageInputAllowed()) {
      throw new Error(
        tx(
          "chat:attachments.imageNotAccepted",
          "This model does not accept images. Pick a model that takes an image, or remove the attachment.",
        ),
      );
    }
    return super.add(payload);
  }

  async send(attachment) {
    const file = await resizeImageFile(attachment.file);
    return super.send({ ...attachment, file });
  }
}
