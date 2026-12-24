/**
 * Media Studio (R1, plan §3.2) — pure, shared by the BFF and the pages.
 * ------------------------------------------------------------------
 * One table of operations (`op`) used by the quote, the jobs, the studio
 * pages and the cards. The BFF checks a request's SHAPE here and forwards
 * only the listed input keys (so nothing else — no lane, no model route —
 * can ride along); Studio prices, limits and runs it.
 *
 *   POST /media/quote {op, input}        → {quote_id, price_usd, max_usd, limits, needs_approval}
 *   POST /media/jobs  {quote_id}|{op, input} → {job}   (402 approval_required: a paid op without a quote)
 *   GET  /media/jobs?status&kind&cursor  → {jobs, next_cursor}
 *   GET  /media/jobs/:id                 → {job}
 *   POST /media/jobs/:id/cancel          → {job}
 *   GET  /assets?kind&op&q&cursor        → {assets, next_cursor}   (kind adds "audio")
 *   GET  /assets/:id/versions            → {versions}  (the parent_asset_id chain, oldest first)
 *
 * Client + server safe. No secrets, no model route codes in what the user reads.
 */

import { formatCreditsFromUsd } from "./money";
import { knownCreditsRate } from "@/lib/billing/credits-rate";
import { PHOTO_MOTIONS, PHOTO_STYLES } from "./photo-styles";
import { UUID_RE } from "./ids";
import { tx } from "@/lib/i18n/translate";
import { msg } from "@/lib/i18n/msg";
import { lazyText } from "./lazy-text";

export const MEDIA_KINDS = ["image", "video", "audio"];
export const JOB_STATUSES = ["quoted", "queued", "running", "done", "failed", "cancelled"];
export const ACTIVE_JOB_STATUSES = new Set(["quoted", "queued", "running"]);
export const FINAL_JOB_STATUSES = new Set(["done", "failed", "cancelled"]);

export const IMAGE_ASPECTS = [
  lazyText({ id: "1:1", label: msg("agents:lib.media.aspect.square", "Square") }),
  lazyText({ id: "4:3", label: msg("agents:lib.media.aspect.landscape43", "Landscape 4:3") }),
  lazyText({ id: "16:9", label: msg("agents:lib.media.aspect.wide", "Wide") }),
  lazyText({ id: "3:4", label: msg("agents:lib.media.aspect.portrait34", "Portrait 3:4") }),
  lazyText({ id: "9:16", label: msg("agents:lib.media.aspect.tall", "Tall") }),
];
export const VIDEO_ASPECTS = [
  lazyText({ id: "16:9", label: msg("agents:lib.media.aspect.landscape", "Landscape") }),
  lazyText({ id: "9:16", label: msg("agents:lib.media.aspect.portrait", "Portrait") }),
  lazyText({ id: "1:1", label: msg("agents:lib.media.aspect.square", "Square") }),
];
export const IMAGE_QUALITIES = [
  lazyText({ id: "draft", label: msg("agents:lib.media.quality.draft", "Draft"), hint: msg("agents:lib.media.quality.draftHint", "Fast, a few cents a picture") }),
  lazyText({ id: "best", label: msg("agents:lib.media.quality.best", "Best quality"), hint: msg("agents:lib.media.quality.bestHint", "Slower, sharper") }),
];

const QUOTE_ID_RE = /^[A-Za-z0-9_-]{1,80}$/;
const MODEL_RE = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,79}$/;
const VOICE_RE = /^[A-Za-z0-9][A-Za-z0-9 ._:'()-]{0,79}$/;
const ASPECT_RE = /^\d{1,2}:\d{1,2}$/;
const RESOLUTION_RE = /^[0-9]{3,4}p$/;
const STYLE_IDS = new Set(PHOTO_STYLES.map((s) => s.id));
const MOTION_IDS = new Set(PHOTO_MOTIONS.map((m) => m.id));

export const isMediaJobId = (id) => typeof id === "string" && UUID_RE.test(id);
export const isQuoteId = (id) => typeof id === "string" && QUOTE_ID_RE.test(id);
export const isAssetId = (id) => typeof id === "string" && UUID_RE.test(id);

export const MAX_SPEECH_CHARS = 5000;
export const FREE_SPEECH_CHARS = 1000;
export const MAX_IMAGE_PROMPT = 4000;

// ------------------------------------------------------------ field checks
/** Each returns [value] when fine, or [undefined, "plain sentence"]. `undefined` input = absent. */
const text = (max, { min = 1, label = "the text" } = {}) => (v) => {
  if (typeof v !== "string") return [undefined, `Write ${label} first.`];
  const t = v.trim();
  if (t.length < min) return [undefined, `Write ${label} first.`];
  if (t.length > max) return [undefined, `Keep ${label} under ${max.toLocaleString("en-US")} characters.`];
  return [t];
};
const oneOf = (values, message) => (v) => (values.includes(v) ? [v] : [undefined, message]);
const intIn = (lo, hi, message) => (v) => (Number.isInteger(v) && v >= lo && v <= hi ? [v] : [undefined, message]);
const numIn = (lo, hi, message) => (v) => (typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi ? [v] : [undefined, message]);
const asset = (message = "Pick a file from your library first.") => (v) => (isAssetId(v) ? [v] : [undefined, message]);
const re = (pattern, message) => (v) => (typeof v === "string" && pattern.test(v) ? [v] : [undefined, message]);
const bool = (v) => (typeof v === "boolean" ? [v] : [undefined, "Pick yes or no."]);
const setOf = (set, message) => (v) => (typeof v === "string" && set.has(v) ? [v] : [undefined, message]);
const voices = (v) =>
  Array.isArray(v) && v.length === 2 && v.every((x) => typeof x === "string" && VOICE_RE.test(x)) ? [v.slice()] : [undefined, "Pick two voices."];

/**
 * The ops table (plan §3.2). `fields`: key → [check, required?]. `check`
 * (optional) is a whole-input rule run after the fields.
 * `title` is what the job list and cards call it.
 */
export const MEDIA_OPS = {
  generate: {
    kind: "image",
    title: "Picture",
    fields: {
      prompt: [text(MAX_IMAGE_PROMPT, { label: "a description" }), true],
      aspect: [re(ASPECT_RE, "That shape isn't available.")],
      quality: [oneOf(["draft", "best"], "Pick Draft or Best quality.")],
      n: [intIn(1, 4, "Make 1 to 4 pictures at a time.")],
      style: [setOf(STYLE_IDS, "That style isn't available.")],
    },
  },
  edit: { kind: "image", title: "Edit", fields: { asset_id: [asset("Pick a picture first."), true], instruction: [text(1000, { label: "what to change" }), true] } },
  remove_background: { kind: "image", title: "Background removed", fields: { asset_id: [asset("Pick a picture first."), true] } },
  replace_background: {
    kind: "image",
    title: "New background",
    fields: { asset_id: [asset("Pick a picture first."), true], background: [text(500, { label: "the new background" }), true] },
  },
  upscale: { kind: "image", title: "Upscaled", fields: { asset_id: [asset("Pick a picture first."), true], scale: [oneOf([2, 4], "Pick 2× or 4×."), true] } },
  restore: { kind: "image", title: "Face restored", fields: { asset_id: [asset("Pick a picture first."), true] } },
  colorize: { kind: "image", title: "Colorized", fields: { asset_id: [asset("Pick a picture first."), true] } },
  restyle: { kind: "image", title: "Restyled", fields: { asset_id: [asset("Pick a picture first."), true], style: [setOf(STYLE_IDS, "Pick a style."), true] } },
  video_generate: {
    kind: "video",
    title: "Video",
    fields: {
      prompt: [text(4000, { label: "a description" })],
      asset_id: [asset("Pick a picture first.")],
      motion: [setOf(MOTION_IDS, "That motion isn't available.")],
      seconds: [intIn(1, 30, "A video can be 1 to 30 seconds long."), true],
      aspect: [re(ASPECT_RE, "That shape isn't available.")],
      resolution: [re(RESOLUTION_RE, "That quality isn't available.")],
      model: [re(MODEL_RE, "That model isn't available.")],
    },
    check: (v) => (v.prompt || v.asset_id ? null : "Describe the video, or pick a picture to animate."),
  },
  trim: {
    kind: "video",
    title: "Trimmed",
    fields: {
      asset_id: [asset("Pick a video first."), true],
      start_s: [numIn(0, 3600, "Pick a start time."), true],
      end_s: [numIn(0, 3600, "Pick an end time."), true],
    },
    check: (v) => (v.end_s - v.start_s >= 0.5 ? null : "The end must be at least half a second after the start."),
  },
  captions: {
    kind: "video",
    title: "Captions",
    fields: {
      asset_id: [asset("Pick a video first."), true],
      source: [oneOf(["text", "speech"], "Pick typed text or the clip's own speech."), true],
      text: [text(2000, { label: "the captions" })],
      style: [oneOf(["burn", "file"], "Pick burned in or a separate file."), true],
    },
    check: (v) => (v.source === "text" && !v.text ? "Write the captions first." : null),
  },
  add_audio: {
    kind: "video",
    title: "Sound added",
    fields: {
      asset_id: [asset("Pick a video first."), true],
      audio_asset_id: [asset("Pick a sound from your library first."), true],
      mix: [oneOf(["replace", "under"], "Pick replace or mix under."), true],
    },
  },
  speech: {
    kind: "audio",
    title: "Speech",
    // No voice: Studio/the engine use a default voice.
    fields: { text: [text(MAX_SPEECH_CHARS, { label: "the words to speak" }), true], voice: [re(VOICE_RE, "Pick a voice.")] },
  },
  music: {
    kind: "audio",
    title: "Music",
    fields: {
      prompt: [text(1000, { label: "the music you want" }), true],
      seconds: [intIn(5, 60, "Music can be 5 to 60 seconds long.")],
      instrumental: [bool],
    },
  },
  podcast: {
    kind: "audio",
    title: "Podcast",
    fields: {
      topic: [text(500, { label: "a topic" })],
      text: [text(20000, { label: "the text" })],
      asset_id: [asset("Pick a document first.")],
      minutes: [intIn(1, 10, "A podcast can be 1 to 10 minutes long."), true],
      voices: [voices, true],
    },
    check: (v) => ([v.topic, v.text, v.asset_id].filter(Boolean).length === 1 ? null : "Give a topic, some text or a document (one of them)."),
  },
};

export const opKind = (op) => MEDIA_OPS[op]?.kind || null;
/** What the reader sees for an op (MEDIA_OPS[op].title is the English reference). */
const OP_TITLES = lazyText({
  generate: msg("agents:lib.media.op.imageGenerate", "Picture"),
  edit: msg("agents:lib.media.op.edit", "Edit"),
  remove_background: msg("agents:lib.media.op.removeBackground", "Background removed"),
  replace_background: msg("agents:lib.media.op.replaceBackground", "New background"),
  upscale: msg("agents:lib.media.op.upscale", "Upscaled"),
  restore: msg("agents:lib.media.op.restore", "Face restored"),
  colorize: msg("agents:lib.media.op.colorize", "Colorized"),
  restyle: msg("agents:lib.media.op.restyle", "Restyled"),
  video_generate: msg("agents:lib.media.op.videoGenerate", "Video"),
  trim: msg("agents:lib.media.op.trim", "Trimmed"),
  captions: msg("agents:lib.media.op.captions", "Captions"),
  add_audio: msg("agents:lib.media.op.addAudio", "Sound added"),
  speech: msg("agents:lib.media.op.speech", "Speech"),
  music: msg("agents:lib.media.op.music", "Music"),
  podcast: msg("agents:lib.media.op.podcast", "Podcast"),
});
export const opTitle = (op) => (Object.hasOwn(MEDIA_OPS, op) && Object.hasOwn(OP_TITLES, op) ? OP_TITLES[op] : MEDIA_OPS[op]?.title) || tx("agents:lib.media.op.media", "Media");

/**
 * A request's op + input → {value: {op, input}} with only the listed keys,
 * or {error: "plain sentence"}. Unknown keys are dropped, never forwarded.
 */
export function cleanMediaRequest(op, input) {
  const spec = Object.hasOwn(MEDIA_OPS, op) ? MEDIA_OPS[op] : null;
  if (!spec) return { error: "That action isn't available." };
  if (!input || typeof input !== "object" || Array.isArray(input)) return { error: "Send the details of what to make." };
  const out = {};
  for (const [key, [check, required]] of Object.entries(spec.fields)) {
    const raw = input[key];
    if (raw === undefined || raw === null || raw === "") {
      if (required) return { error: check(undefined)[1] || "Fill in every field." };
      continue;
    }
    const [value, error] = check(raw);
    if (error) return { error };
    out[key] = value;
  }
  const problem = spec.check?.(out);
  if (problem) return { error: problem };
  return { value: { op, input: out } };
}

/** A POST /media/jobs body → {value: {quote_id}|{op, input}} or {error}. */
export function cleanJobBody(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return { error: "Send what to make." };
  if (body.quote_id != null) {
    if (!isQuoteId(body.quote_id)) return { error: "That price has expired. Check the price again." };
    return { value: { quote_id: body.quote_id } };
  }
  return cleanMediaRequest(body.op, body.input);
}

const UPLOAD_KINDS = ["image", "video", "audio"];
const UPLOAD_MIME_RE = /^(image|video|audio)\/[a-z0-9.+-]{1,60}$/i;
/** SVG is a document that can carry script, served back from our media hosts; nothing here needs it. */
const REFUSED_UPLOAD_MIMES = new Set(["image/svg+xml"]);
export const MAX_UPLOAD_BYTES = 500 * 1024 * 1024;

/** POST /assets/uploads body → {value:{kind, mime, bytes, thread_id?, lane?}} or {error}. */
export function cleanUploadBody(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return { error: "Send the file's details." };
  if (!UPLOAD_KINDS.includes(body.kind)) return { error: "Pick a picture, video or sound." };
  if (typeof body.mime !== "string" || !UPLOAD_MIME_RE.test(body.mime) || body.mime.split("/")[0].toLowerCase() !== body.kind) return { error: "That file type isn't supported." };
  if (REFUSED_UPLOAD_MIMES.has(body.mime.toLowerCase())) return { error: "SVG files can't be uploaded. Use PNG, JPEG or WebP." };
  if (!Number.isInteger(body.bytes) || body.bytes <= 0 || body.bytes > MAX_UPLOAD_BYTES) return { error: "That file is too large." };
  const value = { kind: body.kind, mime: body.mime.toLowerCase(), bytes: body.bytes };
  if (body.thread_id != null) {
    if (!isAssetId(body.thread_id)) return { error: "That chat can't be found." };
    value.thread_id = body.thread_id;
  }
  if (body.lane === "standard" || body.lane === "uncensored") value.lane = body.lane;
  return { value };
}

// ------------------------------------------------------------ public shapes
const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const str = (v, max = 200) => (typeof v === "string" && v ? v.slice(0, max) : null);

/** A short line saying what a job makes (from its input; never ids or codes). */
export function jobLabel(job) {
  const input = job?.input && typeof job.input === "object" ? job.input : {};
  const words = input.prompt || input.text || input.topic || input.instruction || input.background || "";
  const flat = String(words).replace(/\s+/g, " ").trim();
  if (flat) return flat.length > 80 ? `${flat.slice(0, 79)}…` : flat;
  return opTitle(job?.op);
}

/**
 * Studio's job row → what the browser gets: no user id, lease, attempts or
 * raw input. `label` is a short plain description.
 */
export function publicJob(j) {
  if (!j || typeof j !== "object" || !isMediaJobId(j.id)) return null;
  const status = JOB_STATUSES.includes(j.status) ? j.status : "queued";
  const progress = num(j.progress);
  return {
    id: j.id,
    kind: MEDIA_KINDS.includes(j.kind) ? j.kind : opKind(j.op),
    op: Object.hasOwn(MEDIA_OPS, j.op) ? j.op : null,
    status,
    progress: progress == null ? null : Math.max(0, Math.min(100, Math.round(progress))),
    label: jobLabel(j),
    asset_id: isAssetId(j.asset_id) ? j.asset_id : null,
    asset_ids: Array.isArray(j.asset_ids) ? j.asset_ids.filter(isAssetId) : undefined,
    parent_asset_id: isAssetId(j.parent_asset_id) ? j.parent_asset_id : null,
    quote_usd: num(j.quote_usd),
    max_usd: num(j.max_usd),
    cost_usd: num(j.cost_usd),
    error_code: str(j.error_code, 60),
    created_at: str(j.created_at, 40),
    finished_at: str(j.finished_at, 40),
  };
}

/** Studio's quote → the public quote. `limits` passes through (the pages bound their pickers by it). */
export function publicQuote(q) {
  if (!q || typeof q !== "object" || !isQuoteId(q.quote_id)) return null;
  return {
    quote_id: q.quote_id,
    price_usd: num(q.price_usd),
    max_usd: num(q.max_usd),
    needs_approval: q.needs_approval === true,
    limits: q.limits && typeof q.limits === "object" && !Array.isArray(q.limits) ? q.limits : null,
    expires_at: typeof q.expires_at === "string" ? q.expires_at.slice(0, 40) : null,
  };
}

const PUBLIC_ASSET_KEYS = ["id", "kind", "source", "status", "title", "prompt", "model", "mime", "bytes", "width", "height", "duration_s", "op", "voice", "parent_asset_id", "job_id", "thread_id", "created_at"];
const ASSET_KINDS = new Set(["image", "video", "audio", "document", "file"]);

/** Studio's asset row → the fields the pages read (no storage keys, no user id). */
export function publicAsset(a) {
  if (!a || typeof a !== "object" || !isAssetId(a.id)) return null;
  const out = {};
  for (const k of PUBLIC_ASSET_KEYS) if (a[k] !== undefined && a[k] !== null) out[k] = a[k];
  if (!ASSET_KINDS.has(out.kind)) out.kind = "file";
  return out;
}

// ------------------------------------------------------------ words
const ERROR_WORDS = lazyText({
  provider_failed: msg("agents:lib.media.error.providerFailed", "The service couldn't make it this time. Try again."),
  timeout: msg("agents:lib.media.error.timeout", "It took too long and was stopped. Try again."),
  refused: msg("agents:lib.media.error.refused", "This can't be made from that description. Try changing it."),
  not_available: msg("agents:lib.media.error.notAvailable", "This isn't available for this picture yet. No charge was made."),
  input_too_large: msg("agents:lib.media.error.inputTooLarge", "That file is too large for this."),
  cancelled: msg("agents:lib.media.error.cancelled", "Cancelled."),
});

/** One plain line for a job's state. */
export function jobStatusText(job) {
  if (!job) return "";
  switch (job.status) {
    case "quoted":
      return tx("agents:lib.media.status.quoted", "Waiting for your approval");
    case "queued":
      return tx("agents:lib.media.status.queued", "Waiting to start");
    case "running":
      return job.progress != null ? tx("agents:lib.media.status.runningProgress", "Working… {{progress}}%", { progress: job.progress }) : tx("agents:lib.media.status.running", "Working…");
    case "done":
      return tx("agents:lib.media.status.done", "Ready");
    case "cancelled":
      return tx("agents:lib.media.status.cancelled", "Cancelled");
    case "failed":
      return (Object.hasOwn(ERROR_WORDS, job.error_code) ? ERROR_WORDS[job.error_code] : null) || tx("agents:lib.media.status.failed", "It didn't work this time. Try again.");
    default:
      return "";
  }
}

/** A USD price in credits ("20 credits"), "Free" for 0, null when unknown; dollars while the rate is unknown. */
export function priceWords(usd, rate = knownCreditsRate()) {
  return formatCreditsFromUsd(usd, rate, { free: tx("agents:lib.media.free", "Free") });
}

/** Query string for GET /media/jobs (only known values). */
export function jobsQuery({ status, kind, cursor, limit } = {}) {
  const sp = new URLSearchParams();
  if (JOB_STATUSES.includes(status)) sp.set("status", status);
  if (MEDIA_KINDS.includes(kind)) sp.set("kind", kind);
  if (typeof cursor === "string" && /^[A-Za-z0-9_.:=+/-]{1,200}$/.test(cursor)) sp.set("cursor", cursor);
  const n = Number(limit);
  if (Number.isInteger(n) && n > 0) sp.set("limit", String(Math.min(50, n)));
  return sp.toString();
}

/** Query string for GET /assets (studio pages and the BFF). */
export function assetsQuery({ kind, op, q, cursor, limit } = {}) {
  const sp = new URLSearchParams();
  if (ASSET_KINDS.has(kind)) sp.set("kind", kind);
  if (typeof op === "string" && /^[a-z_]{1,40}(:fallback)?$/.test(op)) sp.set("op", op);
  const query = typeof q === "string" ? q.trim().slice(0, 200) : "";
  if (query) sp.set("q", query);
  if (typeof cursor === "string" && /^[A-Za-z0-9_.:=+/-]{1,200}$/.test(cursor)) sp.set("cursor", cursor);
  const n = Number(limit);
  if (Number.isInteger(n) && n > 0) sp.set("limit", String(Math.min(60, n)));
  return sp.toString();
}

// ------------------------------------------------------------ studio links
export const STUDIO_PATHS = {
  image: "/agentic-chat/studio/image",
  video: "/agentic-chat/studio/video",
  audio: "/agentic-chat/studio/audio",
};

/** Studios closed by the user (2026-12-15): their pages redirect to Agentic Chat
    (lib/routing/studio-redirect.js), so nothing links to them. */
export const CLOSED_STUDIOS = new Set(["image", "audio", "video"]);

/** Media Studio pages on (build-time flag). */
export const isMediaStudioEnabled = () => process.env.NEXT_PUBLIC_MEDIA_STUDIO === "1";

/** "Open in studio" for an asset of `kind` (image|video|audio), or null. */
export function openInStudioHref(kind, assetId) {
  const base = CLOSED_STUDIOS.has(kind) ? null : STUDIO_PATHS[kind];
  if (!base || !isAssetId(assetId)) return null;
  return `${base}?asset=${encodeURIComponent(assetId)}`;
}

/** Image → Video Studio, photo-to-video with that picture. */
export const animateHref = (assetId) => (!CLOSED_STUDIOS.has("video") && isAssetId(assetId) ? `${STUDIO_PATHS.video}?photo=${encodeURIComponent(assetId)}` : null);
/** Audio → Video Studio, "use as voice-over" with that sound. */
export const voiceOverHref = (assetId) => (!CLOSED_STUDIOS.has("video") && isAssetId(assetId) ? `${STUDIO_PATHS.video}?audio=${encodeURIComponent(assetId)}` : null);

/**
 * The sidebar's classic "Image Studio" / "Audio Studio" rows open the new
 * pages for signed-in members when the flag is on; else null (the classic
 * flyout, unchanged).
 */
export function studioMenuHref(menuId, { signedIn, enabled = isMediaStudioEnabled() } = {}) {
  if (!enabled || !signedIn || CLOSED_STUDIOS.has(menuId)) return null;
  return menuId === "image" ? STUDIO_PATHS.image : menuId === "audio" ? STUDIO_PATHS.audio : null;
}
