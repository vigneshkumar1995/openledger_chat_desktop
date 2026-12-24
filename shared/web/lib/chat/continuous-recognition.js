/**
 * One dictation, however many browser speech sessions it takes.
 * ------------------------------------------------------------------
 * ⚠️ PHONES END THE SESSION BY THEMSELVES (2026-12-17). Android Chrome
 * ignores `continuous`: it ends a session after a pause or a fixed time
 * (often as a "no-speech" error), and iOS Safari can simply stop
 * delivering results without ending at all. Treating that end as "the
 * user is done" stopped dictation after ~20-25 s and dropped the words
 * still being recognised at that moment, the tail of fast speech.
 *
 * With `keepAlive` (phones and tablets, see speech-activity.js) this
 * keeps ONE dictation alive across sessions:
 *   - a session that ends before Stop is replaced at once, and "no-speech"
 *     counts as such an end, not a failure;
 *   - the words still in progress at that moment are kept (sent as final,
 *     once) instead of being dropped;
 *   - a session that hears nothing at all for STALL_MS is replaced (the
 *     iOS silent stall); when the user is just quiet that costs nothing;
 *   - IDLE_STOP_MS without any words ends the dictation, so a forgotten
 *     microphone does not stay open; the words stay, as after Stop;
 *   - sessions that end straight away again and again (QUICK_END_MS,
 *     MAX_QUICK_ENDS) end the dictation rather than spin.
 * Real failures (refused, no microphone, blocked service, ...) still end
 * it at once, exactly as before.
 *
 * Without `keepAlive` (desktop) it is the single session it always was:
 * the first end or error ends the dictation; words still in progress at
 * an end are not kept.
 *
 * Handlers are the recogniser's `on*` properties, as before (callers and
 * tests rely on them).
 */

/** No sound and no words for this long while listening: the session is replaced. */
export const STALL_MS = 6_000;
/** No words for this long: the dictation ends by itself. */
export const IDLE_STOP_MS = 60_000;
/** How often the two checks above run. */
export const WATCH_MS = 1_000;
/** A session that ends this soon after starting, having heard nothing, counts as a quick end. */
export const QUICK_END_MS = 1_000;
/** This many quick ends in a row end the dictation. */
export const MAX_QUICK_ENDS = 3;

/** Errors that only mean "this session is over": restarted when keeping alive. */
const SESSION_OVER = new Set(["no-speech"]);

/**
 * @param {{
 *   Recogniser: new () => any,
 *   lang: string,
 *   keepAlive?: boolean,
 *   onFinal?: (text: string) => void,
 *   onInterim?: (text: string) => void,
 *   activity?: {heard: () => void, setSound: (on: boolean) => void, reset: () => void},
 *   onError?: (code: string) => void,
 *   onEnd?: (error?: string) => void,
 * }} options
 *   onEnd: the dictation is over, by Stop, by itself or by a failure
 *   (once), with the failure's code if there was one; onError: then
 *   called with that code (never "aborted"), after onEnd so a caller's
 *   fallback finds the recognition already gone
 * @returns {{stop: () => void, abort: () => void}} stop: finish (the
 *   recogniser delivers what it has); abort: drop everything, no callbacks
 * @throws what the first session's constructor or start() throws
 */
export function startContinuousRecognition({ Recogniser, lang, keepAlive = false, onFinal, onInterim, activity, onError, onEnd }) {
  let rec = null;
  let interim = "";
  let stopping = false;
  let over = false;
  let watch = null;
  let quickEnds = 0;
  let startedAt = 0;
  let heardThisSession = false;
  let lastEventAt = Date.now();
  let lastWordsAt = Date.now();

  const setInterim = (text) => {
    interim = text;
    onInterim?.(text);
  };

  const detach = (r) => {
    if (!r) return;
    r.onresult = r.onerror = r.onend = r.onsoundstart = r.onsoundend = r.onspeechstart = r.onaudiostart = null;
  };

  const finish = (error) => {
    if (over) return;
    over = true;
    clearInterval(watch);
    detach(rec);
    rec = null;
    activity?.reset();
    setInterim("");
    onEnd?.(error);
  };

  /** Keep the words still in progress before a session is replaced (once: the next session starts clean). */
  const keepInterim = () => {
    const text = interim.trim();
    setInterim("");
    if (text) onFinal?.(text);
  };

  function open() {
    const r = new Recogniser();
    r.continuous = true;
    r.interimResults = true;
    r.lang = lang;
    const seen = () => {
      if (rec !== r) return false;
      lastEventAt = Date.now();
      heardThisSession = true;
      return true;
    };
    r.onaudiostart = () => {
      if (rec === r) lastEventAt = Date.now();
    };
    r.onsoundstart = () => seen() && activity?.setSound(true);
    r.onsoundend = () => rec === r && activity?.setSound(false);
    r.onspeechstart = () => seen() && activity?.heard();
    r.onresult = (event) => {
      if (!seen()) return;
      activity?.heard();
      let next = "";
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const result = event.results[i];
        const text = String(result[0]?.transcript || "").trim();
        if (!result.isFinal) {
          if (text) next = next ? `${next} ${text}` : text;
          continue;
        }
        if (text) {
          lastWordsAt = Date.now();
          onFinal?.(text);
        }
      }
      if (next) lastWordsAt = Date.now();
      setInterim(next);
    };
    r.onerror = (event) => {
      if (rec !== r) return;
      const code = event?.error;
      if (keepAlive && !stopping && SESSION_OVER.has(code)) return; // its end replaces it
      finish(code && code !== "aborted" ? code : undefined);
      // Our own aborts never get here (replaced sessions are detached first);
      // an "aborted" that does (e.g. iOS interrupting the audio) ends the
      // dictation quietly, as it always did.
      if (code && code !== "aborted") onError?.(code);
    };
    r.onend = () => {
      if (rec !== r) return;
      if (!keepAlive || stopping) return finish();
      const quick = !heardThisSession && Date.now() - startedAt < QUICK_END_MS;
      quickEnds = quick ? quickEnds + 1 : 0;
      if (quickEnds >= MAX_QUICK_ENDS) return finish();
      replace();
    };
    rec = r;
    startedAt = Date.now();
    heardThisSession = false;
    r.start();
  }

  /** A new session in place of the current one, keeping the words in progress. */
  function replace() {
    const old = rec;
    rec = null;
    detach(old);
    try {
      old?.abort?.();
    } catch {
      /* already over */
    }
    keepInterim();
    activity?.reset();
    try {
      open();
    } catch {
      rec = null;
      finish();
    }
  }

  open(); // throws to the caller, as a single session always did

  if (keepAlive) {
    watch = setInterval(() => {
      if (over || stopping || !rec) return;
      const now = Date.now();
      if (now - lastWordsAt >= IDLE_STOP_MS) return controller.stop();
      if (now - lastEventAt >= STALL_MS) {
        lastEventAt = now;
        replace();
      }
    }, WATCH_MS);
  }

  const controller = {
    stop() {
      if (over) return;
      stopping = true;
      clearInterval(watch);
      if (!rec) return finish();
      try {
        rec.stop();
      } catch {
        finish();
      }
    },
    abort() {
      if (over) return;
      over = true;
      clearInterval(watch);
      const r = rec;
      rec = null;
      detach(r);
      try {
        if (typeof r?.abort === "function") r.abort();
        else r?.stop();
      } catch {
        /* nothing to stop */
      }
    },
  };
  return controller;
}
