/**
 * Speech activity for the dictation wave meter on phones and tablets.
 * ------------------------------------------------------------------
 * ⚠️ ONE MICROPHONE CAPTURE ON MOBILE. The tracker's level meter
 * (lib/chat/use-mic-level.js) reads loudness from a second getUserMedia
 * capture, next to the browser's SpeechRecognition. Desktop browsers share
 * the microphone between the two. Android Chrome and iOS Safari do not:
 * the capture opened last gets the audio, and the meter always opens last
 * (it mounts once recording has started). So the waves moved and the
 * recogniser heard silence: no words ever reached the box (2026-12-17).
 *
 * On those devices the meter opens nothing while the recogniser listens.
 * Its bars follow what the recogniser itself reports instead: sound heard
 * (soundstart/soundend) and words recognised (speechstart, each result).
 * Same tracker, same bars; they rise while the user talks and settle to
 * dots when they stop, without tracking exact loudness. Desktop is
 * unchanged: it never takes this path.
 */

/** How long one "words recognised" signal keeps the bars talking. */
export const HEARD_HOLD_MS = 700;

/**
 * True on phones and tablets, where a second microphone capture starves
 * SpeechRecognition. iPadOS reports itself as a Mac ("Macintosh"), so a
 * Mac user agent with a touch screen counts as a tablet.
 */
export function avoidsSecondCapture(nav = typeof navigator !== "undefined" ? navigator : null) {
  if (!nav) return false;
  if (nav.userAgentData?.mobile === true) return true;
  const ua = String(nav.userAgent || "");
  if (/Android|iPhone|iPad|iPod/i.test(ua)) return true;
  return /Macintosh/i.test(ua) && Number(nav.maxTouchPoints) > 1;
}

/** A mutable record of what the recogniser last reported; read by the meter every tick. */
export function createSpeechActivity() {
  return {
    heardAt: 0,
    sound: false,
    /** Words recognised (or speech started): the bars talk for HEARD_HOLD_MS. */
    heard() {
      this.heardAt = Date.now();
    },
    /** Sound present / gone (soundstart / soundend). */
    setSound(on) {
      this.sound = Boolean(on);
    },
    /** A new session, or the old one over: quiet. */
    reset() {
      this.heardAt = 0;
      this.sound = false;
    },
  };
}

/** Quick Chat's composer (assistant-ui dictation): one per tab, as only one composer dictates at a time. */
export const composerSpeechActivity = createSpeechActivity();

/** A repeatable 0..1 jitter for `tick`, so the bars vary like a voice does. */
function jitter(tick) {
  const x = Math.sin(tick * 12.9898) * 43758.5453;
  return x - Math.floor(x);
}

/**
 * The bar for this tick: tall and varied while words are being
 * recognised, low while there is only sound, 0 (the meter draws a dot)
 * when quiet.
 */
export function activityLevel(activity, tick, now = Date.now()) {
  if (activity?.heardAt && now - activity.heardAt < HEARD_HOLD_MS) return 0.3 + 0.6 * jitter(tick);
  if (activity?.sound) return 0.12 + 0.2 * jitter(tick);
  return 0;
}
