/** What a workspace shows for one run, folded from run events, the run outcome and job polls. */

import { GATE_KINDS, banner, streamErrorCopy } from "./errors";
import { safeFileUrl, safeLinkUrl, safeMediaUrl } from "./urls";

const OUTPUTS = Object.freeze({ texts: [], sources: [], images: [], audios: [], files: [], media: null, job: null, progress: null, runId: null });

export const IDLE_RUN = Object.freeze({ phase: "idle", gate: null, model: null, error: null, sawDone: false, ...OUTPUTS });

const jobPending = (s) => Boolean(s.job) && !s.media;
export const hasOutput = (s) => s.texts.some((t) => t.trim()) || s.images.length > 0 || s.audios.length > 0 || s.files.length > 0 || Boolean(s.media);
/** The video job itself failed (not a refusal before it started, a timeout or an expired job): it was billed when created. */
export const videoJobFailed = (s) => s.phase === "error" && s.job?.kind === "video" && s.error?.code === "generation_failed";

function appendText(texts, index, text) {
  const next = Array.from({ length: Math.max(texts.length, index + 1) }, (_, i) => texts[i] ?? "");
  next[index] += text;
  return next;
}

function withMedia(list, event, safe = safeMediaUrl) {
  const url = safe(event.url);
  return url ? [...list, { ...event, url }] : list;
}

function onEvent(state, event) {
  switch (event.type) {
    case "run":
      return { ...state, runId: event.run_id };
    case "meta":
      return { ...state, model: event.model };
    case "delta":
      return { ...state, texts: appendText(state.texts, event.variant ?? 0, event.text) };
    case "sources":
      return { ...state, sources: event.items.filter((s) => safeLinkUrl(s.url)) };
    case "image":
      return { ...state, images: withMedia(state.images, event) };
    case "audio":
      return { ...state, audios: withMedia(state.audios, event) };
    case "file":
      return { ...state, files: withMedia(state.files, event, safeFileUrl) };
    case "job":
      return { ...state, job: { id: event.job_id, kind: event.kind } };
    case "done":
      return { ...state, sawDone: true, phase: jobPending(state) ? "running" : "done" };
    case "error":
      return event.code === "no_credits" ? state : { ...state, phase: "error", error: { code: event.code, message: streamErrorCopy(event.code, event.message) } };
    default:
      return state;
  }
}

function onFinish(state, outcome) {
  if (outcome.status === "aborted") return state;
  if (outcome.status === "failed") {
    const { failure } = outcome;
    if (GATE_KINDS.has(failure.kind)) return { ...state, phase: hasOutput(state) ? "done" : "idle", gate: failure.kind };
    return { ...state, phase: "error", error: { code: failure.code, message: failure.message } };
  }
  if (state.phase !== "running" || jobPending(state)) return state;
  if (state.sawDone || hasOutput(state)) return { ...state, phase: "done" };
  const stopped = banner("stopped_early");
  return { ...state, phase: "error", error: { code: stopped.code, message: stopped.message } };
}

function onJob(state, status) {
  if (status.status === "done" && status.result) {
    const url = safeMediaUrl(status.result.url);
    if (!url) return { ...state, phase: "error", error: { code: "upstream_failed", message: streamErrorCopy("upstream_failed") } };
    return { ...state, phase: "done", progress: 100, media: { ...status.result, url } };
  }
  if (status.status === "failed" || status.status === "done") {
    const code = status.error?.code ?? "upstream_failed";
    return { ...state, phase: "error", error: { code, message: streamErrorCopy(code, status.error?.message) } };
  }
  return { ...state, progress: typeof status.progress === "number" ? status.progress : state.progress };
}

export function runReducer(state, action) {
  switch (action.type) {
    case "start":
      return { ...IDLE_RUN, phase: "running" };
    case "event":
      return onEvent(state, action.event);
    case "finish":
      return onFinish(state, action.outcome);
    case "job":
      return onJob(state, action.status);
    case "gate":
      return { ...state, gate: action.gate };
    case "dismiss":
      return state.phase === "error" ? { ...state, phase: "idle", error: null } : state;
    case "reset":
      return IDLE_RUN;
    default:
      return state;
  }
}
