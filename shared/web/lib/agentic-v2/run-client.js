/**
 * Browser client for detached v2 runs, through the BFF (app/api/agentic/v2).
 * ------------------------------------------------------------------
 *   create   POST /runs                     → {run_id, events_url, thread_id, …}
 *   stream   GET  events_url?after=<seq>    NDJSON, live until a terminal event
 *   cancel   POST /runs/:id/cancel
 *   approve  POST /runs/:id/approvals/:aid  → the continuation run {run_id, events_url}
 *
 * The run lives on the harness, not in this tab, so the stream can drop
 * and come back: after a network blip, a stalled proxy (no line for 45 s,
 * while the harness heartbeats every 15 s), or a reload (`resume`). Each
 * reconnect asks for `after=<last applied seq>`, and lines at or below that
 * seq are dropped, so text is never duplicated. Backoff is exponential,
 * 0.5 s → 8 s, and resets whenever a line arrives.
 */

import { ProtocolError, isTerminal, parseEvent } from "./protocol";
import { readLines } from "./ndjson";
import { friendlyError } from "./friendly-error";

export const API_BASE = process.env.NEXT_PUBLIC_AGENTIC_V2_API_BASE || "/api/agentic/v2";

export const BACKOFF_MIN_MS = 500;
export const BACKOFF_MAX_MS = 8000;
export const HEARTBEAT_TIMEOUT_MS = 45_000;
export const MAX_FAILED_ATTEMPTS = 8;

export class RunApiError extends Error {
  constructor(status, body) {
    // Never "request failed (502)" or a bare server code: the screen shows this.
    super(friendlyError({ status, code: body?.code || null, message: body?.message || "" }));
    this.name = "RunApiError";
    this.status = status;
    this.code = body?.code || null;
    this.body = body || null;
  }
}

const TERMINAL_TYPES = new Set(["RUN_FINISHED", "RUN_ERROR", "RUN_CANCELLED"]);

/** A terminal event that failed validation, retried without its optional extras; null if still bad. */
export function recoverTerminal(line) {
  let raw;
  try {
    raw = JSON.parse(line);
  } catch {
    return null;
  }
  if (!raw || typeof raw !== "object" || !TERMINAL_TYPES.has(raw.type)) return null;
  const { sources: _s, remaining: _r, ...rest } = raw;
  try {
    return parseEvent(JSON.stringify(rest));
  } catch {
    return null;
  }
}

/** Statuses where reconnecting can't help. */
const FATAL_STATUSES = new Set([400, 401, 402, 403, 404, 410]);

export function withAfter(url, after) {
  const sep = url.includes("?") ? "&" : "?";
  return `${url}${sep}after=${encodeURIComponent(after)}`;
}

/** `sleep(ms)` that ends early (resolving) when `signal` aborts; no timer or listener is left behind. */
export function abortableSleep(sleep, ms, signal) {
  if (!signal) return sleep(ms);
  if (signal.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      signal.removeEventListener?.("abort", done);
      resolve();
    };
    signal.addEventListener?.("abort", done, { once: true });
    Promise.resolve(sleep(ms)).then(done, done);
  });
}

/** A caller's callback must never break the stream loop (a throw there left the run on "Reconnecting…"). */
function safeCall(fn, arg, what) {
  try {
    fn(arg);
  } catch (err) {
    console.warn(`[agentic-v2] ${what} failed:`, err?.message || err);
  }
}

async function jsonOrNull(res) {
  try {
    return await res.json();
  } catch {
    return null;
  }
}

/**
 * @param {object} [opts]
 * @param {typeof fetch} [opts.fetch]
 * @param {string} [opts.base]
 * @param {() => Record<string,string>} [opts.headers] extra headers per request
 *   (the session token header for clients that drop cookies)
 * @param {(ms:number) => Promise<void>} [opts.sleep]
 * @param {number} [opts.heartbeatMs]
 */
/** A timer that is cleared when `signal` aborts (so an abort during backoff leaves nothing pending). */
function defaultSleep(ms, signal) {
  return new Promise((resolve) => {
    const timer = setTimeout(done, ms);
    function done() {
      clearTimeout(timer);
      signal?.removeEventListener?.("abort", done);
      resolve();
    }
    signal?.addEventListener?.("abort", done, { once: true });
  });
}

const DEFAULT_ALLOWANCE_SLOT = { at: 0, promise: null };

export function createRunClient(opts = {}) {
  const doFetch = opts.fetch || ((...a) => globalThis.fetch(...a));
  const base = opts.base ?? API_BASE;
  const extraHeaders = opts.headers || (() => ({}));
  const sleep = opts.sleep || ((ms, signal) => defaultSleep(ms, signal));
  const heartbeatMs = opts.heartbeatMs ?? HEARTBEAT_TIMEOUT_MS;
  // Shared by the app's default clients only (an injected fetch gets its own).
  const allowanceSlot = opts.fetch ? { at: 0, promise: null } : DEFAULT_ALLOWANCE_SLOT;

  async function post(path, body) {
    const res = await doFetch(`${base}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...extraHeaders() },
      body: JSON.stringify(body || {}),
      credentials: "include",
    });
    const data = await jsonOrNull(res);
    if (!res.ok) throw new RunApiError(res.status, data);
    return data;
  }

  async function put(path, body) {
    const res = await doFetch(`${base}${path}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", ...extraHeaders() },
      body: JSON.stringify(body || {}),
      credentials: "include",
    });
    const data = await jsonOrNull(res);
    if (!res.ok) throw new RunApiError(res.status, data);
    return data;
  }

  async function get(path) {
    const res = await doFetch(`${base}${path}`, { headers: extraHeaders(), credentials: "include" });
    const data = await jsonOrNull(res);
    if (!res.ok) throw new RunApiError(res.status, data);
    return data;
  }

  /**
   * Stream a run's events, reconnecting until a terminal event.
   *
   * @param {object} p
   * @param {string} p.eventsUrl  from create/approve (BFF-relative)
   * @param {number} [p.after]    last seq already applied
   * @param {(event:object) => void} p.onEvent
   * @param {(status:{state:string, attempt?:number, delayMs?:number, error?:any}) => void} [p.onStatus]
   * @param {AbortSignal} [p.signal]
   * @returns {Promise<{state:"terminal"|"aborted"|"lost"|"gone", lastSeq:number, error?:any}>}
   */
  async function stream({ eventsUrl, after = 0, onEvent, onStatus: onStatusIn = () => {}, signal }) {
    const onStatus = (st) => safeCall(onStatusIn, st, "onStatus");
    let lastSeq = after;
    let failures = 0;
    let delay = BACKOFF_MIN_MS;

    while (true) {
      if (signal?.aborted) return { state: "aborted", lastSeq };
      const attempt = new AbortController();
      const abortAttempt = () => attempt.abort();
      signal?.addEventListener?.("abort", abortAttempt, { once: true });
      let watchdog = null;
      const arm = () => {
        clearTimeout(watchdog);
        watchdog = setTimeout(() => attempt.abort(new Error("heartbeat timeout")), heartbeatMs);
      };

      let gotLine = false;
      let failure = null;
      try {
        onStatus({ state: lastSeq > 0 || failures > 0 ? "reconnecting" : "connecting", attempt: failures });
        const res = await doFetch(withAfter(eventsUrl, lastSeq), {
          headers: { Accept: "application/x-ndjson", "Last-Event-ID": String(lastSeq), ...extraHeaders() },
          credentials: "include",
          signal: attempt.signal,
        });
        if (!res.ok) {
          const body = await jsonOrNull(res);
          const err = new RunApiError(res.status, body);
          if (FATAL_STATUSES.has(res.status)) {
            onStatus({ state: "gone", error: err });
            return { state: "gone", lastSeq, error: err };
          }
          throw err;
        }
        onStatus({ state: "live" });
        arm();
        for await (const line of readLines(res.body, { signal: attempt.signal })) {
          arm();
          let event;
          try {
            event = parseEvent(line);
          } catch (err) {
            if (!(err instanceof ProtocolError)) throw err;
            // A run's last event must never be lost to one bad field (that
            // left the chat on "Reconnecting…" forever): retry it without the
            // optional extras (sources, remaining) so the answer still lands.
            event = recoverTerminal(line);
            if (!event) {
              console.warn("[agentic-v2] dropped a malformed event:", err.message);
              continue;
            }
          }
          if (!event) continue; // unknown type
          if (event.seq <= lastSeq) continue; // replay overlap
          // Only NEW events count as progress for the retry budget: a server that
          // replays old lines and hangs up (ignoring `after`) must still end as "lost".
          gotLine = true;
          lastSeq = event.seq;
          safeCall(onEvent, event, "onEvent");
          if (isTerminal(event)) {
            onStatus({ state: "done" });
            return { state: "terminal", lastSeq };
          }
        }
        failure = new Error("stream ended before the run did");
      } catch (err) {
        failure = err;
      } finally {
        clearTimeout(watchdog);
        signal?.removeEventListener?.("abort", abortAttempt);
      }

      if (signal?.aborted) return { state: "aborted", lastSeq };
      if (gotLine) {
        failures = 0;
        delay = BACKOFF_MIN_MS;
      }
      failures += 1;
      if (failures > MAX_FAILED_ATTEMPTS) {
        onStatus({ state: "lost", error: failure });
        return { state: "lost", lastSeq, error: failure };
      }
      onStatus({ state: "waiting", attempt: failures, delayMs: delay, error: failure });
      // Wait out the backoff, but stop at once when the caller aborts.
      await abortableSleep(opts.sleep ? sleep : (ms) => sleep(ms, signal), delay, signal);
      if (signal?.aborted) return { state: "aborted", lastSeq };
      delay = Math.min(delay * 2, BACKOFF_MAX_MS);
    }
  }

  return {
    /** Start a run. Body: {query, thread_id?, mode, lane?, engine?, attachments?, history?, memory?} */
    create: (body) => post("/runs", body),
    stream,
    /** Re-attach to a run after a reload or from another device. */
    resume: (runId, { eventsUrl, after = 0, ...rest } = {}) =>
      stream({ eventsUrl: eventsUrl || `${base}/runs/${encodeURIComponent(runId)}/events`, after, ...rest }),
    status: (runId, hv) => get(`/runs/${encodeURIComponent(runId)}${hv ? `?hv=${encodeURIComponent(hv)}` : ""}`),
    cancel: (runId, hv) => post(`/runs/${encodeURIComponent(runId)}/cancel${hv ? `?hv=${encodeURIComponent(hv)}` : ""}`),
    /** `edits` (F25): {prompt?, seconds?, aspect?} changed before approving; 409 price_changed carries the new cost_usd. */
    /** `expectedCostUsd` confirms the price shown after a price_changed (null = no price). */
    decide: (runId, approvalId, decision, hv, { edits, expectedCostUsd } = {}) =>
      post(`/runs/${encodeURIComponent(runId)}/approvals/${encodeURIComponent(approvalId)}${hv ? `?hv=${encodeURIComponent(hv)}` : ""}`, {
        decision,
        ...(edits && Object.keys(edits).length ? { edits } : {}),
        ...(decision === "approved" && expectedCostUsd !== undefined ? { expected_cost_usd: expectedCostUsd } : {}),
      }),
    /** F25: {approval_usd} — steps under it run without asking. */
    preferences: () => get("/preferences"),
    setPreferences: (prefs) => put("/preferences", prefs),
    /** How the user reacted to a generated image: like | dislike | download | regenerate | clear. */
    imageFeedback: (assetId, event) => post(`/assets/${encodeURIComponent(assetId)}/feedback`, { event }),
    /** F27: {plan, images:{used,limit}, videos, chats, resets_at}. */
    allowance: () => {
      // Two mounts in a row (dev double effects, the lazy route) share one request made within 2 s.
      if (allowanceSlot.promise && Date.now() - allowanceSlot.at < 2_000) return allowanceSlot.promise;
      const promise = get("/allowance");
      allowanceSlot.at = Date.now();
      allowanceSlot.promise = promise;
      promise.catch(() => {
        if (allowanceSlot.promise === promise) allowanceSlot.promise = null;
      });
      return promise;
    },
    createVideo: (body) => post("/video", body),
    /** F18: ≤ 4 follow-up questions for a finished run. */
    followups: (runId, { hv, question } = {}) => post("/followups", { run_id: runId, hv, question }),
    /** G1/G2: a document or deck with fresh download URLs (Studio signed). */
    getDocument: (id) => get(`/documents/${encodeURIComponent(id)}`),
    /** F21: the draft rewritten as a clearer prompt. */
    optimizePrompt: (text, { lane } = {}) => post("/prompt/optimize", { text, lane }),
  };
}
