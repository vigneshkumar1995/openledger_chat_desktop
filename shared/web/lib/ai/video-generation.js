/**
 * Video generation — server-only, multi-provider.
 * ------------------------------------------------------------------
 * Talks to LiteLLM's UNIFIED video route on the OpenLedger gateway, which
 * dispatches by model name and therefore reaches every registered
 * provider (OpenAI Sora, RunwayML, OpenRouter…):
 *
 *   1. POST {base}/videos              → create job
 *   2. GET  {base}/videos/{id}         → poll
 *   3. GET  {base}/videos/{id}/content → download bytes
 *
 * `base` is GATEWAY_VIDEOS_API_URL (env: OPENLEDGER_VIDEO_API_PATH,
 * default `/v1`). The legacy `/openai/v1` passthrough only accepts
 * OpenAI's own models — see lib/ai/gateway.js.
 *
 * Two gateway quirks this module defends against (both observed live):
 *   - GET /videos/{id}/content returns **HTTP 200 with a JSON error body**
 *     when the job is missing. A naive `res.ok` check would store that
 *     JSON as video bytes, so we validate Content-Type instead.
 *   - GET /videos/{id} returns 500 (not 404) for an unknown id.
 */

import { GATEWAY_VIDEOS_API_URL, gatewayApiKey } from "./gateway";
import { sessionHeaders, readChatQuotaHeaders } from "./providers";

/**
 * How often to ask the gateway how the job is going.
 *
 * ⚠️ PACING, NOT A LIMIT — which is why it survived when the timeouts
 * around it did not. Nothing here gives up after N seconds any more; this
 * only decides how often we ask. Lowering it hammers the gateway for no
 * benefit; raising it makes the progress bar coarser.
 */
const POLL_INTERVAL_MS = Number(process.env.VIDEO_POLL_INTERVAL_MS) || 8_000;

/** Abortable sleep — resolves early (and rejects) if the caller aborts. */
function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new Error("Video generation was canceled."));
    const timer = setTimeout(() => {
      signal?.removeEventListener?.("abort", onAbort);
      resolve();
    }, ms);
    function onAbort() {
      clearTimeout(timer);
      reject(new Error("Video generation was canceled."));
    }
    signal?.addEventListener?.("abort", onAbort, { once: true });
  });
}

/** Caller's signal (if any) combined with a per-request timeout. */
/**
 * The caller's abort signal, unchanged.
 *
 * ⚠️ THIS USED TO ADD A DEADLINE AND NO LONGER DOES. Every gateway call
 * carried an AbortSignal.timeout, and the poll loop carried a total
 * budget, so a slow model was killed by US rather than by the provider.
 * Timeouts now belong to the backend; the only thing that still stops a
 * job from here is the client actually going away, which is what this
 * signal carries.
 */
function requestSignal(signal) {
  return signal;
}

/**
 * Pull a human message out of a gateway error payload.
 *
 * LiteLLM nests hard: `{error:{message}}` where `message` is often itself
 * a JSON string containing another `{error:{message}}`, and may carry a
 * multi-kilobyte Python traceback. Unwrap, then keep only the first line.
 */
function extractErrorMessage(data, fallback) {
  let message =
    data?.error?.message ?? data?.detail ?? data?.message ?? null;

  // Unwrap up to two levels of JSON-encoded error strings.
  for (let i = 0; i < 2 && typeof message === "string"; i++) {
    const trimmed = message.trim();
    if (!trimmed.startsWith("{")) break;
    try {
      const inner = JSON.parse(trimmed);
      const next = inner?.error?.message ?? inner?.message;
      if (!next) break;
      message = next;
    } catch {
      break;
    }
  }

  if (!message) return fallback;
  const text = typeof message === "string" ? message : JSON.stringify(message);
  // Drop the traceback the gateway leaks on 500s — the first line carries
  // the actual cause and the rest is server-side noise (and paths).
  return text.split("\n")[0].trim() || fallback;
}

/**
 * Map provider-configuration failures to something a user can act on.
 * Returns null when the error is not a configuration problem.
 *
 * Today this fires for the RunwayML direct models, which 500 until
 * RUNWAYML_API_SECRET is set on the gateway.
 */
/**
 * Statuses that are worth polling again, and everything else.
 *
 * ⚠️ RETRYING IS FOR "NOT YET", NOT FOR "NO". A 5xx is the gateway
 * having a moment — the comment on the poll loop records that the
 * unified route answers 500 (not 404) for an id it cannot map yet, and
 * that it can blip mid-job. A 4xx is an answer: the request is refused,
 * and asking again at eight-second intervals changes nothing except how
 * long the reader stares at a spinner.
 *
 * The three 4xx exceptions are the ones that mean "not yet" in spite of
 * their class: 408 request timeout, 425 too early, 429 rate limited.
 *
 * A thrown error with NO status is a network failure — fetch rejecting,
 * DNS, a dropped socket — and those are the most transient of all, so
 * the absence of a status retries.
 */
function isRetryablePollError(err) {
  const status = err?.status;
  if (typeof status !== "number") return true;
  if (status === 408 || status === 425 || status === 429) return true;
  return status >= 500;
}

/**
 * How many polls in a row may fail before the job is called off.
 *
 * ⚠️ THIS IS NOT THE TOTAL BUDGET THAT WAS DELIBERATELY REMOVED. That
 * one capped how long a generation could TAKE, and it failed slow models
 * that were working perfectly — see the note on the loop. This counts
 * only CONSECUTIVE FAILED polls and resets on every successful one, so a
 * healthy slow job never touches it: those polls return 200 with status
 * in_progress and never reach the catch at all.
 *
 * Ten at the 8s interval is about 80 seconds of a gateway that cannot
 * answer, which is long enough for a blip and short enough that nobody
 * waits out an outage.
 */
const MAX_CONSECUTIVE_POLL_FAILURES = 10;

export function describeConfigurationError(message, modelName) {
  if (typeof message !== "string") return null;
  if (
    /API key is required|API_SECRET|APIConnectionError|LLM Provider NOT provided|validate_environment/i.test(
      message,
    )
  ) {
    return (
      `${modelName} is listed by the gateway but is not configured yet — ` +
      "its provider credentials are missing on the server. " +
      "Pick another model, or ask an administrator to finish the gateway setup."
    );
  }
  return null;
}

function videoApi({ apiKey, conversationId, model, onChatQuota, platform }) {
  const base = GATEWAY_VIDEOS_API_URL;
  // The session header ties this generation to its conversation, exactly
  // as the chat and image paths do — see lib/ai/providers.js.
  const authHeader = {
    Authorization: `Bearer ${gatewayApiKey(apiKey, { allowFallback: false })}`,
    ...sessionHeaders(conversationId, undefined, platform),
  };

  const requestJson = async (path, { method = "GET", body, signal } = {}) => {
    const res = await fetch(`${base}${path}`, {
      method,
      headers: {
        ...authHeader,
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: requestSignal(signal),
    });

    const data = await res.json().catch(() => ({}));
    if (method === "POST" && path === "/videos") {
      const quota = readChatQuotaHeaders(res.headers);
      if (quota && onChatQuota) onChatQuota(quota);
    }
    if (!res.ok) {
      const raw = extractErrorMessage(data, `Video API error (${res.status})`);
      // Log the full payload server-side; never surface the traceback.
      console.error("[video-api] error", {
        method,
        url: `${base}${path}`,
        status: res.status,
      });
      const err = new Error(describeConfigurationError(raw, model) || raw);
      /**
       * ⚠️ THE STATUS RIDES WITH THE ERROR, AND WITHOUT IT THE POLL LOOP
       * COULD NOT TELL A REFUSAL FROM A BLIP. It caught every failure
       * and retried, so a permanent 400 — "Budget has been exceeded!" —
       * was polled every 8 seconds forever and the reader sat on "Please
       * wait while we create your content…" with nothing to read.
       * Reported 2026-11-20 with the retry visible in the console.
       */
      err.status = res.status;
      throw err;
    }
    return data;
  };

  return { base, authHeader, requestJson };
}

/**
 * Start a video job and return the gateway's job ({id, status, …}) at once.
 * The gateway bills at creation, and the job runs on whether or not anyone
 * waits for it: read it back with readVideoStatus, play it via /api/video.
 */
export async function createVideoJob({
  prompt,
  model = "sora-2",
  size = "1280x720",
  seconds = "4",
  apiKey,
  conversationId,
  referenceImage,
  signal,
  onChatQuota,
  platform,
}) {
  const { base, authHeader, requestJson } = videoApi({ apiKey, conversationId, model, onChatQuota, platform });
  /* ---------------- 1. create the job ---------------- */

  let job;
  if (referenceImage?.data) {
    /**
     * The source media goes up as multipart.
     *
     * ⚠️ IMAGE *OR* VIDEO. image-to-video sends a frame and
     * video-to-video sends a clip; both travel in `input_reference`
     * and the Blob already carries whatever media type the caller
     * resolved, so this block was format-agnostic apart from its
     * defaults. Those defaults assumed an image: a clip arriving
     * without a filename would have been announced as
     * "reference.png", and the comment on the audio path records that
     * some deployments sniff the container from the EXTENSION.
     */
    const isVideoSource = String(referenceImage.mediaType || "").startsWith("video/");
    const form = new FormData();
    form.append("model", model);
    form.append("prompt", prompt);
    form.append("seconds", String(seconds));
    form.append("size", size);
    form.append(
      "input_reference",
      new Blob([referenceImage.data], {
        type: referenceImage.mediaType || (isVideoSource ? "video/mp4" : "image/png"),
      }),
      referenceImage.filename || (isVideoSource ? "source.mp4" : "reference.png"),
    );

    const res = await fetch(`${base}/videos`, {
      method: "POST",
      headers: authHeader, // no Content-Type — fetch sets the boundary
      body: form,
      signal: requestSignal(signal),
    });
    const quota = readChatQuotaHeaders(res.headers);
    if (quota && onChatQuota) onChatQuota(quota);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const raw = extractErrorMessage(data, `Video API error (${res.status})`);
      console.error("[video-api] create (multipart) failed", {
        status: res.status,
        model,
      });
      throw new Error(describeConfigurationError(raw, model) || raw);
    }
    job = data;
  } else {
    job = await requestJson("/videos", {
      method: "POST",
      body: { prompt, model, size, seconds },
      signal,
    });
  }

  if (!job?.id) {
    throw new Error(
      extractErrorMessage(job, "The gateway did not return a video job id."),
    );
  }

  return job;
}

/**
 * One status read of a job: {status, progress, error?}. `error` is the
 * gateway's first line, already stripped of tracebacks; callers redact it.
 */
export async function readVideoStatus({ videoId, apiKey, model = "video", signal, platform }) {
  const { requestJson } = videoApi({ apiKey, model, platform });
  const current = await requestJson(`/videos/${encodeURIComponent(videoId)}`, { signal });
  const progress = typeof current?.progress === "number" ? Math.round(current.progress) : null;
  const status = String(current?.status || "in_progress");
  if (status !== "failed") return { status, progress };
  const detail = extractErrorMessage(current, "Video generation failed.");
  return { status, progress, error: describeConfigurationError(detail, model) || detail };
}

/**
 * Create a video, poll until done, return the encoded bytes.
 *
 * @param {object} opts
 * @param {string} opts.prompt
 * @param {string} [opts.model="sora-2"]
 * @param {string} [opts.size="1280x720"]
 * @param {string} [opts.seconds="4"]
 * @param {string} [opts.apiKey]        // gateway key from request
 * @param {string} [opts.conversationId] // ties the job to a conversation
 * @param {{ data: Uint8Array|Buffer, mediaType?: string, filename?: string }}
 *        [opts.referenceImage]         // image-to-video input
 * @param {(status: object) => void} [opts.onProgress]
 * @param {AbortSignal} [opts.signal]
 * @returns {Promise<{ bytes: Uint8Array, mediaType: string, job: object }>}
 */
export async function generateVideo({
  prompt,
  model = "sora-2",
  size = "1280x720",
  seconds = "4",
  apiKey,
  conversationId,
  referenceImage,
  onProgress,
  signal,
  onChatQuota,
  platform,
}) {
  const { base, authHeader, requestJson } = videoApi({ apiKey, conversationId, model, onChatQuota, platform });
  const job = await createVideoJob({ prompt, model, size, seconds, apiKey, conversationId, referenceImage, signal, onChatQuota, platform });
  onProgress?.(job);

  /* ---------------- 2. poll to completion ---------------- */

  let current = job;
  /** Failed polls since the last good one; see MAX_CONSECUTIVE_POLL_FAILURES. */
  let consecutiveFailures = 0;

  /**
   * ⚠️ NO TOTAL BUDGET. This loop used to give up after 240s, which meant
   * a model slower than that could never succeed no matter how well it
   * was doing — the reader got "Video generation timed out" for a job the
   * provider was still working on. How long a generation may take is the
   * backend's call now. The loop still ends the moment the job leaves
   * queued/in_progress, and still stops immediately if the client goes
   * away.
   *
   * ⚠️ STOPPING HERE STOPS ONLY OUR POLLING. The job keeps rendering at
   * the provider and is billed in full; no cancel/delete route for a
   * video job is known on the gateway, so that needs gateway work.
   */
  while (current.status === "queued" || current.status === "in_progress") {
    if (signal?.aborted) throw new Error("Video generation was canceled.");
    await sleep(POLL_INTERVAL_MS, signal);

    try {
      current = await requestJson(`/videos/${job.id}`, { signal });
      // A good poll clears the run: the cap below is about a gateway
      // that cannot answer AT ALL, not about a job that is taking its
      // time.
      consecutiveFailures = 0;
    } catch (err) {
      // The unified route answers 500 (not 404) for an id it cannot map,
      // and can blip mid-job. Keep polling rather than failing a job that
      // may still be running — the client going away is what ends this.
      if (signal?.aborted) throw err;

      /**
       * ⚠️ A REFUSAL IS NOT A BLIP, AND THIS LINE IS THE WHOLE BUG FIX.
       * Every failure used to `continue`, so a 400 the gateway would
       * repeat forever — "Budget has been exceeded!" — kept the job
       * queued for as long as the page was open. The reader saw "Please
       * wait while we create your content…" and the slow-response
       * notices, and never the reason.
       */
      if (!isRetryablePollError(err)) throw err;

      consecutiveFailures += 1;
      if (consecutiveFailures >= MAX_CONSECUTIVE_POLL_FAILURES) throw err;

      console.warn("[video-api] poll failed, retrying", {
        id: job.id,
        attempt: consecutiveFailures,
        message: err instanceof Error ? err.message : String(err),
      });
      continue;
    }
    onProgress?.(current);
  }

  if (current.status === "failed") {
    const detail = extractErrorMessage(current, "Video generation failed.");
    throw new Error(describeConfigurationError(detail, model) || detail);
  }

  if (current.status !== "completed") {
    throw new Error(`Unexpected video status: ${current.status}`);
  }

  /* ---------------- 3. download the bytes ---------------- */

  const contentRes = await fetch(`${base}/videos/${job.id}/content`, {
    headers: authHeader,
    signal: requestSignal(signal),
  });

  const contentType = contentRes.headers.get("content-type") || "";

  // ⚠️ The gateway returns 200 + a JSON error body when the job is gone.
  // Trusting res.ok here would store JSON as MP4 and hand the user a
  // broken file, so the payload type is the real success signal.
  if (!contentRes.ok || contentType.includes("application/json")) {
    const data = await contentRes.json().catch(() => ({}));
    throw new Error(
      extractErrorMessage(
        data,
        `Failed to download video content (${contentRes.status}).`,
      ),
    );
  }

  const buffer = new Uint8Array(await contentRes.arrayBuffer());
  if (buffer.byteLength === 0) {
    throw new Error("The gateway returned an empty video file.");
  }

  return {
    bytes: buffer,
    mediaType: contentType || "video/mp4",
    job: current,
  };
}
