/**
 * Voice Chat overlay — the "call" surface above the composer.
 * ------------------------------------------------------------------
 * SEPARATE FROM DICTATION. The mic button in the composer still does
 * speech-to-text into the input box and is untouched by this file.
 *
 * Presentational only: the session lives in VoiceChatProvider, which
 * also renders this. Note what is NOT here — there is no end-call
 * button. Leaving voice chat is the composer's ✕, so the composer stays
 * the single place where the primary action lives.
 *
 * The overlay deliberately stops short of the bottom of the screen so
 * the real composer stays visible and usable underneath, matching the
 * reference behaviour where you can still type mid-call.
 */

"use client";

import { useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Loader2, Mic, TriangleAlert } from "lucide-react";
import { VoicePhase } from "@/lib/chat/voice-session";
import { useTranslation } from "react-i18next";
import { msg, tm } from "@/lib/i18n/msg";

const STATUS = {
  [VoicePhase.CONNECTING]: msg("chat:voiceChat.status.connecting", "Connecting…"),
  [VoicePhase.LISTENING]: msg("chat:voiceChat.status.listening", "Listening…"),
  [VoicePhase.TRANSCRIBING]: msg("chat:voiceChat.status.transcribing", "Transcribing…"),
  [VoicePhase.THINKING]: msg("chat:voiceChat.status.thinking", "Thinking…"),
  [VoicePhase.SPEAKING]: msg("chat:voiceChat.status.speaking", "Speaking…"),
};

export function VoiceChatOverlay({ open, voice, onCancel, onRetry }) {
  const { t } = useTranslation("chat");
  const { phase, error, level, turns, dismissError } = voice;

  // Escape cancels, matching every other modal in the app. The composer's
  // ✕ is the visible way out; this is the keyboard equivalent. It routes
  // through the provider's cancel, not the session's stop, so the overlay
  // actually closes rather than sitting there idle.
  useEffect(() => {
    if (!open) return;
    const onKey = (e) => e.key === "Escape" && onCancel?.();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onCancel]);

  const isError = phase === VoicePhase.ERROR;
  // The orb tracks input level while listening; while speaking it just
  // breathes, so the user can tell who has the floor.
  const scale = phase === VoicePhase.LISTENING ? 1 + level * 0.45 : 1;

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          role="dialog"
          aria-modal="false"
          aria-label={t("voiceChat.label", "Voice chat")}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          /* Absolute, not fixed: this fills the conversation column only,
             so the sidebar and header stay usable during a call. z-30
             sits UNDER the composer dock (z-40) — that layering, not a
             hardcoded bottom gap, is what keeps the ✕ reachable however
             tall the composer gets. */
          className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-8 bg-canvas/95 px-6 backdrop-blur-sm"
        >
          <span role="status" aria-live="polite" className="text-sm font-medium text-muted">
            {isError
              ? t("voiceChat.stopped", "Voice chat stopped")
              : STATUS[phase]
                ? tm(t, STATUS[phase])
                : t("voiceChat.label", "Voice chat")}
          </span>

          {isError ? (
            <div className="flex flex-col items-center gap-4 text-center">
              <TriangleAlert className="h-8 w-8 text-danger" />
              <p className="text-sm text-ink">{error}</p>
              <button
                type="button"
                onClick={() => {
                  dismissError();
                  onRetry?.();
                }}
                className="rounded-full bg-accent px-4 py-2 text-sm font-medium text-on-accent transition hover:bg-accent-hover"
              >
                {t("voiceChat.retry", "Try Again")}
              </button>
            </div>
          ) : (
            <>
              <motion.div
                animate={{ scale }}
                transition={{ type: "spring", stiffness: 260, damping: 20 }}
                className="relative grid h-40 w-40 place-items-center rounded-full bg-accent/15"
              >
                <span
                  aria-hidden
                  className={`pointer-events-none absolute inset-0 rounded-full bg-accent/20 ${
                    phase === VoicePhase.SPEAKING ? "animate-ping" : ""
                  }`}
                />
                {phase === VoicePhase.TRANSCRIBING || phase === VoicePhase.THINKING ? (
                  <Loader2 className="relative h-9 w-9 animate-spin text-accent" />
                ) : (
                  <Mic className="relative h-9 w-9 text-accent" />
                )}
              </motion.div>

              {/* Recent turns — enough to follow along, not a full log */}
              <div className="flex min-h-[6rem] w-full max-w-md flex-col gap-2 overflow-y-auto text-center">
                {turns.slice(-3).map((turn, i) => (
                  <p
                    key={`${turn.role}-${i}`}
                    className={
                      turn.role === "user"
                        ? "text-sm text-muted"
                        : "text-base leading-relaxed text-ink"
                    }
                  >
                    {turn.text}
                  </p>
                ))}
              </div>

              <span className="text-xs text-muted">
                {t("voiceChat.hint", "Speak at any time to interrupt. Select ✕ to end.")}
              </span>
            </>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
