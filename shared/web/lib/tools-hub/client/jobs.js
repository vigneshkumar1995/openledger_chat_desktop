import { JobStatusSchema } from "../contract";
import { jobUrl } from "./request";

/** Waits between polls; the last value repeats. */
export const JOB_DELAYS_MS = Object.freeze([2000, 3000, 5000, 8000, 10000]);
export const JOB_MAX_MS = 20 * 60_000;

const FINAL = new Set(["done", "failed"]);
const RETRYABLE = new Set([408, 425, 429]);

/** A timer that resolves early when `signal` aborts, leaving nothing pending. */
export function abortableSleep(ms, signal) {
  return new Promise((resolve) => {
    const timer = setTimeout(finish, ms);
    function finish() {
      clearTimeout(timer);
      signal?.removeEventListener?.("abort", finish);
      resolve();
    }
    signal?.addEventListener?.("abort", finish, { once: true });
  });
}

const failed = (code, message) => ({ status: "failed", error: { code, message } });

async function fetchStatus(doFetch, id, signal) {
  const res = await doFetch(jobUrl(id), { credentials: "include", signal });
  if (res.ok) {
    const parsed = JobStatusSchema.safeParse(await res.json().catch(() => null));
    return parsed.success ? parsed.data : null;
  }
  if (res.status >= 500 || RETRYABLE.has(res.status)) return null;
  const body = await res.json().catch(() => null);
  return failed(typeof body?.error?.code === "string" ? body.error.code : "upstream_failed", body?.error?.message ?? "");
}

/**
 * Polls GET /api/tools/jobs/{id} with backoff until the job is done or
 * failed, the signal aborts, or JOB_MAX_MS passes. Network errors and 5xx
 * answers are retried. Every status seen goes to `onStatus`.
 * @returns {Promise<object|null>} the final JobStatus, or null when aborted
 */
export async function pollJob(id, { fetch: doFetch, signal, onStatus, sleep = abortableSleep, delays = JOB_DELAYS_MS, maxMs = JOB_MAX_MS, now = Date.now }) {
  const startedAt = now();
  for (let attempt = 0; ; attempt += 1) {
    await sleep(delays[Math.min(attempt, delays.length - 1)], signal);
    if (signal?.aborted) return null;
    let status = null;
    try {
      status = await fetchStatus(doFetch, id, signal);
    } catch {
      if (signal?.aborted) return null;
    }
    if (status) {
      onStatus?.(status);
      if (FINAL.has(status.status)) return status;
    }
    if (now() - startedAt >= maxMs) {
      const timedOut = failed("timeout", "");
      onStatus?.(timedOut);
      return timedOut;
    }
  }
}
