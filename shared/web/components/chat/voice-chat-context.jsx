/**
 * Voice Chat provider — owns the session so the composer can reflect it.
 * ------------------------------------------------------------------
 * The composer's primary action button has to know whether a voice chat
 * is starting or running (to show ✕ instead of Send / Voice Chat), and
 * the overlay has to render the same session. Neither can own it, so it
 * lives here and both read from here.
 *
 * PERFORMANCE, and the reason this file is shaped the way it is: the
 * session's input `level` updates continuously while listening. It is
 * deliberately kept OUT of the context value — the provider hands it
 * straight to the overlay instead. If it went through context, every
 * consumer (i.e. the composer, on every thread render) would re-render
 * dozens of times a second. The context value changes only when `phase`
 * or `open` changes.
 */

"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useSearchParams } from "next/navigation";
import { useAui } from "@assistant-ui/react";
import { VOICE_CHAT_ENABLED, VoicePhase, useVoiceSession } from "@/lib/chat/voice-session";
import { sessionMarker } from "@/lib/auth/cookies";
import { openLoginModal } from "@/lib/auth/login-modal";
import { VoiceChatOverlay } from "./voice-chat-overlay";

/** A run that never finishes must not strand the voice loop forever. */
const REPLY_TIMEOUT_MS = 120_000;

/** Used when the composer renders outside a provider — voice simply off. */
const NO_VOICE = {
  isActive: false,
  phase: VoicePhase.IDLE,
  start: () => {},
  cancel: () => {},
};

const VoiceChatContext = createContext(NO_VOICE);

export function useVoiceChat() {
  return useContext(VoiceChatContext);
}

/** Join an assistant message's text parts; ignore images/files/tools. */
function messageText(message) {
  if (!message || message.role !== "assistant") return "";
  return (message.content || [])
    .filter((part) => part?.type === "text" && part.text)
    .map((part) => part.text)
    .join(" ")
    .trim();
}

export function VoiceChatProvider({ children }) {
  /**
   * ⚠️ THE CLIENT IS KEPT, NOT JUST THE THREAD SCOPE. Waiting for a
   * reply below needs subscribe(), which lives on the client — a scope
   * cannot have one ("subscribe" is a reserved scope name in
   * @assistant-ui/store). Reading it off `thread` returned undefined
   * and the guarded call quietly did nothing, so the wait fell through
   * to its timeout on every spoken turn.
   */
  const aui = useAui();
  const thread = aui.thread;
  const [open, setOpen] = useState(false);

  /**
   * Send a spoken turn through the normal thread runtime and resolve with
   * the assistant's reply text so it can be read aloud. Going through the
   * runtime is what makes voice turns ordinary messages — they stream,
   * persist and reappear in history exactly like typed ones.
   *
   * The runtime has no "await this run" API, so we watch its state.
   */
  const sendAndAwaitReply = useCallback(
    (text) =>
      new Promise((resolve) => {
        let settled = false;
        const before = thread.getState().messages.length;

        const finish = (value) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          unsubscribe?.();
          resolve(value);
        };

        const timer = setTimeout(() => finish(""), REPLY_TIMEOUT_MS);

        const unsubscribe = aui.subscribe(() => {
          const state = thread.getState();
          if (state.isRunning) return;
          if (state.messages.length <= before) return;
          // The reply is ready only when the run has stopped AND the last
          // message is the assistant's. Right after append the state
          // ticks with isRunning false and the optimistic USER message
          // last — resolving there would return an empty reply.
          const last = state.messages[state.messages.length - 1];
          if (last?.role !== "assistant") return;
          finish(messageText(last));
        });

        try {
          // String form, same as the landing-page auto-send — it is the
          // shape this runtime is already exercised with.
          thread.append(text);
        } catch {
          finish("");
        }
      }),
    [aui, thread],
  );

  const voice = useVoiceSession({ onUtterance: sendAndAwaitReply });
  const { start, stop, phase } = voice;

  /* Voice runs on our Deepgram key, so /api/speak and /api/transcribe are
     signed-in only: a guest is asked to sign in instead of opening a call
     that would fail. */
  const startVoice = useCallback(() => {
    if (!sessionMarker()) {
      openLoginModal();
      return;
    }
    setOpen(true);
    start();
  }, [start]);

  /** Cancel the voice flow: stop recording, release the mic, leave. */
  const cancelVoice = useCallback(() => {
    setOpen(false);
    stop();
  }, [stop]);

  /**
   * `/chat?voice=1` from the home Voice Chat card: open the call as soon
   * as the thread is ready.
   *
   * A guest following the link gets the sign-in prompt (startVoice).
   *
   * The mic opens without a user gesture here; getUserMedia does not
   * require one, and a previously denied permission surfaces the normal
   * "Microphone access was blocked" error rather than failing silently.
   */
  const searchParams = useSearchParams();
  const autoStarted = useRef(false);
  /* eslint-disable react-hooks/set-state-in-effect -- startVoice sets
     `open`; this must run on mount to enter the call, and the ref makes
     it fire exactly once. */
  useEffect(() => {
    if (autoStarted.current) return;
    // The flag is checked HERE too, not just on the button and the card:
    // ?voice=1 is a URL, and a disabled UI does not disable a link
    // someone already has.
    if (!VOICE_CHAT_ENABLED) return;
    if (searchParams.get("voice") !== "1") return;
    autoStarted.current = true;
    startVoice();
  }, [searchParams, startVoice]);
  /* eslint-enable react-hooks/set-state-in-effect */

  const value = useMemo(
    () => ({
      // `open` covers the moment between the tap and the mic opening, so
      // the composer shows ✕ while the session is still being created.
      isActive: open || phase !== VoicePhase.IDLE,
      phase,
      start: startVoice,
      cancel: cancelVoice,
    }),
    [open, phase, startVoice, cancelVoice],
  );

  return (
    <VoiceChatContext.Provider value={value}>
      {/* Positioning context for the overlay. It is deliberately here and
          not around the whole page: the overlay covers the conversation
          column only, leaving the sidebar and header usable during a
          call. The overlay stays a child of this provider (rather than of
          the thread) so `level` never has to travel through context. */}
      <div className="relative h-full">
        {children}
        <VoiceChatOverlay
          open={open}
          voice={voice}
          onCancel={cancelVoice}
          onRetry={start}
        />
      </div>
    </VoiceChatContext.Provider>
  );
}
