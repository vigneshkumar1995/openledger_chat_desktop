/**
 * Concurrent image / video generations, run OUTSIDE the chat runtime.
 * ------------------------------------------------------------------
 * ⚠️ WHY THESE DO NOT GO THROUGH THE RUNTIME AT ALL. The thread runs on
 * `useChatRuntime` → the AI SDK's `Chat`, which is single-run by
 * construction: one status, one stream, one abort signal. Measured: a
 * second send while a generation was in flight appended the user's
 * message to the conversation and NEVER ISSUED A REQUEST — one
 * /api/chat call for two messages, and an answer that never came.
 *
 * Merging results back into the runtime afterwards is not an option
 * either. `ThreadRuntime.import()` is built for the Local and
 * ExternalStore runtimes; against the AI SDK adapter it silently EMPTIES
 * the thread (measured: 2 messages in, import 4, 0 left) because the SDK
 * owns the message list. So these jobs own their own request, their own
 * stream and their own rendering, and reach storage directly.
 *
 * TEXT IS UNTOUCHED. Only a media model's send is diverted here; every
 * text turn still goes through the runtime exactly as before.
 *
 * ⚠️ THE STREAM IS READ WITH THE SDK'S OWN READER, not a hand-rolled
 * parser. `/api/chat` answers with a UI message stream, and
 * `readUIMessageStream` turns those chunks into the same progressively
 * built UIMessage the thread would have held — so a finished job carries
 * the shape the renderers and the storage format already understand. All
 * this module adds is the SSE framing the SDK's transport would normally
 * strip.
 */

"use client";

import { useSyncExternalStore } from "react";
import { readUIMessageStream } from "ai";
import { getStore } from "@/lib/redux/store";
import { clampOptions } from "@/lib/ai/generation-options";
import { ensureActiveConversation } from "./active-conversation";
import { GENERIC_REPLY_ERROR } from "./generic-error";
import { CONTEXT_LIMIT_MESSAGE, markContextLimit } from "./context-limit-store";
import { isContextLimitRefusal } from "./payload-limit";
import { endSlowResponse, touchSlowResponse } from "./slow-response";
import { sseJson } from "@/lib/stream/sse";
import { followVideoJob, videoJobOf, videoPlaybackUrl } from "./video-job";
import { currentScope, saveJobRows, waitForScope } from "./conversation-store-idb";
import { dropLegacyPendingVideos, readPendingVideos, writePendingVideos } from "./pending-videos";
import { noteSpendUsd } from "@/lib/billing/usage-store";
import { askAfterMatureRefusal } from "./mature-store";

/** The signed-in or guest proxyllm key, read at send time. Never the admin master key. */
function currentUserApiKey() {
  const key = getStore().getState().auth?.userApiKey?.apiKey;
  return typeof key === "string" && key.trim() ? key.trim() : "";
}

/**
 * No more than this many generations in flight IN ONE CONVERSATION.
 *
 * ⚠️ PER CONVERSATION, NOT OVERALL — the scope is the whole point. As a
 * global ceiling the count included generations the screen could not
 * draw, because the cards are scoped to the active conversation: a New
 * Chat took ONE request and then greyed out its own Send at "3 of 3"
 * with a single card showing, while the other two ran in the chat the
 * reader had just left. Counting what is on screen keeps the button and
 * the cards telling the same story.
 */
export const MAX_CONCURRENT_MEDIA_JOBS = 3;

/**
 * How long a running job may say NOTHING before the card offers a way
 * out. This is deliberately NOT a timeout: nothing is aborted when it
 * passes, and the request keeps running. It only decides when a job
 * that has gone quiet stops looking identical to one that is working,
 * so a wedged generation can be retried or dropped on purpose instead
 * of holding one of the three slots invisibly.
 *
 * A healthy video refreshes this every poll (~8s), so it never trips.
 * An image reports nothing until it finishes, so a slow one eventually
 * will — which is the honest reading: we genuinely do not know.
 */
export const MEDIA_JOB_SILENCE_MS = 120_000;

/** @type {Array<object>} */
let jobs = [];
const listeners = new Set();

const subscribe = (listener) => {
  queueMicrotask(resumePendingVideoJobs);
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/**
 * New array identity on every change — useSyncExternalStore compares
 * snapshots by identity, so mutating in place would never re-render.
 */
const emit = () => {
  jobs = [...jobs];
  listeners.forEach((l) => l());
};

const isRunning = (job) => job.status === "running";

/**
 * How many generations are in flight in this conversation.
 *
 * @param {string|null} conversationId the conversation on screen. A job
 *   whose conversation row does not exist yet counts towards it, which
 *   is what a New Chat needs.
 */
export function runningMediaJobCount(conversationId) {
  return jobs.filter((job) => isRunning(job) && belongsTo(job, conversationId)).length;
}

/** Is there room for another in this conversation? */
export function canStartMediaJob(conversationId) {
  return runningMediaJobCount(conversationId) < MAX_CONCURRENT_MEDIA_JOBS;
}

/**
 * `data: {json}` frames -> the chunk objects readUIMessageStream wants.
 *
 * ⚠️ FRAMES CAN SPLIT ACROSS READS. A generated image arrives as one
 * enormous `file` chunk (a base64 data: URL, megabytes of it), which no
 * network read delivers whole — so the buffer has to survive between
 * reads and only complete frames may be parsed. Splitting eagerly on
 * every read boundary loses exactly the chunk that carries the picture.
 */
function sseToChunks(body) {
  /* ⚠️ THE ABORT IS HOW cancel() REACHES THE NETWORK: sseData cancels the
     body when its signal fires, and a generator can't be cancelled from
     outside while a read is pending. */
  const stop = new AbortController();
  const chunks = sseJson(body, { signal: stop.signal });

  return new ReadableStream({
    /**
     * ⚠️ ONLY RETURN ONCE A CHUNK WAS ENQUEUED (or the stream closed). A
     * pull that resolves without enqueueing anything is not asked to pull
     * again, and reading simply stops. A generated image is ONE frame of
     * several megabytes spanning six or more reads; measured with a pull
     * that returned after every read, reading stopped 735KB into a 3.2MB
     * frame and the generation hung as an empty row forever. Awaiting the
     * generator's next complete chunk keeps that true by construction.
     *
     * sseJson also fixes what the hand-written splitter here got wrong:
     * it split only on "\n\n", so a CRLF stream never produced a frame
     * and its buffer grew without limit.
     */
    async pull(controller) {
      const { value, done } = await chunks.next();
      if (stop.signal.aborted) return; // cancelled meanwhile: the stream is already closed
      if (done) controller.close();
      else controller.enqueue(value);
    },
    cancel() {
      stop.abort();
    },
  });
}

/**
 * Start a generation. Returns the job, or null when three are already
 * running — the caller checks `canStartMediaJob(conversationId)` to keep Send disabled
 * rather than relying on this.
 *
 * @param {{prompt: string, model: object, options: object,
 *          conversationId?: string, body?: object,
 *          attachments?: object[]}} opts
 *   `attachments` are message parts (see lib/chat/media-attachments.js),
 *   e.g. the reference frame for image-to-video.
 */
/**
 * A generation that was refused BEFORE it was sent.
 *
 * ⚠️ A JOB ROW, NOT A TOAST, AND THAT IS THE WHOLE REASON THIS EXISTS.
 * The refusal has to be rendered by the same code that renders a
 * refusal from the backend, or there are two cards to keep in step —
 * and it has to survive a reload, which only a stored row does
 * (storedMessagesFromJobs persists `errorCode` for a failed job). So
 * the pre-send check records a job that is already finished rather than
 * inventing a second way to say the same thing.
 *
 * ⚠️ NO CONTROLLER AND NO run(), so nothing is ever sent. That is the
 * point of the whole feature: the brief asks for the request not to be
 * made at all.
 *
 * ⚠️ IT IGNORES canStartMediaJob. The concurrency cap exists to stop
 * three generations running at once; this one does not run, and
 * refusing to even REPORT a refusal because three others are in flight
 * would leave the reader with silence.
 *
 * @param {{prompt: string, model: object, options?: object,
 *          conversationId?: string|null, error: string,
 *          errorCode: string}} args
 * @returns {object} the stored job
 */
export function recordRefusedMediaJob({
  prompt,
  model,
  options,
  conversationId,
  error,
  errorCode,
}) {
  const job = {
    id: `job_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    prompt,
    model,
    conversationId: conversationId || null,
    status: "error",
    message: null,
    error,
    errorCode,
    startedAt: Date.now(),
    lastUpdateAt: Date.now(),
    options,
    body: null,
    attachments: [],
    controller: null,
  };
  jobs = [...jobs, job];
  emit();
  persistJob(job);
  return job;
}

export function startMediaJob({
  prompt,
  model,
  options,
  conversationId,
  body,
  attachments = [],
}) {
  if (!canStartMediaJob(conversationId || null)) return null;

  const controller = new AbortController();
  const job = {
    id: `job_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    prompt,
    model,
    conversationId: conversationId || null,
    status: "running",
    message: null,
    error: null,
    /**
     * A STABLE CODE for the failure, when the route could name one —
     * see withErrorCode in app/api/chat/route.js. Null means "no claim",
     * not "fine": most failures are unclassified and the sentence in
     * `error` is all there is.
     *
     * ⚠️ THIS EXISTS SO NOTHING PARSES `error`. That string is copy
     * written for a human and has been reworded twice in a day; any
     * branch keyed on it breaks silently. The blocked-generation card
     * reads this instead.
     */
    errorCode: null,
    startedAt: Date.now(),
    /** Last time this job produced ANYTHING — see MEDIA_JOB_SILENCE_MS. */
    lastUpdateAt: Date.now(),
    /** Kept so a stalled job can be replayed exactly. */
    options,
    body,
    attachments,
    controller,
  };
  jobs = [...jobs, job];
  emit();

  const apiKey = currentUserApiKey();
  run(job, {
    messages: [
      {
        id: `u_${job.id}`,
        role: "user",
        parts: [...attachments, { type: "text", text: prompt }],
      },
    ],
    model: model?.id,
    options,
    ...(body || {}),
    // After body so a caller cannot omit it. Text chat already sends this
    // from the runtime; media jobs skip that transport.
    ...(apiKey ? { apiKey } : {}),
  });

  return job;
}

/**
 * The route's machine-readable code for this failure, if it sent one.
 *
 * ⚠️ SPREAD, NOT A VALUE: an absent part must leave whatever is already
 * on the job alone. Returning `{ errorCode: null }` on every ordinary
 * message would wipe the code the instant the next part arrived.
 */
function errorCodeFrom(message) {
  const part = (message?.parts || []).find(
    (p) => p?.type === "data-error-code" && p?.data?.code,
  );
  return part ? { errorCode: part.data.code } : {};
}

async function run(job, requestBody) {
  /**
   * The long-wait watch for this generation. Started before the request
   * and restarted by every patch below, so a job that is reporting
   * progress never trips it — see lib/chat/slow-response.js. It ends
   * nothing and aborts nothing; MEDIA_JOB_SILENCE_MS above is the
   * separate, older mark that offers a way out.
   */
  const slowKey = `media:${job.id}`;
  touchSlowResponse(slowKey);

  const settle = (patch) => {
    const found = jobs.find((j) => j.id === job.id);
    if (!found) return;
    Object.assign(found, patch, { lastUpdateAt: Date.now() });
    /* Any patch is a sign of life; a terminal one is the end of the
       wait entirely. `status` is absent on progress-only patches. */
    if (patch?.status && patch.status !== "running") endSlowResponse(slowKey);
    else touchSlowResponse(slowKey);
    emit();
    if ("status" in patch || "conversationId" in patch) persistJob(found);
  };

  try {
    /**
     * ⚠️ RESOLVED HERE, NOT AT SEND TIME. The conversation row is created
     * by the transport on the first send, and a media job never reaches
     * it — so a conversation containing only generations did not exist,
     * and the persist path had nothing to write into. Awaiting it here
     * costs the job nothing: the request has not gone out yet.
     */
    const conversationId =
      job.conversationId ||
      (await ensureActiveConversation(requestBody.messages)) ||
      null;
    if (conversationId) {
      settle({ conversationId });
      requestBody = { ...requestBody, conversationId };
    }

    const res = await fetch("/api/chat", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(requestBody),
      signal: job.controller.signal,
    });

    if (!res.ok || !res.body) {
      /**
       * ⚠️ READ AS TEXT, THEN PARSED — NOT `res.json()`. A proxy that
       * refuses the body answers with an HTML error page, and
       * `res.json()` threw it away: every such failure read "Request
       * failed (413)" here, a status code with nothing a reader can do
       * about it. The text is needed to tell OUR 413 (a single
       * oversized attachment, which carries a code) from the one in
       * front of us (the whole conversation, which cannot be sent
       * again) — see lib/chat/payload-limit.js.
       *
       * ⚠️ THIS PATH NEVER TOUCHES THE TRANSPORT. A media generation
       * runs its own request (that is the whole point of this module),
       * so the 413 branch in chat-runtime-provider.jsx does not cover
       * it. Without this, generating a picture in a conversation past
       * the limit would fail with no notice and no lock.
       */
      const body = await res.text().catch(() => "");
      if (isContextLimitRefusal(res.status, body)) {
        markContextLimit(conversationId);
        throw new Error(CONTEXT_LIMIT_MESSAGE);
      }
      let detail = null;
      try {
        detail = JSON.parse(body);
      } catch {
        /* not JSON — the status is all there is to report */
      }
      if (res.status === 403) askAfterMatureRefusal(detail?.code, job.model);
      throw new Error(detail?.error || `Request failed (${res.status})`);
    }

    for await (const message of readUIMessageStream({
      stream: sseToChunks(res.body),
      /**
       * ⚠️ AN ABORT IS NOT A FAILURE. Cancelling tears the response body
       * down, and the reader reports that as an error ("BodyStreamBuffer
       * was aborted") THROUGH THIS CALLBACK rather than by throwing — so
       * the loop below ended normally, the catch that handles a cancel
       * was never reached, and a deliberate Cancel surfaced a red notice
       * quoting an internal stream message.
       */
      onError: (err) => {
        if (job.controller.signal.aborted) return;
        settle({ error: String(err?.message || err) });
      },
    })) {
      /* The code part arrives BEFORE the error that follows it (the
         route writes it, then rethrows), so it is already on the job by
         the time onError settles the failure. */
      settle({ message, ...errorCodeFrom(message) });
    }

    // Same reason: the loop can finish without throwing after an abort.
    if (job.controller.signal.aborted) {
      settle({ status: "cancelled" });
      return;
    }

    const current = jobs.find((j) => j.id === job.id);
    const videoJob = current?.error ? null : videoJobOf(current?.message);
    if (videoJob) {
      await followVideo(job.id, videoJob.videoId, { model: videoJob.model });
      return;
    }
    settle({ status: current?.error ? "error" : "done" });
    if (!current?.error) noteSpendUsd(null);
  } catch (err) {
    if (job.controller.signal.aborted) {
      settle({ status: "cancelled" });
      return;
    }
    settle({ status: "error", error: err instanceof Error ? err.message : String(err) });
  }
}

/**
 * Can this generation still be stopped? Not once its video job exists: the
 * render and its charge carry on regardless, so it is followed to the end.
 */
export const canCancelMediaJob = (job) => Boolean(job && isRunning(job) && !job.videoId);

function abortJob(job) {
  forgetPendingVideo(job.id);
  try {
    job.controller?.abort();
  } catch {
    /* already gone */
  }
}

/** Stop one generation. The server aborts with the request. */
export function cancelMediaJob(id) {
  const job = jobs.find((j) => j.id === id);
  if (canCancelMediaJob(job)) abortJob(job);
}

/**
 * Replay a generation that has gone quiet.
 *
 * ⚠️ THE OLD JOB IS REMOVED, NOT JUST CANCELLED. `cancelMediaJob` only
 * aborts — the status flips to "cancelled" later, when the rejection
 * reaches run()'s catch. Starting the replacement in that gap would see
 * the old job still counted as running and be refused by the cap, so
 * the row goes first and the abort follows.
 *
 * @param {string} id
 * @returns {object|null} the new job, or null if there was nothing to retry
 */
export function retryMediaJob(id) {
  const job = jobs.find((j) => j.id === id);
  if (!job || !isRunning(job)) return null;
  /* A video job already exists (and is billed): look again, never start a second one. */
  if (job.videoId) {
    followVideo(job.id, job.videoId, { model: job.model?.id, immediate: true });
    return job;
  }

  jobs = jobs.filter((j) => j.id !== id);
  emit();
  forgetJobRows(job);
  try {
    job.controller.abort();
  } catch {
    /* already gone */
  }

  return startMediaJob({
    prompt: job.prompt,
    model: job.model,
    options: job.options,
    conversationId: job.conversationId,
    body: job.body,
    attachments: job.attachments,
  });
}

/**
 * Start this generation again on a DIFFERENT model.
 *
 * ⚠️ THE MIRROR OF retryMediaJob ABOVE, NOT A VARIANT OF IT. That one
 * rescues a job that is still RUNNING but has gone quiet, and restarts
 * it on the same model — pointless here, because a model that refused a
 * prompt on content grounds will refuse it again. This one acts on a
 * job that has already FAILED and is the only way out of that: another
 * model, the same prompt.
 *
 * ⚠️ THE PROMPT AND THE ATTACHMENTS ARE CARRIED VERBATIM. Asking
 * someone to retype a prompt a model has just rejected is the whole
 * complaint this exists to answer.
 *
 * ⚠️ THE OPTIONS ARE CLAMPED, NOT COPIED. Providers disagree about
 * durations and resolutions, so carrying "1080p, 10s" onto a model that
 * tops out at 720p/5s sends a request it rejects — turning one failure
 * into two. clampOptions keeps every value the new model still accepts
 * and replaces only the rest. See lib/ai/generation-options.js.
 *
 * `body` is {planId, mode} and carries no model or options of its own,
 * so it is safe to reuse as-is — it is spread AFTER `model` in the
 * request, and anything model-shaped in there would silently win.
 *
 * @param {string} id      the failed job
 * @param {object} model   the catalogue entry to try instead
 */
export function retryMediaJobWith(id, model) {
  const job = jobs.find((j) => j.id === id);
  if (!job || !model?.id || isRunning(job)) return null;

  jobs = jobs.filter((j) => j.id !== id);
  emit();
  forgetJobRows(job);

  return startMediaJob({
    prompt: job.prompt,
    model,
    options: clampOptions(model, job.options),
    conversationId: job.conversationId,
    body: job.body,
    attachments: job.attachments,
  });
}

/** Drop a finished job once its result has been handed on. */
export function removeMediaJob(id) {
  forgetPendingVideo(id);
  const next = jobs.filter((j) => j.id !== id);
  if (next.length === jobs.length) return;
  forgetJobRows(jobs.find((j) => j.id === id));
  jobs = next;
  emit();
}

/** Stop every generation still running in a conversation — it is being deleted. */
export function cancelMediaJobsFor(conversationId) {
  if (!conversationId) return;
  for (const job of jobs) {
    if (isRunning(job) && job.conversationId === conversationId) abortJob(job);
  }
}

/** Is this generation still in flight in this tab? */
export function isMediaJobRunning(jobId) {
  return Boolean(jobId && jobs.some((job) => job.id === jobId && isRunning(job)));
}

/**
 * Forget everything — switching conversations, because a job belongs to
 * the conversation it was started from.
 */
export function clearMediaJobs() {
  for (const job of jobs) {
    if (isRunning(job)) {
      try {
        job.controller.abort();
      } catch {
        /* ignore */
      }
    }
  }
  if (jobs.length === 0) return;
  jobs = [];
  emit();
}

/**
 * Finished jobs as STORED rows, for the persistence path.
 *
 * ⚠️ THE THREAD CANNOT SAVE THESE, WHICH IS THE WHOLE PROBLEM. Chat
 * persistence writes `toStored(thread.messages)` — and a media job was
 * never in the thread, so a save triggered by anything else would write
 * the row back WITHOUT the generation, quietly discarding it. The
 * persist path appends these instead.
 *
 * The shapes differ, too: a job carries a UIMessage (`parts`), while
 * `toStored` reads assistant-ui messages (`content`). Converting here
 * keeps that mismatch in one place.
 *
 * @param {string|null} conversationId only jobs belonging to this one
 */
export function storedMessagesFromJobs(conversationId, list = jobs) {
  const out = [];
  for (const job of list) {
    /**
     * ⚠️ FAILURES ARE PERSISTED TOO, AND THAT IS THE WHOLE POINT OF THIS
     * BRANCH. `done` alone meant a generation that failed wrote NOTHING
     * — not the error, not even the question that caused it. Because a
     * media job lives outside the runtime, this function is the only
     * thing that can write it down, and the caller skips the save
     * entirely when no rows come back: measured as a conversation whose
     * single failed generation left it empty, so reopening it said
     * "no conversation found" and the prompt was gone.
     *
     * A CANCELLED job still writes nothing. The reader stopped it on
     * purpose; recording that as a failure would put a red notice in the
     * history for something that went exactly as asked.
     */
    const failed = job.status === "error";
    if (job.status !== "done" && !failed) continue;
    if (conversationId && job.conversationId && job.conversationId !== conversationId) {
      continue;
    }
    /* Handed to storage: a reload no longer needs to pick this video up. */
    if (job.videoId && !job.stored) {
      job.stored = true;
      forgetPendingVideo(job.id);
    }

    const parts = job.message?.parts || [];
    const streamed = parts
      .filter((p) => p?.type === "text")
      .map((p) => p.text)
      .join("")
      .trim();

    /**
     * \u26a0\ufe0f A FAILED ROW IS STORED AS ITS ERROR, NOT AS ITS PROSE.
     * The restored view renders a failed turn by putting its TEXT in an
     * error notice (MediaAwareText in thread.jsx, which says as much),
     * so whatever is written here is what the reader is told went
     * wrong. Storing the streamed text instead meant a generation that
     * failed after writing a caption came back as "Here's your
     * generated image:" in red, with the provider's message dropped on
     * the floor \u2014 the one sentence that would have explained it.
     *
     * The caption now waits for a picture (see handleImageGeneration),
     * so for a total failure `streamed` is empty anyway; this keeps the
     * stored row honest for every other order of events, such as a
     * stream that breaks after two of four images.
     */
    const text = failed ? job.error || "That generation could not be completed." : streamed;

    const media = [];
    for (const part of parts) {
      if (part?.type === "file") {
        const url = part.url || part.data;
        if (!url) continue;
        const isVideo = String(part.mediaType || "").startsWith("video/");
        // Videos are stored by their DURABLE gateway id, not their bytes
        // — the same rule the thread's own saves follow.
        if (!isVideo) {
          media.push({ kind: "image", mediaType: part.mediaType || "image/png", dataUrl: url });
        }
      }
      if (part?.type === "data-video-ref" && part.data?.videoId) {
        media.push({ kind: "video", videoId: part.data.videoId });
      }
    }

    /**
     * The same row shape a failed TEXT turn is stored in (see toStored in
     * chat-runtime-provider): the words go in `text` and `failed` marks
     * what they are. toUIMessages turns that back into the metadata the
     * thread reads, so a restored generation failure renders through the
     * very same ErrorNotice as a restored reply failure — no second
     * format, and nothing downstream to teach.
     *
     * Words first, error second: a job that managed some text before it
     * broke keeps what it said, exactly as a text turn does.
     */
    const body = text || (failed ? job.error || GENERIC_REPLY_ERROR : "");

    /*
     * ⚠️ BOTH ROWS CARRY THE TIME IT WAS ASKED, NOT THE TIME IT FINISHED.
     * Ordering the answer by its finish would file it after whatever
     * replies landed while it rendered — splitting a generation's
     * question from its picture around an unrelated turn. A reader
     * expects an exchange to stay together, so the pair sorts as one,
     * and the stable tiebreak in persist() keeps the answer under its
     * question.
     */
    /**
     * ⚠️ THE QUESTION'S OWN PICTURE IS WRITTEN DOWN WITH IT, and
     * leaving it out is what made Regenerate produce a stranger.
     *
     * An image-to-image turn is a prompt PLUS a reference frame:
     * lib/chat/media-attachments.js builds the part, and
     * app/api/chat/route.js reads it back as lastUserImage. But only the
     * prompt was ever stored — and Regenerate replays the STORED turn,
     * through the chat runtime, not this job. So the second generation
     * went out as text alone and came back unrelated to the picture the
     * reader had uploaded. Measured: first send carried
     * `file(data:image/...)`, the stored row was text only, the
     * regenerate request carried no image at all.
     *
     * Stored exactly as a GENERATED image is — `media` on the row.
     * conversation-store-idb extracts it into a content-addressed blob
     * (it does not care which role the row has, so the same reference
     * used twice costs one copy), and toUIMessages rebuilds it as a
     * `file` part. assistant-ui routes a USER file part to `attachments`
     * rather than to content, which is where UserMessage already looks
     * — so the reference also becomes VISIBLE in restored history,
     * where until now the question appeared to have been asked about
     * nothing.
     */
    const reference = [];
    for (const part of job.attachments || []) {
      const url = part?.url || part?.data;
      if (part?.type !== "file" || typeof url !== "string") continue;
      /**
       * ⚠️ VIDEOS TOO, NOW. This read `data:image/` only, on the
       * reasoning that a reference frame was the one attachment kind
       * the generation routes could use and anything else would be
       * "bytes in history that nothing can replay". That stopped being
       * true when video-to-video gained a source: app/api/chat reads it
       * back through lastUserVideo, so a stored clip replays exactly as
       * a stored picture does.
       *
       * What the filter actually cost was worse than Regenerate: an
       * uploaded clip was never written down at all, so after a reload
       * the question appeared to have been asked about nothing — the
       * video simply vanished from the reader's own message.
       *
       * The store below content-addresses any `data:` URL by its media
       * type (conversation-store-idb), so the same clip used twice
       * costs one copy. An upload is capped at MAX_VIDEO_UPLOAD_MB.
       */
      const isVideo = url.startsWith("data:video/");
      if (!isVideo && !url.startsWith("data:image/")) continue;
      reference.push({
        kind: isVideo ? "video" : "image",
        mediaType: part.mediaType || (isVideo ? "video/mp4" : "image/png"),
        dataUrl: url,
      });
    }
    out.push({
      role: "user",
      text: job.prompt,
      at: job.startedAt,
      jobId: job.id,
      ...(reference.length ? { media: reference } : {}),
    });
    out.push({
      role: "assistant",
      text: body,
      at: job.startedAt,
      jobId: job.id,
      ...(failed ? { failed: true } : {}),
      /**
       * ⚠️ WHY IT FAILED, NOT JUST THAT IT DID — AND THIS LINE IS THE
       * WHOLE REASON THE BLOCKED CARD USED TO VANISH ON REFRESH. The
       * row carried `failed` and the sentence and nothing else, so a
       * restored turn could say something went wrong but not what; the
       * thread had no choice but to draw the generic notice. The card
       * was never lost in transit, it was never written down.
       *
       * Deliberately the generic field and not a `blocked` boolean:
       * Phase 2 maps more error types onto this card, and they need no
       * new plumbing through the store.
       */
      ...(failed && job.errorCode ? { errorCode: job.errorCode } : {}),
      /**
       * ⚠️ THE SHAPE THAT WAS ASKED FOR, kept so a retry from RESTORED
       * history replays the same request. Without it the replay has to
       * read the composer's current aspect/resolution/duration, which
       * is whatever the reader happens to have selected now — so
       * reopening a week-old conversation and pressing "try with…"
       * would quietly generate something a different shape from the one
       * that was asked for.
       */
      ...(failed && job.options ? { options: job.options } : {}),
      /**
       * ⚠️ THE PROMPT, ON THE ANSWER'S OWN ROW. It is already on the
       * question's row immediately above, and reading it from there
       * would work — until it did not. The retry offered on a restored
       * card would then depend on the two rows staying adjacent through
       * every sort, eviction and future writer, and a mispairing would
       * silently generate from SOMEBODY ELSE'S prompt rather than
       * failing loudly. One duplicated string buys a card that is
       * self-contained.
       */
      ...(failed && job.prompt ? { prompt: job.prompt } : {}),
      ...(job.model?.id
        ? { model: { id: job.model.id, label: job.model.label || job.model.id } }
        : {}),
      ...(media.length ? { media } : {}),
    });
  }
  return out;
}

/**
 * Every status change of a generation is written straight to its
 * conversation, not only when a screen happens to save: a running job as
 * its question plus a `pending` answer, so a reload keeps the prompt and
 * shows the generation as interrupted; a finished one as its final rows;
 * a cancelled one as nothing. Writes are chained so a slow early write
 * can never land on top of a later one.
 */
let rowWrites = Promise.resolve();

function queueRows(conversationId, jobId, rows, onSaved) {
  rowWrites = rowWrites.then(async () => {
    try {
      if (await saveJobRows(await waitForScope(), conversationId, jobId, rows)) onSaved?.();
    } catch {
      /* the runtime's own save still writes finished jobs */
    }
  });
}

function persistJob(job) {
  if (!job?.conversationId) return;
  const finished = job.status === "done" || job.status === "error";
  queueRows(job.conversationId, job.id, rowsForJob(job), () => {
    /* In storage now: a reload no longer needs to pick this video up. */
    if (!finished || !job.videoId || job.stored) return;
    job.stored = true;
    forgetPendingVideo(job.id);
  });
}

function forgetJobRows(job) {
  if (job?.conversationId) queueRows(job.conversationId, job.id, []);
}

function rowsForJob(job) {
  /* A copy flagged stored: storedMessagesFromJobs would otherwise mark the
     video stored and forget it, which is only true once the write lands. */
  if (job.status === "done" || job.status === "error") {
    return storedMessagesFromJobs(null, [{ ...job, stored: true }]);
  }
  if (!isRunning(job)) return [];
  const [question, answer] = storedMessagesFromJobs(null, [
    { ...job, status: "done", message: null, videoId: null },
  ]);
  return [
    question,
    {
      role: "assistant",
      text: "",
      at: answer.at,
      jobId: job.id,
      pending: true,
      prompt: job.prompt,
      ...(answer.model ? { model: answer.model } : {}),
      ...(job.options ? { options: job.options } : {}),
    },
  ];
}

/**
 * The media the most recently FINISHED generation produced, for reuse
 * as the next request's source.
 *
 * ⚠️ THIS EXISTS BECAUSE A GENERATION IS NOT A THREAD MESSAGE. A media
 * job runs outside the runtime and renders its own card; the merge in
 * chat-runtime-provider only folds jobs into messages when a
 * conversation is RELOADED. So a picture generated moments ago is on
 * screen and absent from `thread.messages` — which is exactly why
 * "reuse the latest response" found nothing and asked for an upload
 * with the image sitting directly above the composer.
 *
 * ⚠️ TAKES THE LIST, rather than reading the module's own `jobs`.
 * The caller is a component subscribed through `useMediaJobs`, and a
 * function that read the store behind that subscription's back would
 * be a memo whose only honest dependency the linter cannot see.
 *
 * @param {Array<object>} list          the jobs, oldest first
 * @param {string|null} conversationId  scope; a job from another
 *   conversation is never offered.
 * @param {"image"|"video"} kind
 * @returns {{url: string, mediaType: string, at: number}|null}
 */
export function latestFinishedJobMedia(list, conversationId, kind) {
  const prefix = kind === "video" ? "video/" : kind === "image" ? "image/" : null;
  if (!prefix) return null;

  const all = Array.isArray(list) ? list : [];
  /* Newest first: the list is append-ordered, and only a DONE job
     has media worth reusing (an error or a cancel has none). */
  for (let i = all.length - 1; i >= 0; i -= 1) {
    const job = all[i];
    if (job?.status !== "done") continue;
    /**
     * ⚠️ THE SAME TEST THE CARDS USE, AND IT USED TO BE A LOOSER COPY.
     * This line read
     *
     *   if (conversationId && job.conversationId && job.conversationId !== conversationId)
     *
     * which only filtered when BOTH ids were known. A brand-new chat has
     * no row yet, so `conversationId` is null, the guard short-circuited,
     * and the picture generated in the PREVIOUS conversation was handed
     * to the next image-to-image send as its source. Reported
     * 2026-11-23; reproduced against this function:
     *
     *   active="c2" -> null        (another existing chat: already right)
     *   active="c1" -> the job     (same chat: right)
     *   active=null -> the job     ← the leak, in a new chat
     *
     * ⚠️ THE TWO UNRESOLVED SIDES ARE NOT SYMMETRIC, which is the whole
     * subtlety. A job with no conversation id yet was started HERE, in
     * the window before its row existed, so it counts as current — that
     * is what belongsTo() says and why the cards never leaked. An
     * unresolved ACTIVE id means we are in a new chat, where a job that
     * names a different conversation must never match.
     */
    if (!belongsTo(job, conversationId)) continue;
    const parts = job.message?.parts || [];
    for (let j = parts.length - 1; j >= 0; j -= 1) {
      const part = parts[j];
      if (part?.type !== "file") continue;
      const url = part.url || part.data;
      const mediaType = String(part.mediaType || part.contentType || "");
      if (typeof url !== "string" || !url || !mediaType.startsWith(prefix)) continue;
      return { url, mediaType, at: job.lastUpdateAt || job.startedAt || 0 };
    }
  }
  return null;
}

/**
 * Be told when a job changes.
 *
 * ⚠️ PERSISTENCE NEEDS THIS. The chat's save is triggered by the THREAD
 * changing, and a media job never touches the thread — so a finished
 * generation would sit on screen, unsaved, until some unrelated edit
 * happened to flush it.
 */
export function subscribeMediaJobs(fn) {
  return subscribe(fn);
}

/**
 * Does this job belong to the conversation on screen?
 *
 * A job whose conversation has not resolved yet (the window before the
 * row exists) counts as the current one — it was started from here, and
 * hiding it for that second would make the panel flicker in and out.
 */
function belongsTo(job, conversationId) {
  return !job.conversationId || job.conversationId === conversationId;
}

/**
 * Forget the FINISHED jobs of a conversation, keeping any still running.
 *
 * ⚠️ CALLED WHEN A CONVERSATION IS OPENED, AND THAT TIMING IS THE POINT.
 * A finished job stays on screen because the thread has never heard of
 * it — but the moment its conversation is re-opened, the thread rebuilds
 * from storage and supplies the very same turn. Measured without this:
 * generate in A, open a new chat (A's picture rendered there too), go
 * back to A — and it appeared TWICE, once from storage and once from
 * this store.
 *
 * Running jobs are deliberately kept: a generation started in A should
 * survive a look at B and still be there on return.
 */
export function dropFinishedJobsFor(conversationId) {
  if (!conversationId) return;
  /* A followed video that finished while another chat was open was never
     written down, so storage cannot supply it: it stays until it is. */
  const next = jobs.filter(
    (job) => isRunning(job) || job.conversationId !== conversationId || (job.videoId && !job.stored),
  );
  if (next.length === jobs.length) return;
  jobs = next;
  emit();
}

/**
 * Conversations that have a generation in flight right now.
 *
 * ⚠️ RECENT CHATS HIDES A CONVERSATION WITH NO MESSAGES, and a media
 * chat saves nothing until its first generation finishes — so starting
 * generations and then opening a New Chat left the first chat with no
 * sidebar entry to return to. The row exists (title and all); it is the
 * list that filters it out. These ids are what earn it a place anyway.
 */
export function runningMediaJobConversationIds() {
  return new Set(
    jobs.filter(isRunning).map((job) => job.conversationId).filter(Boolean),
  );
}

/** Running jobs belonging to this conversation (unscoped ones count). */
export function runningJobsFor(conversationId) {
  return jobs.filter((job) => isRunning(job) && belongsTo(job, conversationId));
}

/** This conversation's jobs, oldest first. */
export function useMediaJobsFor(conversationId) {
  const all = useMediaJobs();
  return all.filter((job) => belongsTo(job, conversationId));
}

/** Every job, running and finished, oldest first — outside React (the leave warning's reporter). */
export function mediaJobsSnapshot() {
  return jobs;
}

/** Every job, running and finished, oldest first. */
export function useMediaJobs() {
  return useSyncExternalStore(subscribe, () => jobs, () => EMPTY);
}

const EMPTY = [];

/* ---- Classic video jobs: followed here, resumed after a reload ------ */

let resumed = false;
/* The scope each followed video was remembered under, so it is forgotten from the same list. */
const videoScopes = new Map();

function rememberPendingVideo(job) {
  const scope = videoScopes.get(job.id) || currentScope();
  if (!scope) return;
  videoScopes.set(job.id, scope);
  const record = {
    jobId: job.id,
    videoId: job.videoId,
    prompt: job.prompt,
    model: job.model?.id ? { id: job.model.id, label: job.model.label || job.model.id, kind: "video" } : null,
    options: job.options || {},
    conversationId: job.conversationId,
    startedAt: job.startedAt,
  };
  writePendingVideos(scope, [...readPendingVideos(scope).filter((r) => r.jobId !== job.id), record]);
}

function forgetPendingVideo(jobId) {
  const scope = videoScopes.get(jobId) || currentScope();
  videoScopes.delete(jobId);
  const list = readPendingVideos(scope);
  if (list.some((r) => r.jobId === jobId)) writePendingVideos(scope, list.filter((r) => r.jobId !== jobId));
}

const videoProgressPart = (status, progress) => ({ type: "data-media-progress", data: { kind: "video", status, progress } });

const withoutVideoState = (message) =>
  (message?.parts || []).filter((p) => p?.type !== "data-media-progress" && p?.type !== "data-video-job");

/**
 * Poll one video job to its end and put the result on the job, as if the
 * old long stream had delivered it. Restarting (retry, resume) replaces the
 * job's controller, so an earlier loop that ends later changes nothing.
 */
async function followVideo(jobId, videoId, { model, immediate = false } = {}) {
  const job = jobs.find((j) => j.id === jobId);
  if (!job) return;
  try {
    job.controller?.abort();
  } catch {
    /* already gone */
  }
  const controller = new AbortController();
  const message = job.message || { id: `a_${job.id}`, role: "assistant", parts: [] };
  Object.assign(job, { controller, videoId, message, status: "running", lastUpdateAt: Date.now() });
  rememberPendingVideo(job);
  emit();

  const current = () => jobs.find((j) => j.id === jobId && j.controller === controller);
  const patch = (fields) => {
    const live = current();
    if (!live) return;
    Object.assign(live, fields, { lastUpdateAt: Date.now() });
    if (fields.status && fields.status !== "running") endSlowResponse(`media:${jobId}`);
    else touchSlowResponse(`media:${jobId}`);
    emit();
  };

  const outcome = await followVideoJob({
    videoId,
    model,
    immediate,
    signal: controller.signal,
    onUpdate: ({ status, progress }) =>
      patch({ message: { ...message, parts: [...withoutVideoState(message), videoProgressPart(status, progress)] } }),
  });
  if (!current()) return;
  /* Every terminal patch below goes to storage as it lands. */
  const patchAndPersist = (fields) => {
    patch(fields);
    if (current()) persistJob(current());
  };
  if (outcome.status === "cancelled") return patchAndPersist({ status: "cancelled" });
  /* ⚠️ THE CODE TRAVELS WITH THE ERROR. Since video became a background
     job (2026-12-03) a refusal arrives here from the poll, not from the
     chat stream's data-error-code part; without errorCode the job card
     showed a bare notice instead of the "try another model" card. */
  if (outcome.status === "failed") {
    return patchAndPersist({
      status: "error",
      error: outcome.error,
      videoJobFailed: outcome.reason === "failed",
      ...(outcome.code ? { errorCode: outcome.code } : {}),
    });
  }
  patchAndPersist({
    status: "done",
    message: {
      ...message,
      parts: [
        ...withoutVideoState(message).filter((p) => p?.type !== "text"),
        { type: "text", text: "Here's your generated video:" },
        { type: "file", url: videoPlaybackUrl(videoId), mediaType: "video/mp4" },
        ...(withoutVideoState(message).some((p) => p?.type === "data-video-ref") ? [] : [{ type: "data-video-ref", data: { videoId } }]),
        videoProgressPart("completed", 100),
      ],
    },
  });
  noteSpendUsd(null);
}

/**
 * Pick up the video jobs a previous page load was following. Runs once, on
 * the first subscriber in the browser (never during server rendering).
 */
export async function resumePendingVideoJobs() {
  if (resumed || typeof window === "undefined") return;
  resumed = true;
  dropLegacyPendingVideos();
  const scope = await waitForScope();
  if (!scope) return;
  for (const record of readPendingVideos(scope)) {
    videoScopes.set(record.jobId, scope);
    if (jobs.some((j) => j.id === record.jobId)) continue;
    jobs = [
      ...jobs,
      {
        id: record.jobId,
        prompt: record.prompt,
        model: record.model,
        conversationId: record.conversationId || null,
        status: "running",
        message: { id: `a_${record.jobId}`, role: "assistant", parts: [videoProgressPart("in_progress", null)] },
        error: null,
        errorCode: null,
        startedAt: record.startedAt,
        lastUpdateAt: Date.now(),
        options: record.options,
        body: {},
        attachments: [],
        controller: null,
      },
    ];
    followVideo(record.jobId, record.videoId, { model: record.model?.id, immediate: true });
  }
}

/** Test hook. */
export function _resetVideoResume() {
  resumed = false;
}
