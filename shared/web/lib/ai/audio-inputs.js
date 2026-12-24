/**
 * What inputs does an audio model actually take?
 * ------------------------------------------------------------------
 * The composer asks this one question and renders itself from the
 * answer: which attach control, which placeholder, whether the mic
 * records a clip or dictates, whether typed text goes anywhere.
 *
 * ⚠️ THE GATEWAY PUBLISHES NO CAPABILITIES FOR AUDIO MODELS, AND THAT
 * IS WHY THIS FALLS BACK TO `mode`. Measured against the live
 * /model/info on 2026-11-07, 914 deployments:
 *
 *   • `modes`                 — 669 rows carry it; 0 of the 4 audio rows do
 *   • `capabilities`          — 206 rows carry it; 0 of the 4 audio rows do
 *   • `supports_audio_input`  — null on all four
 *   • `supports_audio_output` — null on all four
 *   • `supports_vision`       — null on all four
 *   • `supported_openai_params` — the SAME generic 31-param chat list on
 *     all four, so it cannot even separate speech from transcription
 *
 * The complete set of non-null fields on an audio row is: id, db_model,
 * mode, subscription_tier, key, input_cost_*, output_cost_per_token,
 * litellm_provider, supported_openai_params.
 *
 * So "read the capabilities" is not available to us. `mode` is the only
 * field that distinguishes one audio model from another, which makes
 * this PER-KIND rather than per-model: both transcription models get
 * the same controls, both speech models get the same controls.
 *
 * ⚠️ THE REAL FLAGS ARE STILL READ FIRST, ON PURPOSE. Every branch below
 * consults the published flag before falling back to the kind, so the
 * day the backend fills them in the per-model path starts working with
 * no rework here — and a model that contradicts its kind is believed.
 * The fallback is a backend gap being worked around, not a shortcut, and
 * it should be deleted when the gap closes.
 *
 * Client-safe: no secrets, no server-only imports.
 */

import { isAudioKind } from "./registry";
import { tx } from "@/lib/i18n/translate";

/** Transcription: audio in, text out. */
export const KIND_TRANSCRIPTION = "audio_transcription";
/** Speech: text in, audio out. */
export const KIND_SPEECH = "audio_speech";

/** Is this model served by the gateway's speech (text-to-speech) endpoint? */
export function isSpeechModel(model) {
  return model?.kind === KIND_SPEECH;
}

/** Is this model served by the gateway's transcription endpoint? */
export function isTranscriptionModel(model) {
  return model?.kind === KIND_TRANSCRIPTION;
}

/**
 * Can this model be SENT to from the chat composer today?
 *
 * ⚠️ SPEECH IS LISTED BUT NOT SENDABLE — NOT BECAUSE THE VOICE
 * NAMESPACE IS UNKNOWN ANY MORE (it was, as of 2026-11-07; it no
 * longer is — see SPEECH_VOICE_CHOICES in lib/tools/tool-request.js,
 * where both deployments' real voice ids are now read straight off the
 * gateway's own /v1/models). The reason now is simpler: /v1/audio/speech
 * requires a `voice`, and Classic Chat's composer has no voice-picker
 * control to choose one from — only the Tools canvas's Audio sidebar
 * does (see audioModelRows / SPEECH_VOICE_CHOICES), which is where
 * text-to-speech is wired instead. Composer support belongs with
 * building that control here, not with a guessed voice id. See the
 * route's own dispatch in app/api/chat/route.js.
 */
export function isAudioModelSendable(model) {
  if (!isAudioKind(model?.kind)) return true; // not our business
  return isTranscriptionModel(model);
}

/** Why a listed audio model cannot be picked, or null when it can. */
export function audioUnavailableReason(model) {
  if (!isSpeechModel(model)) return null;
  return {
    label: tx("chat:audio.voicePickerPending.label", "Voice picker pending"),
    title: tx(
      "chat:audio.voicePickerPending.title",
      "This model reads text aloud, but Quick Chat has no voice picker yet. Use Text to Speech in the Tools canvas instead.",
    ),
  };
}

/**
 * Prefer a published flag; fall back to the kind only when the gateway
 * said nothing. `null`/`undefined` is "not stated", which is NOT the
 * same as `false` — see the measurement above, where every flag on
 * every audio row is null.
 */
function stated(flag, fallback) {
  return typeof flag === "boolean" ? flag : fallback;
}

/**
 * The composer's input description for one model, or `null` for any
 * model that is not an audio model.
 *
 * ⚠️ NULL MEANS "BEHAVE EXACTLY AS BEFORE". Returning a descriptor for
 * chat, image and video models would put every existing composer
 * decision behind this function on day one, and a mistake here would
 * then be a regression in Classic Chat rather than a gap in a new tab.
 * The composer keeps its own rules for those and asks this only about
 * audio.
 *
 * @param {{kind?: string, label?: string, supports_audio_input?: boolean,
 *          supportsAudioInput?: boolean, vision?: boolean}|null} model
 * @returns {{
 *   kind: string,
 *   text: boolean,
 *   textIsHint: boolean,
 *   audioFile: boolean,
 *   mic: boolean,
 *   image: boolean,
 *   placeholder: string,
 *   hintPlaceholder: string,
 *   attachLabel: string,
 *   attachTitle: string,
 * }|null}
 */
export function audioInputsFor(model) {
  if (!isAudioKind(model?.kind)) return null;

  /* The published flag if there is one, else what the kind implies. */
  const takesAudio = stated(
    model.supportsAudioInput ?? model.supports_audio_input,
    isTranscriptionModel(model),
  );
  /* No audio deployment advertises vision today, and none is expected
     to; the branch exists so an image-taking audio model would work the
     day one appears, rather than being invisible to the composer. */
  const takesImage = stated(model.vision, false);

  if (isTranscriptionModel(model)) {
    return Object.freeze({
      kind: KIND_TRANSCRIPTION,
      /* Typed text is a vocabulary hint, never an instruction — see
         textIsHint, and the placeholder that says so out loud. */
      text: true,
      textIsHint: true,
      audioFile: takesAudio,
      mic: takesAudio,
      image: takesImage,
      placeholder: tx("chat:audio.transcription.placeholder", "Attach or record audio to transcribe…"),
      /**
       * ⚠️ NOT THE SAME STRING AS `placeholder`, AND THE FIRST VERSION
       * REUSED IT. Once the panel took over the attaching, the field
       * below it still read "Attach or record audio to transcribe…" —
       * instructions to do a thing the box underneath them cannot do,
       * still showing after a clip was already attached. This field is
       * the vocabulary hint and nothing else, so it says so.
       */
      hintPlaceholder: tx("chat:audio.transcription.hintPlaceholder", "Words to help accuracy — names, jargon (optional)"),
      attachLabel: tx("chat:audio.transcription.attachLabel", "Attach audio"),
      attachTitle: tx("chat:audio.transcription.attachTitle", "Attach an audio file to transcribe"),
    });
  }

  /* Speech. Described for completeness so the composer has an answer
     for every audio model, but it is not reachable while
     isAudioModelSendable() keeps these rows unselectable. */
  return Object.freeze({
    kind: KIND_SPEECH,
    text: true,
    textIsHint: false,
    audioFile: false,
    mic: false,
    image: takesImage,
    placeholder: tx("chat:audio.speech.placeholder", "Type the words to read aloud…"),
    hintPlaceholder: tx("chat:audio.speech.placeholder", "Type the words to read aloud…"),
    attachLabel: tx("chat:audio.speech.attachLabel", "Attach file"),
    attachTitle: tx("chat:audio.speech.attachTitle", "Attach a file"),
  });
}

/** Does the composer need its audio attachment path for this model? */
export function acceptsAudioInput(model) {
  return Boolean(audioInputsFor(model)?.audioFile);
}
