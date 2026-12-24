/**
 * Classic Voice Chat session — a spoken, call-like conversation (client only).
 * ------------------------------------------------------------------
 * DISTINCT FROM DICTATION. Dictation (the mic button) turns speech into
 * text in the composer and stops; the user edits and sends. This is a
 * hands-free loop: you speak, it answers aloud, and it listens again
 * until you hang up.
 *
 * The loop itself lives in lib/voice/voice-session-core.js (shared with
 * Agentic v2 voice mode). This file is the classic surface: the Deepgram
 * routes /api/transcribe and /api/speak, its error sentences, and the
 * feature switch.
 */

"use client";

import { VoicePhase, useVoiceSessionCore, voiceChatSupported } from "@/lib/voice/voice-session-core";
import { tx } from "@/lib/i18n/translate";

export { VoicePhase, voiceChatSupported };

/**
 * Master switch for the Voice Chat FEATURE (the realtime call), off by
 * request while it is held back from release.
 *
 * ⚠️ HIDE, DO NOT DELETE. Everything behind this — the session, the
 * overlay, /api/transcribe, /api/speak, the composer button and the home
 * card — is intact and returns by flipping this one boolean. Follows the
 * same convention as SEARCH_ENABLED and ONCHAIN_BTC_ENABLED.
 *
 * This is NOT dictation. The composer's Mic button (ComposerPrimitive
 * .Dictate) is speech-to-text into the input, a separate feature, and is
 * deliberately unaffected.
 */
export const VOICE_CHAT_ENABLED = false;

const TRANSCRIBE_URL = "/api/transcribe";
const SPEAK_URL = "/api/speak";

/** The call's own sentences, translated when shown (a module constant: it is a hook dependency). */
const VOICE_TEXT = {
  micBlocked: () => tx("chat:voice.errors.micBlocked", "Microphone access is blocked. Allow microphone access in your browser settings to use voice chat."),
  noMic: () => tx("chat:voice.errors.noMic", "No microphone detected. Connect a microphone and try again."),
  micBusy: () => tx("chat:voice.errors.micBusy", "Your microphone is being used by another app. Close that app and try again."),
  startFailed: () => tx("chat:voice.errors.startFailed", "We couldn’t start voice chat. Please try again."),
  network: () => tx("chat:voice.errors.network", "Network problem during voice chat."),
  unsupported: () => tx("chat:voice.errors.unsupported", "Voice chat isn't supported in this browser."),
};

/**
 * A failed /api/transcribe → the sentence shown on the call.
 *
 * ⚠️ BY STATUS, NEVER THE SERVER'S TEXT. The body is not ours to trust on
 * the way out: the lockdown answers {error:"not_available"} (a code), and
 * the route used to echo the browser's Content-Type back. A fixed
 * sentence per status keeps whatever a future server change says off the
 * screen.
 */
export function transcribeErrorMessage(status) {
  switch (status) {
    case 413:
      return "That recording is too long.";
    case 415:
      return "Your browser recorded audio in a format voice chat can't use.";
    case 429:
      return "Voice chat is busy right now. Try again in a moment.";
    case 401:
      return "Sign in to use voice chat.";
    case 403:
    case 404:
    case 503:
      return "Voice chat isn't available right now.";
    case 400:
      return "Could not hear that recording. Try again.";
    default:
      return tx("chat:voice.errors.transcribeFailed", "Could not transcribe that.");
  }
}

/**
 * @param {object} opts
 * @param {(text: string) => Promise<string>} opts.onUtterance
 *        Send the transcript and resolve with the assistant's reply text.
 */
export function useVoiceSession({ onUtterance } = {}) {
  return useVoiceSessionCore({
    onUtterance,
    transcribeUrl: TRANSCRIBE_URL,
    speakUrl: SPEAK_URL,
    transcribeErrorMessage,
    text: VOICE_TEXT,
  });
}
