/**
 * Agentic Chat videos still rendering, kept on the leave warning's list
 * until they end (lib/generation/active-generations.js).
 * ------------------------------------------------------------------
 * The agent's run ends once it has PROPOSED a video; the video itself is
 * made after the reader presses Generate on the card
 * (components/agentic-v2/cards/video-proposal-card.jsx), which creates the
 * job and follows its progress. Nothing reported that rendering, so Log
 * out and tab close / reload did not ask while a video was being made
 * (user's brief, 2026-12-14). The run tracker (background-runs.js) cannot
 * see it: the run is already over.
 *
 * So the card hands each video it starts or picks back up to this module,
 * which reports it as a "video" generation for the whole tab. While the
 * card is on screen it is the card that follows the job (it ends the
 * report when it sees the end); once the card unmounts (another page,
 * another chat) or stops watching, this module takes over and asks the
 * job's status every few seconds until it has ended — the same hand-over
 * background-runs.js does for runs. So there is never a second poller
 * beside the card's own.
 *
 * Read-only. It never creates, retries, cancels or pays for anything; the
 * status read is the same one the card uses. A failed read just ends the
 * tracking after a few tries — a missed warning is the worst case, never
 * a stuck one.
 */

import { setGeneration } from "@/lib/generation/active-generations";

export const VIDEO_TRACK_POLL_MS = 5000;
/** Consecutive failed reads before giving up (signed out, job gone, offline). */
export const MAX_VIDEO_STATUS_ERRORS = 3;
/** A video still rendering after this is left alone (the same ceiling the other trackers use). */
export const MAX_VIDEO_TRACK_MS = 30 * 60_000;

/** Statuses that mean the video has ended, either way (the card's DONE + FAILED). */
const ENDED = new Set(["completed", "succeeded", "failed", "error", "cancelled", "canceled", "expired", "refused"]);

export const isEndedVideoStatus = (status) => ENDED.has(status);

/** videoId -> { stop(), release() } */
const tracked = new Map();

const reportId = (videoId) => `agentic-video:${videoId}`;

/**
 * Report `videoId` as a rendering video until its status says it ended.
 * Idempotent per video.
 *
 * @param {string} videoId
 * @param {(videoId: string) => Promise<{status?: string, video_id?: string}>} status the card's status read
 * @param {{watched?: boolean, intervalMs?: number, now?: () => number, setTimer?: Function, clearTimer?: Function}} [opts]
 *   watched: the card is following the job itself, so nothing is polled
 *   here until releaseAgenticVideo(); the rest are test seams
 */
export function trackAgenticVideo(videoId, status, opts = {}) {
  if (typeof videoId !== "string" || !videoId || typeof status !== "function" || tracked.has(videoId)) return;
  const { watched = false, intervalMs = VIDEO_TRACK_POLL_MS, now = () => Date.now(), setTimer = setTimeout, clearTimer = clearTimeout } = opts;
  const started = now();
  /* A failed render retried on the next model comes back under a new id: follow it, under the same report. */
  let current = videoId;
  let errors = 0;
  let timer = null;
  let stopped = false;

  const stop = () => {
    if (stopped) return;
    stopped = true;
    if (timer !== null) clearTimer(timer);
    tracked.delete(videoId);
    setGeneration(reportId(videoId), null);
  };

  const check = async () => {
    timer = null;
    if (stopped) return;
    if (now() - started > MAX_VIDEO_TRACK_MS) return stop();
    try {
      const st = await status(current);
      if (stopped) return;
      errors = 0;
      if (typeof st?.video_id === "string" && st.video_id) current = st.video_id;
      if (isEndedVideoStatus(st?.status)) return stop();
    } catch (err) {
      if (stopped) return;
      if (err?.status === 404) return stop(); // the job is gone
      errors += 1;
      if (errors >= MAX_VIDEO_STATUS_ERRORS) return stop();
    }
    timer = setTimer(check, intervalMs);
  };

  const release = () => {
    if (stopped || timer !== null) return;
    timer = setTimer(check, intervalMs);
  };

  tracked.set(videoId, { stop, release });
  setGeneration(reportId(videoId), "video");
  if (!watched) release();
}

/** The card stopped following this video (unmounted, or gave up watching): keep asking from here until it ends. */
export function releaseAgenticVideo(videoId) {
  tracked.get(videoId)?.release();
}

/** The card saw it end (done, failed, gone): clear the report now rather than at the next check. */
export function endAgenticVideo(videoId) {
  tracked.get(videoId)?.stop();
}

/** Is this video being tracked? */
export function isAgenticVideoTracked(videoId) {
  return tracked.has(videoId);
}

/** Stop tracking every video (tests). Clears their reports. */
export function stopAgenticVideos() {
  for (const { stop } of [...tracked.values()]) stop();
}
