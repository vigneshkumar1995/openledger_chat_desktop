"use client";

import { asMb, dataUrlBytes, exceedsBudget } from "@/lib/payload-budget";
import { resizeImageFile } from "@/lib/image-resize";

/**
 * Reuse the media the assistant just produced.
 * ------------------------------------------------------------------
 * An image-to-image or video-to-video model needs a source. When the
 * reader has just generated one in this conversation, asking them to
 * download it and attach it again is busywork — the file is already on
 * screen.
 *
 * ⚠️ THE LATEST ASSISTANT TURN ONLY, AND THAT IS A RULE, NOT A
 * SHORTCUT. Scanning backwards for "the most recent image anywhere"
 * would quietly reach into an older part of the conversation and feed
 * a picture the reader had moved on from — days of thread, and no
 * indication which one was taken. If the last reply is text, or is the
 * wrong medium, the alert asks for a file instead.
 *
 * ⚠️ AN UPLOAD ALWAYS WINS. This is consulted only when the composer
 * has nothing attached; an explicit choice outranks an inference.
 */

/** Which media type a model's source must be. */
const PREFIX = { image: "image/", video: "video/" };

/**
 * The reusable media on the last assistant message, or null.
 *
 * @param {Array<object>} messages  the thread's messages, oldest first
 * @param {"image"|"video"} kind    what the selected model takes
 * @returns {{url: string, mediaType: string}|null}
 */
export function latestResponseMedia(messages, kind) {
  const prefix = PREFIX[kind];
  if (!prefix || !Array.isArray(messages) || messages.length === 0) return null;

  /* The last ASSISTANT message, not the last message: the reader's own
     prompt is usually last by the time this is asked. */
  let last = null;
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    if (messages[i]?.role === "assistant") {
      last = messages[i];
      break;
    }
    /* A user turn between here and the assistant's is fine — it is the
       prompt being typed. Anything else and we have gone too far back. */
  }
  if (!last) return null;

  /**
   * ⚠️ TWO MESSAGE SHAPES, AND READING ONLY ONE OF THEM MEANT THIS
   * NEVER WORKED ON THE THREAD. Reported 2026-11-23: a picture was
   * plainly on screen, the reader selected an image-to-image model, and
   * the composer answered "This model requires an input image".
   *
   *            container          type field      payload
   *   thread   message.content    part.mimeType   part.data
   *   job      message.parts      part.mediaType  part.url
   *
   * The thread shape is assistant-ui's and is what
   * lib/chat/media-parts.js — the reader the action row and the image
   * viewer both use — addresses. The job shape is the AI SDK's, which
   * is what components/chat/pending-media-jobs.jsx reads. This function
   * was written against the job shape alone, so against a real thread
   * turn all THREE field names were wrong and it returned null every
   * time. Measured: mediaPartsOfMessage found the picture on the same
   * turn where this found nothing.
   *
   * The feature therefore only ever worked while the generation was
   * still a live job in this session's memory — which is why it failed
   * after a reload or in a conversation opened from history.
   *
   * ⚠️ ITS OWN TESTS DID NOT CATCH IT because every fixture was built in
   * the job shape. Each case below is now asserted in BOTH.
   */
  const parts = Array.isArray(last.content)
    ? last.content
    : Array.isArray(last.parts)
      ? last.parts
      : [];
  /* Last match within the turn: a multi-image generation delivers
     several file parts and the newest is the one on screen last. */
  for (let i = parts.length - 1; i >= 0; i -= 1) {
    const part = parts[i];
    if (part?.type !== "file") continue;
    const raw = part.url || part.data;
    const mediaType = String(part.mimeType || part.mediaType || part.contentType || "");
    if (typeof raw !== "string" || !raw) continue;
    if (!mediaType.startsWith(prefix)) continue;
    /**
     * ⚠️ A STORED PART MAY CARRY BARE BASE64, NOT A URL. The same
     * normalisation mediaPartsOfMessage performs, and for the same
     * reason: handing `iVBORw0KGgo…` to reusableMediaPart as if it were
     * a URL would fetch a relative path and fail silently.
     */
    const url =
      raw.startsWith("data:") || raw.startsWith("/") || raw.startsWith("http")
        ? raw
        : `data:${mediaType};base64,${raw}`;
    return { url, mediaType };
  }
  return null;
}

/**
 * Turn that media into the `data:` part a media job carries.
 *
 * ⚠️ A GENERATED VIDEO IS A URL, NOT BYTES. An image arrives as
 * `data:image/...;base64,...` and needs nothing; a video arrives as
 * `/api/media/<id>`, which the route cannot read as a reference — so it
 * is fetched here, from the same origin that served it, and encoded.
 *
 * ⚠️ THAT URL EXPIRES (an hour, per the route that mints it). A failed
 * fetch returns null and the caller falls back to asking for an upload,
 * which is the honest outcome: the clip the reader can see may no
 * longer be fetchable.
 *
 * @returns {Promise<{type:"file",mediaType:string,url:string,filename:string}|null>}
 */
export async function reusableMediaPart(media) {
  if (!media?.url) return null;

  if (media.url.startsWith("data:")) {
    const match = /^data:([^;,]+);base64,/.exec(media.url);
    if (!match) return null;
    const mediaType = match[1];
    /**
     * ⚠️ A GENERATED IMAGE GETS THE SAME BUDGET TREATMENT AS AN UPLOAD,
     * AND IT USED TO GET NONE. This path handed the model's own output
     * straight back as the next request's source, at whatever size it
     * came out — while an uploaded picture went through
     * resizeImageFile(). A 4K generation reused as a source was
     * therefore the ONE image path with no size discipline at all,
     * which is exactly where "Payload Too Large" turned up.
     *
     * A video is left alone: nothing in the browser can re-encode one,
     * and the server-side guard refuses an over-budget clip with a
     * sentence instead.
     */
    if (mediaType.startsWith("image/")) {
      const shrunk = await shrinkDataUrl(media.url, mediaType);
      if (shrunk) return shrunk;
    }
    return {
      type: "file",
      mediaType,
      url: media.url,
      filename: mediaType.startsWith("video/") ? "source.mp4" : "reference.png",
    };
  }

  try {
    const res = await fetch(media.url);
    if (!res.ok) return null;
    const blob = await res.blob();
    const mediaType = blob.type || media.mediaType || "application/octet-stream";
    const url = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(reader.error || new Error("read failed"));
      reader.onload = () => resolve(String(reader.result || ""));
      reader.readAsDataURL(blob);
    });
    if (!url.startsWith("data:")) return null;
    if (mediaType.startsWith("image/")) {
      const shrunk = await shrinkDataUrl(url, mediaType);
      if (shrunk) return shrunk;
    }
    return {
      type: "file",
      mediaType,
      url,
      filename: mediaType.startsWith("video/") ? "source.mp4" : "reference.png",
    };
  } catch {
    /* Expired, offline, or blocked — the caller asks for an upload. */
    return null;
  }
}

/**
 * Of the two stores, the one holding the LATEST response.
 *
 * ⚠️ TWO STORES ANSWER THE SAME QUESTION, AND ONLY ONE OF THEM IS
 * RIGHT AT A TIME. A generation lives in the media-job store and never
 * enters `thread.messages` until its conversation is reloaded; a text
 * reply only ever lives in the thread. So "the latest response" is
 * whichever of the two happened last, and the comparison cannot be
 * skipped: generate a picture, ask a text model a question, then select
 * an image-to-image model, and the job store still holds that picture
 * even though the newest reply is prose. Reusing it there would feed a
 * source the reader had moved on from — the very thing
 * `latestResponseMedia` refuses to do within the thread.
 *
 * `threadAt` is the newest ASSISTANT turn's stamp (lib/chat/turn-stamps
 * — the same number the renderer places jobs between, so screen order
 * and this decision cannot disagree). A thread with nothing stamped
 * yet leaves the job as the only dated thing present, which is what
 * TrailingJobs assumes too.
 *
 * @param {{url:string,mediaType:string}|null} threadMedia  from the thread
 * @param {number} threadAt    newest assistant turn's stamp, 0 if none
 * @param {{url:string,mediaType:string,at:number}|null} jobMedia
 * @returns {{url:string,mediaType:string}|null}
 */
export function laterResponseMedia(threadMedia, threadAt, jobMedia) {
  if (!jobMedia) return threadMedia || null;
  if (!Number.isFinite(threadAt) || threadAt <= 0) return jobMedia;
  const jobAt = Number.isFinite(jobMedia.at) ? jobMedia.at : 0;
  /* A tie goes to the job: a finished generation is stamped when it
     completes, a thread turn when it is first seen, and the two clocks
     are close enough that an equal pair means the generation is the
     thing on screen. */
  return jobAt >= threadAt ? jobMedia : threadMedia || null;
}

/**
 * Bring a `data:` image inside the request budget, or leave it be.
 *
 * Returns null when nothing had to change, so the caller keeps the
 * original URL rather than paying for a needless round trip through a
 * canvas. Any failure also returns null: the original still goes, and
 * the server-side guard is what refuses it if it really is too big.
 */
async function shrinkDataUrl(url, mediaType) {
  /* ⚠️ SIZED FROM THE STRING, BEFORE ANY FETCH. An image that already
     fits — which is nearly all of them — must cost nothing to check;
     fetching one's own data URL to read `blob.size` decoded the whole
     picture on every single send. */
  if (!exceedsBudget(dataUrlBytes(url))) return null;

  try {
    const res = await fetch(url);
    const blob = await res.blob();

    const file = new File([blob], "reference.png", {
      type: blob.type || mediaType,
    });
    const smaller = await resizeImageFile(file);
    if (!smaller || smaller === file || smaller.size >= blob.size) return null;

    const encoded = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(reader.error || new Error("read failed"));
      reader.onload = () => resolve(String(reader.result || ""));
      reader.readAsDataURL(smaller);
    });
    if (!encoded.startsWith("data:")) return null;

    console.info(
      `[reuse] shrank the reused image from ${asMb(blob.size)} to ${asMb(smaller.size)} to fit the request budget`,
    );
    return {
      type: "file",
      mediaType: smaller.type || mediaType,
      url: encoded,
      filename: "reference.png",
    };
  } catch {
    return null;
  }
}
