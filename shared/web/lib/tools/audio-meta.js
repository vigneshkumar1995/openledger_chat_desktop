/**
 * Reading real facts off a real audio file.
 * ------------------------------------------------------------------
 * ⚠️ THIS FILE EXISTS BECAUSE EVERY DURATION IN TOOLS WAS INVENTED.
 * An upload showed "0:42" whatever you uploaded; a microphone recording
 * showed the wall-clock seconds the timer had counted; an audio result
 * card showed "0:32 / 1:45", a playback POSITION, used as a length. The
 * browser will tell us the real number — nothing here needs a backend.
 */

/**
 * Seconds as `m:ss`.
 *
 * ⚠️ RETURNS NULL RATHER THAN A ZERO. An unknown length must render as
 * nothing, not as "0:00", which reads as a silent file. Callers are
 * expected to omit the element when this is null.
 *
 * @param {number|null|undefined} secs
 * @returns {string|null}
 */
export function formatDuration(secs) {
  if (typeof secs !== "number" || !Number.isFinite(secs) || secs < 0) return null;
  const total = Math.round(secs);
  const mins = Math.floor(total / 60);
  const rem = total % 60;
  return `${mins}:${rem.toString().padStart(2, "0")}`;
}

/** Give up waiting for metadata after this long. */
const PROBE_TIMEOUT_MS = 4000;

/**
 * Ask the browser how long an audio file is.
 *
 * Loads metadata only (`preload="metadata"`), so nothing is downloaded
 * beyond the header. Resolves `null` on anything that is not a usable
 * number — see the three ways that happens below, each of which was
 * previously answered with a made-up string.
 *
 * @param {string|null|undefined} url  blob:, data: or http(s). "#" is not one.
 * @returns {Promise<number|null>} duration in seconds, or null if unknowable
 */
export function probeAudioDuration(url) {
  /* No source, or the placeholder a fabricated recording leaves behind.
     Either way there is nothing to measure. */
  if (!url || url === "#") return Promise.resolve(null);
  if (typeof window === "undefined" || typeof Audio === "undefined") {
    return Promise.resolve(null);
  }

  return new Promise((resolve) => {
    const audio = new Audio();
    let done = false;

    const finish = (value) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      audio.removeEventListener("loadedmetadata", onMeta);
      audio.removeEventListener("error", onError);
      /* Release the decoder; without this the element lingers holding
         the blob open, which keeps revoked URLs alive. */
      audio.src = "";
      resolve(value);
    };

    const onMeta = () => {
      /**
       * ⚠️ `duration` IS OFTEN `Infinity` FOR A FRESH MediaRecorder BLOB.
       * Chrome and Firefox write WebM without a duration in the header,
       * so a just-recorded clip reports Infinity until it has been
       * seeked to the end. We do not do that dance here: `null` lets the
       * caller fall back to the seconds it actually counted while
       * recording, which is a real measurement rather than a guess.
       */
      finish(Number.isFinite(audio.duration) ? audio.duration : null);
    };
    const onError = () => finish(null);

    const timer = setTimeout(() => finish(null), PROBE_TIMEOUT_MS);
    audio.addEventListener("loadedmetadata", onMeta);
    audio.addEventListener("error", onError);
    audio.preload = "metadata";
    audio.src = url;
  });
}
