/**
 * Quick Chat's dictation adapters. Desktop: assistant-ui's
 * WebSpeechDictationAdapter, unchanged, plus a report of speech activity for the wave meter on phones
 * and tablets (see lib/chat/speech-activity.js for why the meter cannot
 * open its own microphone there).
 *
 * The words still go exactly where they went: the session's results are
 * only listened to here, never altered. Phones and tablets:
 * createContinuousDictationAdapter (below), which also survives the
 * browser ending its own speech sessions.
 *
 * A wrapper, not a subclass: `class extends WebSpeechDictationAdapter` at
 * module load would throw wherever the adapter is absent (an older
 * assistant-ui, a test's module mock), taking the whole chat with it.
 */

import { composerSpeechActivity } from "./speech-activity";
import { startContinuousRecognition } from "./continuous-recognition";

/**
 * @template {{listen: () => any}} A
 * @param {A} adapter a WebSpeechDictationAdapter
 * @param {ReturnType<import("./speech-activity").createSpeechActivity>} [activity] tests only
 * @returns {A} the same adapter, its listen() now also reporting activity
 */
export function withSpeechActivity(adapter, activity = composerSpeechActivity) {
  const listen = adapter.listen.bind(adapter);
  adapter.listen = () => {
    activity.reset();
    const session = listen();
    session.onSpeechStart?.(() => activity.heard());
    session.onSpeech?.((result) => {
      if (result?.transcript) activity.heard();
    });
    return session;
  };
  return adapter;
}

/** How long Stop waits for the recogniser's last words before giving up on them (assistant-ui's own figure). */
export const STOP_TIMEOUT_MS = 5_000;

/**
 * Quick Chat's dictation on phones and tablets: the same DictationAdapter
 * contract as WebSpeechDictationAdapter (listen() -> session with status,
 * stop, cancel, onSpeech, onSpeechStart, onSpeechEnd), but one session
 * survives the browser ending its own speech sessions: see
 * lib/chat/continuous-recognition.js. assistant-ui still writes the words
 * into the box; desktop keeps WebSpeechDictationAdapter.
 *
 * @param {{lang?: string, activity?: object, Recogniser?: new () => any}} [options] Recogniser: tests only
 */
export function createContinuousDictationAdapter({ lang, activity = composerSpeechActivity, Recogniser } = {}) {
  return {
    disableInputDuringDictation: true,
    listen() {
      const Rec = Recogniser || (typeof window !== "undefined" && (window.SpeechRecognition || window.webkitSpeechRecognition));
      if (!Rec) throw new Error("SpeechRecognition is not supported in this browser.");
      const speech = new Set();
      const speechStart = new Set();
      const speechEnd = new Set();
      const emit = (set, value) => {
        for (const cb of [...set]) {
          try {
            cb(value);
          } catch (error) {
            console.error("Dictation listener threw:", error);
          }
        }
      };
      const subscribe = (set) => (cb) => {
        set.add(cb);
        return () => set.delete(cb);
      };

      let spoken = "";
      let shownInterim = false;
      let resolveEnded;
      const ended = new Promise((resolve) => (resolveEnded = resolve));
      const session = {
        status: { type: "starting" },
        stop: () => {
          control?.stop();
          let timer;
          const timeout = new Promise((resolve) => {
            timer = setTimeout(() => {
              control?.abort();
              markEnded("cancelled");
              resolve();
            }, STOP_TIMEOUT_MS);
          });
          return Promise.race([ended, timeout]).finally(() => clearTimeout(timer));
        },
        cancel: () => {
          control?.abort();
          markEnded("cancelled");
        },
        onSpeech: subscribe(speech),
        onSpeechStart: subscribe(speechStart),
        onSpeechEnd: subscribe(speechEnd),
      };
      function markEnded(reason) {
        if (session.status.type === "ended") return;
        session.status = { type: "ended", reason };
        activity.reset();
        if (spoken) emit(speechEnd, { transcript: spoken });
        spoken = "";
        resolveEnded();
      }

      activity.reset();
      const control = startContinuousRecognition({
        Recogniser: Rec,
        lang: lang || (typeof navigator !== "undefined" && navigator.language) || "en-US",
        keepAlive: true,
        activity,
        onFinal: (text) => {
          spoken = spoken ? `${spoken} ${text}` : text;
          shownInterim = false;
          emit(speech, { transcript: text, isFinal: true });
        },
        onInterim: (text) => {
          // Like WebSpeechDictationAdapter: an empty interim only to clear one that was shown.
          if (!text && !shownInterim) return;
          shownInterim = Boolean(text);
          emit(speech, { transcript: text, isFinal: false });
        },
        onError: (code) => console.error("Dictation error:", code),
        onEnd: (error) => markEnded(error ? "error" : "stopped"),
      });
      if (session.status.type !== "ended") session.status = { type: "running" };
      return session;
    },
  };
}
