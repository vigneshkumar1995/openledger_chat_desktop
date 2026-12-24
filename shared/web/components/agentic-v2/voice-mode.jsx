"use client";

/**
 * v2 voice mode (F16): record → STT → send as a normal message → TTS of
 * the answer → listen again, until the user hangs up. The loop is
 * lib/agentic-v2/voice-session.js (gateway STT/TTS through the BFF, the
 * user's key); each utterance is sent through the thread controller like
 * a typed message, so it shows in the thread and is saved per the chat's
 * mode.
 */

import { useCallback, useSyncExternalStore } from "react";
import { AudioLines, PhoneOff } from "lucide-react";
import { speakableText } from "@/lib/agentic-v2/read-aloud";
import { VoicePhase, useVoiceSession, voiceChatSupported } from "@/lib/agentic-v2/voice-session";
import { useTranslation } from "react-i18next";
import { msg, tm } from "@/lib/i18n/msg";
import { tx } from "@/lib/i18n/translate";

const PHASE_TEXT = {
  [VoicePhase.CONNECTING]: msg("agents:voiceMode.phase.connecting", "Starting the microphone…"),
  [VoicePhase.LISTENING]: msg("agents:voiceMode.phase.listening", "Listening…"),
  [VoicePhase.TRANSCRIBING]: msg("agents:voiceMode.phase.transcribing", "Transcribing…"),
  [VoicePhase.THINKING]: msg("agents:voiceMode.phase.thinking", "Thinking…"),
  [VoicePhase.SPEAKING]: msg("agents:voiceMode.phase.speaking", "Speaking…"),
};

/** One spoken turn: send it, wait for the answer, return what to say. */
export async function voiceTurn(controller, transcript) {
  const created = await controller.send({ text: transcript });
  if (!created?.turn_id) return "";
  const view = await controller.waitForTurn(created.turn_id);
  if (!view) return "";
  if (view.error) return tx("agents:voiceMode.turnFailed", "Sorry, that didn't work. Please try again.");
  return speakableText(view.text);
}

export function useVoiceMode(controller) {
  const onUtterance = useCallback((heard) => (controller ? voiceTurn(controller, heard) : Promise.resolve("")), [controller]);
  return useVoiceSession({ onUtterance });
}

const subscribeNever = () => () => {};

export function VoiceModeButton({ voice, disabled }) {
  const { t } = useTranslation("agents");
  // The server can't record: an external store keeps the first client render equal to the server's (no hydration mismatch).
  const supported = useSyncExternalStore(subscribeNever, voiceChatSupported, () => false);
  if (!supported) return null;
  return (
    <button
      type="button"
      aria-label={voice.isActive ? t("voiceMode.end.aria", "End voice mode") : t("voiceMode.label", "Voice mode")}
      title={voice.isActive ? t("voiceMode.end.aria", "End voice mode") : t("voiceMode.start.title", "Voice mode: talk with the agent")}
      disabled={disabled && !voice.isActive}
      onClick={voice.isActive ? voice.stop : voice.start}
      className={`grid h-8 w-8 place-items-center rounded-lg transition disabled:opacity-40 ${voice.isActive ? "bg-accent/15 text-accent" : "text-muted hover:bg-selected hover:text-ink"}`}
    >
      {voice.isActive ? <PhoneOff className="h-4 w-4" /> : <AudioLines className="h-4 w-4" />}
    </button>
  );
}

/** A status bar above the composer while voice mode is on. */
export function VoiceModeBar({ voice }) {
  const { t } = useTranslation("agents");
  if (!voice.isActive && voice.phase !== VoicePhase.ERROR) return null;
  if (voice.phase === VoicePhase.ERROR) {
    return (
      <div role="alert" className="mx-auto mb-2 flex w-full max-w-3xl items-center justify-between gap-3 rounded-xl border border-line bg-raised px-4 py-2 text-sm" data-testid="voice-error">
        <span className="text-ink">{voice.error || t("voiceMode.stopped", "Voice mode stopped.")}</span>
        <button type="button" className="text-xs text-muted hover:text-ink" onClick={voice.dismissError}>
          {t("voiceMode.dismiss", "Dismiss")}
        </button>
      </div>
    );
  }
  return (
    <div className="mx-auto mb-2 flex w-full max-w-3xl items-center justify-between gap-3 rounded-xl border border-accent/40 bg-raised px-4 py-2 text-sm" data-testid="voice-bar" data-phase={voice.phase}>
      <span className="inline-flex items-center gap-2 text-ink">
        <span className="h-2.5 w-2.5 rounded-full bg-accent" style={{ transform: `scale(${1 + Math.min(1, voice.level * 4)})` }} aria-hidden />
        {PHASE_TEXT[voice.phase] ? tm(t, PHASE_TEXT[voice.phase]) : t("voiceMode.label", "Voice mode")}
      </span>
      <button type="button" onClick={voice.stop} className="inline-flex items-center gap-1 text-xs text-muted hover:text-ink">
        <PhoneOff className="h-3.5 w-3.5" aria-hidden /> {t("voiceMode.endShort", "End")}
      </button>
    </div>
  );
}
