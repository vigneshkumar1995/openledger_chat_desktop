/**
 * Running a media job from the browser (R1 M9, plan §3.2): quote first,
 * price card when the quote needs approval, then the job, then poll until
 * it finishes. Used by the studio pages and the job card. No React here;
 * components/agentic-v2/media/use-media-runner.js wraps it.
 */

import { FINAL_JOB_STATUSES } from "./media";
import { tx } from "@/lib/i18n/translate";

export const JOB_POLL_MS = 2500;
export const MAX_JOB_POLL_ERRORS = 6;
const MAX_BACKOFF_MS = 30_000;
/** A job still running after this is left to finish in the background (it lands in the library). */
export const MAX_JOB_POLL_MS = 30 * 60_000;

export const isFinalJob = (job) => Boolean(job && FINAL_JOB_STATUSES.has(job.status));

/**
 * Quote an op. → {quote, needsApproval}. Throws the API error (plain words).
 * @param {{mediaQuote:Function}} api
 */
export async function quoteMedia(api, op, input) {
  const quote = await api.mediaQuote(op, input);
  if (!quote?.quote_id) throw Object.assign(new Error(tx("agents:lib.mediaRunner.quoteUnavailable", "Could not work out the price. Try again.")), { code: "quote_unavailable" });
  return { quote, needsApproval: quote.needs_approval === true };
}

/** Start a quoted job. → job. */
export async function startQuoted(api, quote) {
  const job = await api.createMediaJob({ quote_id: quote.quote_id });
  if (!job?.id) throw Object.assign(new Error(tx("agents:lib.mediaRunner.jobFailed", "It could not be started. Try again.")), { code: "job_failed" });
  return job;
}

/**
 * Poll a job until it is final, calling onUpdate(job) on every change.
 * Resolves with the last job seen (final, or the last one when polling gave
 * up: too many errors, too long, or stopped). `isStopped()` ends it early
 * (the component unmounted). `sleep` is injectable for tests.
 */
export async function pollJob(api, job, { onUpdate = () => {}, isStopped = () => false, intervalMs = JOB_POLL_MS, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), now = () => Date.now() } = {}) {
  let current = job;
  let errors = 0;
  const started = now();
  while (!isFinalJob(current)) {
    const delay = errors ? Math.min(intervalMs * 2 ** errors, MAX_BACKOFF_MS) : intervalMs;
    await sleep(delay);
    if (isStopped()) return current;
    if (now() - started > MAX_JOB_POLL_MS) return current;
    try {
      const next = await api.getMediaJob(current.id);
      errors = 0;
      if (next && (next.status !== current.status || next.progress !== current.progress || next.asset_id !== current.asset_id)) {
        current = { ...current, ...next };
        if (!isStopped()) onUpdate(current);
      }
    } catch (err) {
      if (err?.status === 404) {
        current = { ...current, status: "failed", error_code: "gone" };
        if (!isStopped()) onUpdate(current);
        return current;
      }
      errors += 1;
      if (errors >= MAX_JOB_POLL_ERRORS) return current;
    }
  }
  return current;
}
