/**
 * The server's tool history (GET /api/tools/history, recorded by
 * lib/tools-hub/server/run.js) as History panel entries, merged with this browser's list.
 *
 * Studio's answer shape is not pinned down, so records are read loosely: camelCase or
 * snake_case, `{data: [...]}` or a bare array. A record that can't be read is left out,
 * and the panel still has this browser's list.
 *
 * There is no server delete. Delete and Clear all hide server runs in this browser
 * (a list of run ids and a "cleared before" time); Undo shows them again.
 */

import { videoPlaybackUrl } from "@/lib/chat/video-job";
import { historyTitle, runKind } from "./history";
import { safeFileUrl, safeLinkUrl, safeMediaUrl } from "./urls";

/** The merged list shows this many at most. */
export const MERGED_LIMIT = 50;
const HIDDEN_MAX = 200;

const pick = (o, ...names) => {
  for (const n of names) if (o?.[n] !== undefined && o[n] !== null) return o[n];
  return undefined;
};
const keepable = (v) => typeof v === "string" || typeof v === "boolean" || (typeof v === "number" && Number.isFinite(v));
const ASSET_ROUTE = (id) => `/api/agentic/v2/assets/${encodeURIComponent(id)}`;
/** The CDN link the recorder saves: <base>/agentic/<userId>/<asset id>. */
const CDN_ASSET = /\/agentic\/[^/]+\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

/** The records in an answer, whatever it wraps them in. */
export function recordsOf(body) {
  if (Array.isArray(body)) return body;
  const list = pick(body, "data", "items", "runs", "results");
  if (Array.isArray(list)) return list;
  return Array.isArray(list?.data) ? list.data : [];
}

/** A saved media link, through our own asset route when it names one (the signed link is made per request). */
function mediaLink(item, fallbackMime) {
  const raw = typeof item === "string" ? { url: item } : item ?? {};
  const assetId = typeof raw.asset_id === "string" ? raw.asset_id : CDN_ASSET.exec(String(raw.url ?? ""))?.[1];
  const url = assetId ? ASSET_ROUTE(assetId) : safeMediaUrl(raw.url);
  if (!url) return null;
  return { url, mime: typeof raw.mime === "string" ? raw.mime : fallbackMime, ...(assetId ? { asset_id: assetId } : {}) };
}

const mediaList = (list, single, mime) =>
  (Array.isArray(list) ? list : single ? [single] : []).map((m) => mediaLink(m, mime)).filter(Boolean);

/** The gateway video id in a tool job id (`v1.<slug>.<base64url id>`), or null. */
export function videoIdFromJob(jobId) {
  const m = /^v1\.[a-z0-9-]+\.([A-Za-z0-9_-]+)$/.exec(String(jobId ?? ""));
  if (!m) return null;
  try {
    const b64 = m[1].replace(/-/g, "+").replace(/_/g, "/");
    const id = atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4));
    return id.startsWith("video_") ? id : null;
  } catch {
    return null;
  }
}

/** A recorded run's output_data as the snapshot the panel replays (history.js snapshotRun's shape). */
export function snapshotFromOutput(output, model = null) {
  const o = output && typeof output === "object" ? output : {};
  const texts = Array.isArray(o.texts) ? o.texts.map((t) => (typeof t === "string" ? t : "")) : typeof o.text === "string" ? [o.text] : [];
  const sources = (Array.isArray(o.sources) ? o.sources : []).filter((s) => typeof s?.title === "string" && safeLinkUrl(s.url)).map(({ title, url }) => ({ title, url }));
  const files = (Array.isArray(o.files) ? o.files : [])
    .map((f) => ({ name: typeof f?.name === "string" ? f.name : "file", mime: typeof f?.mime === "string" ? f.mime : "application/octet-stream", url: safeFileUrl(f?.url) }))
    .filter((f) => f.url);
  const videoId = o.job?.kind === "video" ? videoIdFromJob(o.job.id) : null;
  const video = o.video ? mediaLink(o.video, "video/mp4") : videoId ? { url: videoPlaybackUrl(videoId, { safe: true }), mime: "video/mp4" } : null;
  return {
    model: typeof model === "string" ? model : null,
    texts,
    sources,
    images: mediaList(o.images, o.image, "image/png"),
    audios: mediaList(o.audios, o.audio, "audio/mpeg"),
    files,
    media: video ? { kind: "video", ...video } : null,
  };
}

const hasContent = (s) => s.texts.some((t) => t.trim()) || s.images.length || s.audios.length || s.files.length || Boolean(s.media);

/**
 * One server record as a panel entry, or null (not finished, another tool, unreadable, empty).
 * @param {object} record
 * @param {{slug:string, fields?:object[], toolName?:string}} tool
 */
export function entryFromRecord(record, { slug, fields, toolName }) {
  const runId = pick(record, "runId", "run_id", "id");
  if (typeof runId !== "string" && typeof runId !== "number") return null;
  const recordSlug = pick(record, "slug", "toolSlug", "tool_slug");
  if (recordSlug !== undefined && recordSlug !== slug) return null;
  const status = pick(record, "status");
  if (status !== undefined && status !== "done") return null;
  const at = Date.parse(pick(record, "createdAt", "created_at", "completedAt", "completed_at") ?? "");
  if (!Number.isFinite(at)) return null;
  const snap = snapshotFromOutput(pick(record, "outputData", "output_data"), pick(record, "modelUsed", "model_used"));
  if (!hasContent(snap)) return null;
  const rawValues = pick(record, "inputValues", "input_values");
  const values = Object.fromEntries(Object.entries(rawValues && typeof rawValues === "object" ? rawValues : {}).filter(([, v]) => keepable(v)));
  const { title, details } = historyTitle({ fields, values, snap, files: [], toolName });
  return { id: `srv:${runId}`, at, title, ...(details.length ? { details } : {}), kind: runKind(snap), values, run: snap, runId: String(runId), server: true };
}

/** Server runs this browser hid: {ids, clearedAt}. */
const hiddenKey = (userId, slug) => `tools-hub:history-hidden:${userId ?? "anon"}:${slug}`;

function storage() {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function loadHidden(userId, slug) {
  try {
    const v = JSON.parse(storage()?.getItem(hiddenKey(userId, slug)) ?? "null");
    return { ids: Array.isArray(v?.ids) ? v.ids.filter((x) => typeof x === "string") : [], clearedAt: Number.isFinite(v?.clearedAt) ? v.clearedAt : null };
  } catch {
    return { ids: [], clearedAt: null };
  }
}

function saveHidden(userId, slug, hidden) {
  try {
    storage()?.setItem(hiddenKey(userId, slug), JSON.stringify({ ids: hidden.ids.slice(-HIDDEN_MAX), clearedAt: hidden.clearedAt }));
  } catch {
    /* full or blocked: the run shows again next time */
  }
}

export function hideRun(userId, slug, runId) {
  const h = loadHidden(userId, slug);
  if (runId && !h.ids.includes(runId)) saveHidden(userId, slug, { ...h, ids: [...h.ids, runId] });
}

export function unhideRun(userId, slug, runId) {
  const h = loadHidden(userId, slug);
  saveHidden(userId, slug, { ...h, ids: h.ids.filter((x) => x !== runId) });
}

/** Clear all: every server run up to `at` stays hidden, and the listed ones (`ids`) whatever the server's clock says. */
export function hideRunsBefore(userId, slug, at = Date.now(), ids = []) {
  saveHidden(userId, slug, { ids: ids.filter((x) => typeof x === "string"), clearedAt: at });
}

/** How far apart a server record and an older browser entry (saved before entries kept the run id) can be and still be one run. A video is saved here when its job ends, minutes after the server records it. */
export const SAME_RUN_MS = 15 * 60_000;

/** A browser entry saved without a run id that is this server run: same title, close in time. */
const sameOldRun = (local, e) => local.some((l) => !l.runId && l.title === e.title && Math.abs(l.at - e.at) <= SAME_RUN_MS);

/**
 * This browser's entries plus the server's, newest first. A run in both is listed once
 * (this browser's copy: it keeps uploads and media the server doesn't).
 */
export function mergeHistory(local, server, hidden = { ids: [], clearedAt: null }) {
  const localRuns = new Set(local.map((e) => e.runId).filter(Boolean));
  const hiddenIds = new Set(hidden.ids);
  const fromServer = server.filter(
    (e) => !localRuns.has(e.runId) && !hiddenIds.has(e.runId) && !(hidden.clearedAt && e.at <= hidden.clearedAt) && !sameOldRun(local, e),
  );
  if (!fromServer.length) return local;
  const seen = new Set();
  return [...local, ...fromServer]
    .filter((e) => !seen.has(e.id) && seen.add(e.id))
    .sort((a, b) => b.at - a.at)
    .slice(0, MERGED_LIMIT);
}
