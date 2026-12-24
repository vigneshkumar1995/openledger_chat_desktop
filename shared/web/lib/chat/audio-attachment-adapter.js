"use client";

/**
 * Audio attachments for the chat composer.
 * ------------------------------------------------------------------
 * Sends an `audio/*` file as a `file` content part carrying a
 * `data:audio/…;base64,…` url, which is exactly the shape
 * `lastUserAudio()` reads in app/api/chat/route.js. Nothing new had to
 * be taught to the server: the transcription path already existed for
 * the Tools canvas and reads the same part.
 *
 * ⚠️ `accept` IS A GETTER, AND IT HAS TO BE. CompositeAttachmentAdapter
 * does two different things with it:
 *
 *   1. It JOINS every adapter's accept once, in its constructor, into
 *      the string the file dialog filters on.
 *   2. It re-reads each adapter's accept per file, at add time, to
 *      decide which adapter handles it.
 *
 * A constant "audio/*" here would therefore put audio files into the
 * dialog for EVERY model — including vision chat models, which would
 * then accept a .wav, base64 it into the request, and hand a recording
 * to /chat/completions. Gating per selected model is what keeps the
 * audio path reachable only from an audio model, and it closes the
 * paste and drag routes at the same time as the button, because all
 * three land in the same routing check.
 *
 * ⚠️ IT READS THE STORE, NOT A PROP, BECAUSE IT IS NOT A COMPONENT. The
 * adapter is constructed once for the runtime's lifetime and has no
 * render to pass the selection down through — and the composite calls
 * it long after that construction. modelStore is the same source the
 * composer itself reads.
 */

import { CompositeAttachmentAdapter } from "@assistant-ui/react";
import { modelStore } from "@/lib/chat/model-store";
import { acceptsAudioInput } from "@/lib/ai/audio-inputs";
import { tx } from "@/lib/i18n/translate";

/**
 * A media type that cannot match any real file.
 *
 * ⚠️ NOT THE EMPTY STRING. The composite JOINS accepts with commas, and
 * an empty segment makes "image/*,,text/plain" — which browsers treat
 * loosely and which reads like a bug in the dialog. A type that is
 * well-formed and matches nothing says the same thing unambiguously.
 */
const ACCEPT_NOTHING = "audio/x-none-selected";

/** The audio types worth offering; "audio/*" would also list .mid. */
const ACCEPT_AUDIO = "audio/*";

/** The selected model, straight from the store. */
function selectedModel() {
  const id = modelStore.get();
  return modelStore.getCatalog().find((m) => m.id === id) || null;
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

export class AudioAttachmentAdapter {
  /**
   * Audio only while a model that takes audio is selected. Read live on
   * every call; never cached.
   */
  get accept() {
    return acceptsAudioInput(selectedModel()) ? ACCEPT_AUDIO : ACCEPT_NOTHING;
  }

  /**
   * The composite assigns `accept` in its own constructor when it is
   * the only adapter, so the property needs a setter or that assignment
   * throws. Discarding the write is correct: the value is derived.
   */
  set accept(_ignored) {
    /* derived — see the getter */
  }

  async add({ file }) {
    return {
      id: `audio-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      /* "document", not "image": the composer's attachment chip renders
         a named file rather than trying to draw a thumbnail of a WAV. */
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
          mimeType: attachment.file.type || "audio/wav",
          /* Carried through to the gateway's multipart filename, whose
             EXTENSION some deployments sniff the container from — see
             filenameForAudio() in lib/ai/transcription.js. */
          filename: attachment.name,
        },
      ],
    };
  }

  async remove() {
    /* Nothing is uploaded anywhere, so there is nothing to clean up. */
  }
}

/**
 * A CompositeAttachmentAdapter whose `accept` is read LIVE.
 * ------------------------------------------------------------------
 * ⚠️ THE BASE CLASS JOINS EVERY ADAPTER'S accept ONCE, IN ITS
 * CONSTRUCTOR, AND THAT IS WHERE THE FIRST ATTEMPT AT THIS FAILED. A
 * getter on the audio adapter alone was never consulted: the composer
 * runtime validates an incoming file against the COMPOSITE's `accept`
 * (base-composer-runtime-core, "File type … is not accepted"), and
 * reads the file dialog's filter from the same place. So a .wav was
 * refused on every model with "Accepted types:
 * image/*,audio/x-none-selected,…" — the gate working perfectly, on
 * the wrong side of the door.
 *
 * Re-joining on every read is what makes the audio adapter's own gate
 * reach both of those call sites.
 *
 * ⚠️ AND IT IS AN OWN ACCESSOR, NOT A `get accept()` ON THE CLASS,
 * WHICH IS THE SECOND WAY THIS FAILED. The base declares a bare class
 * field (`accept;`), and a field declaration DEFINES an own data
 * property on the instance — which shadows any accessor inherited from
 * a subclass prototype. The getter was simply never called, and the
 * frozen constructor-time join was served instead; the symptom was
 * identical to having no getter at all, which is what made it worth
 * writing down. Redefining the property on the instance after super()
 * is what removes that own data property and puts the accessor where
 * the lookup actually lands.
 *
 * ⚠️ SEND AND REMOVE ROUTE BY TYPE, NOT BY accept. The base matches an
 * attachment against each adapter's accept on the way out too, so an
 * audio clip attached and then left while the reader changed model
 * matched nothing and raised "No matching adapter found for
 * attachment" from inside send. An audio file belongs to the audio
 * adapter whatever is selected at the moment it leaves.
 */
export class LiveAcceptCompositeAdapter extends CompositeAttachmentAdapter {
  #adapters;
  #audio;

  constructor(adapters) {
    super(adapters);
    /* Our own copy: the base keeps its list in a TS-private field, and
       reaching into that would break on any upstream rename. */
    this.#adapters = [...adapters];
    this.#audio = adapters.find((a) => a instanceof AudioAttachmentAdapter) || null;

    Object.defineProperty(this, "accept", {
      get: () => {
        if (this.#adapters.some((a) => a.accept === "*")) return "*";
        return this.#adapters.map((a) => a.accept).join(",");
      },
      /* Discarded: the value is derived. A setter is still required —
         something upstream may assign to it, and an accessor with no
         setter throws on assignment in strict mode. */
      set: () => {},
      configurable: true,
      enumerable: true,
    });
  }

  async send(attachment, options) {
    if (this.#audio && isAudioAttachment(attachment)) {
      return this.#audio.send(attachment, options);
    }
    return super.send(attachment, options);
  }

  async remove(attachment) {
    if (this.#audio && isAudioAttachment(attachment)) {
      return this.#audio.remove(attachment);
    }
    return super.remove(attachment);
  }
}

/** Is this attachment an audio file, whatever is selected right now? */
export function isAudioAttachment(attachment) {
  const type = attachment?.file?.type || attachment?.contentType || "";
  return String(type).startsWith("audio/");
}
