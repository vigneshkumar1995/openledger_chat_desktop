/**
 * Agentic Chat runs the reader walked away from, kept on the leave
 * warning's list until they end (lib/generation/active-generations.js).
 * ------------------------------------------------------------------
 * An Agentic run lives on the harness, not in this tab: leaving the chat
 * disposes its controller, which only STOPS LISTENING (thread-controller
 * dispose()), and opening the chat again picks the run back up (load →
 * resume). So in-app navigation loses nothing and is never held.
 *
 * ⚠️ BUT THE SCREEN'S REPORT DIED WITH THE SCREEN. useReportGeneration
 * clears itself on unmount, so after leaving a chat mid-answer a tab close
 * or Log out was warned about nothing (user's brief, 2026-12-11: those
 * must keep asking while a generation is in progress). This module takes
 * the report over: it asks the run's status every few seconds, and clears
 * the report once the run is no longer working.
 *
 * Read-only. It never cancels, resumes or renders anything, and a failed
 * status read just ends the tracking — a missed warning is the worst case,
 * never a stuck one.
 */

import { setGeneration } from "@/lib/generation/active-generations";

export const BACKGROUND_POLL_MS = 5000;
/** Consecutive failed reads before giving up (signed out, run gone, offline). */
export const MAX_STATUS_ERRORS = 3;
/** A run still "working" after this is left alone (the same ceiling media jobs use). */
export const MAX_TRACK_MS = 30 * 60_000;

/**
 * Harness statuses that mean "still producing". Anything else — finished,
 * cancelled, error, awaiting an approval the reader must give — ends it.
 */
const WORKING = new Set(["queued", "pending", "starting", "running", "active", "processing"]);

export const isWorkingStatus = (status) => WORKING.has(status);

/** runId -> stop() */
const tracked = new Map();

const reportId = (runId) => `agentic-run:${runId}`;

/**
 * Keep reporting `runId` until the harness says it stopped working.
 * Idempotent per run.
 *
 * @param {{status: (runId: string, hv?: string) => Promise<{status?: string}>}} client
 * @param {{runId: string, hv?: string, kind?: string}} run
 * @param {{intervalMs?: number, now?: () => number, setTimer?: Function, clearTimer?: Function}} [opts] test seams
 */
export function trackBackgroundRun(client, { runId, hv, kind = "text" } = {}, opts = {}) {
  if (!runId || typeof client?.status !== "function" || tracked.has(runId)) return;
  const { intervalMs = BACKGROUND_POLL_MS, now = () => Date.now(), setTimer = setTimeout, clearTimer = clearTimeout } = opts;
  const started = now();
  let errors = 0;
  let timer = null;
  let stopped = false;

  const stop = () => {
    if (stopped) return;
    stopped = true;
    if (timer !== null) clearTimer(timer);
    tracked.delete(runId);
    setGeneration(reportId(runId), null);
  };

  const check = async () => {
    timer = null;
    if (stopped) return;
    if (now() - started > MAX_TRACK_MS) return stop();
    try {
      const meta = await client.status(runId, hv);
      if (stopped) return;
      errors = 0;
      if (!isWorkingStatus(meta?.status)) return stop();
    } catch {
      if (stopped) return;
      errors += 1;
      if (errors >= MAX_STATUS_ERRORS) return stop();
    }
    timer = setTimer(check, intervalMs);
  };

  tracked.set(runId, stop);
  setGeneration(reportId(runId), kind);
  timer = setTimer(check, intervalMs);
}

/** Is this run being tracked in the background? */
export function isTrackedInBackground(runId) {
  return tracked.has(runId);
}

/** Stop tracking every run (sign-out, tests). Clears their reports. */
export function stopBackgroundRuns() {
  for (const stop of [...tracked.values()]) stop();
}
