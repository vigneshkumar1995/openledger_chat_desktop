"use client";

/**
 * Browser recording → 16 kHz mono WAV.
 * ------------------------------------------------------------------
 * ⚠️ THIS IS NOT HOUSEKEEPING. `parakeet-asr` TRANSCRIBES WEBM WRONG.
 * Measured against the live gateway on 2026-11-07, same clip, same
 * words ("The quick brown fox jumps over the lazy dog."):
 *
 *   parakeet, webm/opus as recorded   → "The good brown folks jumps
 *                                        over the movie long."  (3/3 runs)
 *   parakeet, 16 kHz mono WAV         → correct                 (2/2 runs)
 *   whisper-large-v3, either          → correct
 *
 * It is deterministic, not noise, and it is silent: the reader gets a
 * fluent sentence that is simply not what they said.
 *
 * ⚠️ AND THE DAMAGE IS THE CONTAINER, NOT THE COMPRESSION, WHICH IS
 * WHAT MAKES IT FIXABLE HERE. Taking the SAME opus bytes and rewrapping
 * them as 16 kHz mono WAV transcribed perfectly. Nothing is recovered
 * by recording differently — every browser MediaRecorder produces
 * WebM/Opus (Chrome, Firefox) or MP4/AAC (Safari) and none offers WAV —
 * so the conversion has to happen after recording, which is here.
 *
 * 16 kHz mono is also what these models want: it is ~32 KB/s, so the
 * route's 25 MB ceiling is about thirteen minutes of speech.
 */

/** What the transcription endpoints are happiest with. */
export const TARGET_SAMPLE_RATE = 16000;

/**
 * Decode whatever the recorder produced, downmix to mono and resample.
 *
 * OfflineAudioContext does the resampling: rendering a buffer through a
 * context constructed at the target rate is the platform's own
 * resampler, and it beats anything hand-rolled here.
 */
async function decodeToMono16k(arrayBuffer) {
  const Ctx = window.AudioContext || window.webkitAudioContext;
  const Offline = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  if (!Ctx || !Offline) return null;

  /* A plain context just to decode; its own rate does not matter. */
  const decoder = new Ctx();
  let decoded;
  try {
    /* Some Safari versions only support the callback form. */
    decoded = await new Promise((resolve, reject) => {
      const maybe = decoder.decodeAudioData(arrayBuffer, resolve, reject);
      if (maybe && typeof maybe.then === "function") maybe.then(resolve, reject);
    });
  } finally {
    /* Not awaited: closing is cleanup, and a failure to close must not
       lose a recording the reader is waiting on. */
    decoder.close?.();
  }
  if (!decoded || !decoded.length) return null;

  const frames = Math.max(
    1,
    Math.ceil((decoded.duration || decoded.length / decoded.sampleRate) * TARGET_SAMPLE_RATE),
  );
  const offline = new Offline(1, frames, TARGET_SAMPLE_RATE);
  const source = offline.createBufferSource();
  source.buffer = decoded;
  source.connect(offline.destination);
  source.start(0);
  const rendered = await offline.startRendering();
  return rendered.getChannelData(0);
}

/** PCM float samples → a RIFF/WAVE file, 16-bit little-endian. */
function encodeWav(samples, sampleRate) {
  const bytesPerSample = 2;
  const blockAlign = bytesPerSample; // mono
  const dataBytes = samples.length * bytesPerSample;
  const buffer = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buffer);

  const ascii = (offset, text) => {
    for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i));
  };

  ascii(0, "RIFF");
  view.setUint32(4, 36 + dataBytes, true);
  ascii(8, "WAVE");
  ascii(12, "fmt ");
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true); // byte rate
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 8 * bytesPerSample, true);
  ascii(36, "data");
  view.setUint32(40, dataBytes, true);

  let offset = 44;
  for (let i = 0; i < samples.length; i++) {
    /* Clamped before scaling: decoded audio can exceed ±1 and wrapping
       a loud peak round to the opposite sign is audible as a click. */
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    offset += bytesPerSample;
  }
  return new Blob([buffer], { type: "audio/wav" });
}

/**
 * A recorded clip, as a WAV file the transcription models read correctly.
 *
 * ⚠️ FALLS BACK TO THE ORIGINAL RATHER THAN FAILING. If the browser
 * cannot decode its own recording — an exotic codec, a context the OS
 * refused, a zero-length blob — sending the WebM is still right for
 * whisper, which handles it perfectly. Losing the reader's recording to
 * protect a transcript quality issue on one of two models would be a
 * worse trade than making that transcript.
 *
 * @param {Blob} blob            what MediaRecorder produced
 * @param {string} [name]        the name to give the file
 * @returns {Promise<File>}
 */
export async function recordingToWavFile(blob, name = "recording") {
  const base = String(name || "recording").replace(/\.[^.]+$/, "") || "recording";
  const fallbackExt = (blob?.type || "audio/webm").split("/")[1]?.split(";")[0] || "webm";

  try {
    const samples = await decodeToMono16k(await blob.arrayBuffer());
    if (!samples) throw new Error("no audio decoded");
    const wav = encodeWav(samples, TARGET_SAMPLE_RATE);
    return new File([wav], `${base}.wav`, { type: "audio/wav" });
  } catch (err) {
    console.warn(
      "[chat] Could not convert the recording to WAV; sending it as recorded.",
      err,
    );
    return new File([blob], `${base}.${fallbackExt}`, {
      type: blob?.type || "audio/webm",
    });
  }
}
