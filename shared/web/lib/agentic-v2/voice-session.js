/**
 * Agentic Chat v2 voice mode (F16).
 * ------------------------------------------------------------------
 * The classic Voice Chat loop (lib/voice/voice-session-core.js) pointed at
 * the v2 BFF: STT is `POST /api/agentic/v2/voice/transcribe` and TTS
 * `POST /api/agentic/v2/voice/speak`, both on the GATEWAY with the user's
 * own key (plan §3.5), not Deepgram. Only the endpoints, the error mapping
 * ({code, message} through friendlyError) and the read-aloud cap differ;
 * the classic Voice Chat keeps its own routes.
 */

"use client";

import { VoicePhase, useVoiceSessionCore, voiceChatSupported } from "@/lib/voice/voice-session-core";
import { friendlyError } from "./friendly-error";
import { tx } from "@/lib/i18n/translate";

export { VoicePhase, voiceChatSupported };

export const V2_TRANSCRIBE_URL = "/api/agentic/v2/voice/transcribe";
export const V2_SPEAK_URL = "/api/agentic/v2/voice/speak";
/** The read-aloud route takes 4 000 characters; a longer reply is read from its start. */
const SPEAK_MAX_CHARS = 4000;

/**
 * A recorded clip → its text, through the v2 STT route (dictation's
 * recording fallback). A failure throws with the route's {status, code, message}.
 */
export async function transcribeClip(clip, fetchImpl = globalThis.fetch) {
  const res = await fetchImpl(V2_TRANSCRIBE_URL, { method: "POST", headers: { "Content-Type": clip.type || "audio/webm" }, body: clip });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw Object.assign(new Error(typeof data?.message === "string" ? data.message : ""), {
      status: res.status,
      code: typeof data?.code === "string" ? data.code : null,
    });
  }
  return typeof data?.text === "string" ? data.text.trim() : "";
}

/** A failed transcription → a plain sentence (the BFF's {code, message}, checked by friendlyError). */
function transcribeErrorMessage(status, data) {
  return friendlyError(
    {
      status,
      code: typeof data?.code === "string" ? data.code : null,
      message: typeof data?.message === "string" ? data.message : "",
    },
    tx("agents:lib.voice.transcribeFailed", "Could not transcribe that. Try again."),
  );
}

/** The call's own sentences, translated when shown (a module constant: it is a hook dependency). */
const VOICE_TEXT = {
  micBlocked: () => tx("agents:lib.voice.micBlocked", "Microphone access is blocked. Allow microphone access in your browser settings to use voice chat."),
  noMic: () => tx("agents:lib.voice.noMic", "No microphone detected. Connect a microphone and try again."),
  micBusy: () => tx("agents:lib.voice.micBusy", "Your microphone is being used by another app. Close that app and try again."),
  startFailed: () => tx("agents:lib.voice.startFailed", "We couldn’t start voice chat. Please try again."),
  network: () => tx("agents:lib.voice.network", "Network problem during voice chat."),
  unsupported: () => tx("agents:lib.voice.unsupported", "Voice chat isn't supported in this browser."),
};

/**
 * @param {object} opts
 * @param {(text: string) => Promise<string>} opts.onUtterance
 *        Send the transcript and resolve with the assistant's reply text.
 */
export function useVoiceSession({ onUtterance } = {}) {
  return useVoiceSessionCore({
    onUtterance,
    transcribeUrl: V2_TRANSCRIBE_URL,
    speakUrl: V2_SPEAK_URL,
    transcribeErrorMessage,
    speakMaxChars: SPEAK_MAX_CHARS,
    text: VOICE_TEXT,
  });
}
