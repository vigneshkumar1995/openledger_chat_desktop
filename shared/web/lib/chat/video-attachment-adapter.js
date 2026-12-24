"use client";

/**
 * VideoAttachmentAdapter — the source clip for a video-to-video model.
 * ------------------------------------------------------------------
 * Mirrors AudioAttachmentAdapter exactly, and for the same reasons; the
 * two differ only in which capability they ask about, which media types
 * they offer, and the size ceiling below.
 *
 * ⚠️ `accept` IS A GETTER, AND IT HAS TO BE. CompositeAttachmentAdapter
 * joins every adapter's accept once in its constructor AND re-reads it
 * per file at add time. A plain field would freeze the answer from
 * whatever model happened to be selected when the runtime was built —
 * and would then accept an .mp4 for a chat model. See the long note in
 * audio-attachment-adapter.js, whose LiveAcceptCompositeAdapter exists
 * to make the re-read work at all.
 *
 * ⚠️ NOTHING IS RESIZED HERE, WHICH IS WHY THERE IS A CAP. Images go
 * through ResizedImageAttachmentAdapter precisely so a phone photo does
 * not become a 413; a video cannot be re-encoded in the browser, and
 * attachments reach /api/chat as base64 inside JSON, which adds about a
 * third. Refusing an oversized clip at attach time tells the reader
 * immediately, instead of after an upload that fails as an opaque
 * error.
 */

import { modelStore } from "@/lib/chat/model-store";
import { acceptsImageInput, acceptsVideoInput } from "@/lib/ai/capabilities";
import { tx } from "@/lib/i18n/translate";

/** Matches no real file — see the note in audio-attachment-adapter.js. */
const ACCEPT_NOTHING = "video/x-none-selected";

/**
 * The containers worth offering.
 *
 * Narrower than "video/*" on purpose: that would list formats no
 * provider takes (.mkv, .avi, .wmv), so the picker would accept a file
 * the request then refuses.
 */
/**
 * ⚠️ MIME TYPES *AND* EXTENSIONS. A file dialog matches on either, and
 * the two do not always agree: macOS reports .mov as `video/quicktime`
 * but some exports carry an empty or odd type, which a MIME-only filter
 * then greys out. Listing both is what makes the dialog behave the same
 * on every platform.
 */
const ACCEPT_VIDEO = "video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov,.m4v";

/** The same set, for validating a file that arrived by drag-and-drop. */
const VIDEO_EXTENSIONS = /\.(mp4|webm|mov|m4v)$/i;

/**
 * Largest clip we will put in a request body.
 *
 * NEXT_PUBLIC_MAX_VIDEO_UPLOAD_MB so the ceiling can move without a
 * code change — it is a property of whatever proxy sits in front of the
 * route, not of this file. Inlined at BUILD time like every other
 * NEXT_PUBLIC_ value, so changing it needs a rebuild.
 */
const DEFAULT_MAX_MB = 20;
const RAW_MAX = process.env.NEXT_PUBLIC_MAX_VIDEO_UPLOAD_MB;
const parsed = Number(RAW_MAX);
export const MAX_VIDEO_UPLOAD_MB =
  Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_MAX_MB;

/** The selected model, straight from the store. */
function selectedModel() {
  const id = modelStore.get();
  return modelStore.getCatalog().find((m) => m.id === id) || null;
}

/**
 * True while the selected model takes a VIDEO and nothing else.
 *
 * ⚠️ THE OTHER ADAPTERS HAVE TO STAND DOWN, OR THE FILTER IS A LIE.
 * LiveAcceptCompositeAdapter JOINS every adapter's accept, so a
 * video-only model still offered `image/*` and text types in the file
 * dialog — the video adapter's own narrow accept was simply one
 * segment of a permissive union. Exported so the image and text
 * adapters can ask the same question rather than each inventing its
 * own rule.
 *
 * ⚠️ `&& !acceptsImageInput` IS NOT REDUNDANT. A model may advertise
 * both VIDEO_TO_VIDEO and IMAGE_TO_VIDEO; that one genuinely takes
 * either, and must keep offering both.
 */
export function videoOnlyModelSelected() {
  const model = selectedModel();
  if (!model || !acceptsVideoInput(model)) return false;
  return !acceptsImageInput(model) && !model.vision;
}

/**
 * Does the SELECTED model take an image at all?
 *
 * ⚠️ THE PICKER BUTTON WAS NEVER THE ONLY WAY IN. The composer hides
 * the paperclip for a model with no image input, which looked like a
 * restriction and was only a hidden button: pasting a screenshot calls
 * composer.addAttachment() directly, and the image adapter — whose
 * accept was the constant "image/*" — took it. A text-only chat model
 * would then send a picture it cannot read.
 *
 * Vision counts, because that is how a chat model declares it reads
 * images; the generation directions cover the rest.
 */
export function imageInputAllowed() {
  const model = selectedModel();
  /* No model yet (catalogue still loading): allow, rather than block a
     reader for a state that resolves on its own a moment later. */
  if (!model) return true;
  return Boolean(model.vision) || acceptsImageInput(model);
}

/** file → `data:<type>;base64,<…>` */
function toDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error || new Error(tx("chat:attachments.readFailed", "Could not read the file.")));
    reader.onload = () => resolve(String(reader.result || ""));
    reader.readAsDataURL(file);
  });
}

export class VideoAttachmentAdapter {
  /** Video only while a video-to-video model is selected. Read live. */
  get accept() {
    return acceptsVideoInput(selectedModel()) ? ACCEPT_VIDEO : ACCEPT_NOTHING;
  }

  /** Derived; the composite assigns to this and the write is discarded. */
  set accept(_ignored) {
    /* derived — see the getter */
  }

  async add({ file }) {
    /**
     * ⚠️ VALIDATED HERE TOO, NOT ONLY IN THE DIALOG'S FILTER. `accept`
     * is a hint the file dialog honours; a drag-and-drop bypasses it
     * entirely, and a file whose type the OS reports as "" slips
     * through either way. Checking the type OR the extension means an
     * unsupported file is refused with a sentence that names it,
     * rather than being attached and failing at the gateway.
     */
    const looksLikeVideo =
      String(file.type || "").startsWith("video/") || VIDEO_EXTENSIONS.test(file.name || "");
    if (!looksLikeVideo) {
      throw new Error(
        tx("chat:attachments.notVideo", "{{name}} is not a video. This model edits video — attach an .mp4, .webm or .mov file.", {
          name: file.name || tx("chat:attachments.thatFile", "That file"),
        }),
      );
    }

    const limit = MAX_VIDEO_UPLOAD_MB * 1024 * 1024;
    if (file.size > limit) {
      const mb = (size) => `${Math.round((size / (1024 * 1024)) * 10) / 10}MB`;
      /* Thrown, not returned: the composer surfaces an add() rejection
         to the reader, and a silently dropped attachment is the failure
         this whole brief is about. */
      throw new Error(
        tx(
          "chat:attachments.videoTooLarge",
          "That video is {{size}}. The limit is {{limit}}MB — trim it or export at a lower resolution, then attach it again.",
          { size: mb(file.size), limit: MAX_VIDEO_UPLOAD_MB },
        ),
      );
    }
    return {
      id: `video-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      /* "document", like audio: the chip names the file rather than
         trying to draw a thumbnail of a container it cannot decode. */
      type: "document",
      name: file.name,
      contentType: file.type,
      file,
      status: { type: "requires-action", reason: "composer-send" },
    };
  }

  async send(attachment) {
    return {
      ...attachment,
      status: { type: "complete" },
      content: [
        {
          type: "file",
          data: await toDataUrl(attachment.file),
          mimeType: attachment.file.type || "video/mp4",
          /* The gateway's multipart filename keeps its extension: some
             deployments sniff the container from it, exactly as the
             audio path documents. */
          filename: attachment.name,
        },
      ],
    };
  }

  async remove() {
    /* Nothing is uploaded anywhere, so there is nothing to clean up. */
  }
}
