/**
 * Following a Classic Chat video job from the browser.
 * ------------------------------------------------------------------
 * /api/chat starts the job and ends its stream with a `data-video-job`
 * part ({videoId, model, status}); the render itself runs on the gateway
 * whether or not the tab stays open. followVideoJob polls
 * GET /api/video/status until the job finishes, and the result plays
 * from /api/video?id=… like any restored video.
 *
 * Pure (fetch and sleep are injectable), so the server route can import
 * the part name and the tests can drive the loop without timers.
 */

import { VIDEO_REF_PART } from "./video-ref";

/** The stream part the route writes, as the AI SDK names it. */
export const VIDEO_JOB_PART = "data-video-job";
/** The same part as assistant-ui names it (the `data-` prefix dropped). */
export const VIDEO_JOB_PART_NAME = "video-job";

export const VIDEO_POLL_MS = 8_000;
/** Failed status reads in a row before the browser stops asking (≈ 2 minutes at 8 s). */
export const MAX_STATUS_FAILURES = 15;

export const VIDEO_UNAVAILABLE_MESSAGE = "This video is no longer available.";
export const VIDEO_STATUS_LOST_MESSAGE =
  "We couldn't check on this video. It may still finish, so reload the page in a few minutes to look again.";

const VIDEO_ID_RE = /^video_[A-Za-z0-9_=+/-]{1,2048}$/;

export const isVideoJobId = (id) => typeof id === "string" && VIDEO_ID_RE.test(id);

/** `safe` (an AI Tools video) makes /api/video ask the gateway for safe content, as the tool's own calls did. */
export const videoPlaybackUrl = (videoId, { safe = false } = {}) => `/api/video?id=${encodeURIComponent(videoId)}${safe ? "&safe=1" : ""}`;

export function videoStatusUrl(videoId, model) {
  const params = new URLSearchParams({ id: videoId });
  if (typeof model === "string" && model) params.set("model", model);
  return `/api/video/status?${params}`;
}

/** The `data-video-job` part of a UIMessage, or null. */
export function videoJobOf(message) {
  const part = (message?.parts || []).find((p) => p?.type === VIDEO_JOB_PART);
  return isVideoJobId(part?.data?.videoId) ? part.data : null;
}

const finishedJobs = new Set();
const finishListeners = new Set();

/** Seen to finish in this tab: its turn is saved as a plain video from now on. */
export function markVideoJobFinished(videoId) {
  if (!isVideoJobId(videoId) || finishedJobs.has(videoId)) return;
  finishedJobs.add(videoId);
  finishListeners.forEach((l) => l());
}

/** A finished job changes nothing in the thread, so the save listens for it here. */
export function subscribeVideoJobsFinished(listener) {
  finishListeners.add(listener);
  return () => finishListeners.delete(listener);
}

/**
 * How a runtime turn's video is stored. While its job may still be
 * rendering it is flagged `pending` (with the model, for the status
 * check), so a reload follows the job instead of playing an unfinished file.
 * @param {string} videoId
 * @param {{videoId?: string, model?: string} | null | undefined} job the turn's video-job part data
 */
export function storedVideoItem(videoId, job) {
  if (!isVideoJobId(videoId) || job?.videoId !== videoId || finishedJobs.has(videoId)) return { kind: "video", videoId };
  return { kind: "video", videoId, pending: true, ...(typeof job.model === "string" && job.model ? { model: job.model } : {}) };
}

/** The UI message parts a stored video restores as: the followed job while pending, else the player. */
export function restoredVideoParts(item) {
  if (item?.pending === true && isVideoJobId(item.videoId) && !finishedJobs.has(item.videoId)) {
    return [
      { type: VIDEO_JOB_PART, data: { videoId: item.videoId, ...(item.model ? { model: item.model } : {}), status: "queued" } },
      { type: `data-${VIDEO_REF_PART}`, data: { videoId: item.videoId } },
    ];
  }
  return [{ type: "file", mediaType: "video/mp4", url: videoPlaybackUrl(item.videoId) }];
}

function abortableSleep(ms, signal) {
  return new Promise((resolve) => {
    if (signal?.aborted) return resolve();
    const timer = setTimeout(done, ms);
    function done() {
      clearTimeout(timer);
      signal?.removeEventListener?.("abort", done);
      resolve();
    }
    signal?.addEventListener?.("abort", done, { once: true });
  });
}

/**
 * Poll until the job ends. `onUpdate({status, progress})` hears every
 * in-flight read. Never throws.
 * `reason` says why it failed: the job itself failed ("failed"), it is gone
 * ("unavailable"), or it could no longer be checked on ("lost", it may still finish).
 * @returns {Promise<{status: "completed"} | {status: "failed", reason: "failed"|"unavailable"|"lost", error: string, code?: string} | {status: "cancelled"}>}
 */
export async function followVideoJob({
  videoId,
  model,
  signal,
  onUpdate,
  immediate = false,
  fetchImpl = (...args) => fetch(...args),
  sleep = abortableSleep,
  intervalMs = VIDEO_POLL_MS,
  maxFailures = MAX_STATUS_FAILURES,
}) {
  let failures = 0;
  let first = true;
  for (;;) {
    if (!(first && immediate)) await sleep(intervalMs, signal);
    first = false;
    if (signal?.aborted) return { status: "cancelled" };
    let res = null;
    try {
      res = await fetchImpl(videoStatusUrl(videoId, model), { signal, cache: "no-store", credentials: "same-origin" });
    } catch {
      if (signal?.aborted) return { status: "cancelled" };
    }
    const body = res ? await res.json().catch(() => null) : null;
    if (res?.ok && body?.status === "completed") return { status: "completed" };
    if (res?.ok && body?.status === "failed") {
      /* `code` is the status route's providerErrorCode; it is what lets the job card offer another model. */
      const code = typeof body.code === "string" && body.code ? body.code : null;
      return { status: "failed", reason: "failed", error: body.error || "The video could not be made.", ...(code ? { code } : {}) };
    }
    if (res?.status === 404) return { status: "failed", reason: "unavailable", error: VIDEO_UNAVAILABLE_MESSAGE };
    if (res?.ok && body) {
      failures = 0;
      onUpdate?.({ status: body.status === "queued" ? "queued" : "in_progress", progress: Number.isFinite(body.progress) ? body.progress : null });
      continue;
    }
    failures += 1;
    if (failures >= maxFailures) return { status: "failed", reason: "lost", error: VIDEO_STATUS_LOST_MESSAGE };
  }
}
