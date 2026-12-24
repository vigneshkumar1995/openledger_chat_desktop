/**
 * Tool run history, from two sources:
 *
 * - The server: GET /api/tools/history returns the signed-in user's recorded runs
 *   (historyUrl / fetchToolHistory); server-history.js turns them into entries.
 * - This browser: the recent runs for one tool, per signed-in user, kept in
 *   localStorage (loadHistory / addHistory / removeHistory / clearHistory).
 * The History panel lists both, merged by run id (a run made here is listed once).
 *
 * The browser list holds text and lasting links only. Media that would not last
 * (inline data: audio, a tab's blob: links) and the small copy of an uploaded
 * photo go to IndexedDB first (history-media.js) and the entry names them by `ref`.
 */

import { tx } from "@/lib/i18n/translate";

export const historyUrl = (params = {}) => {
  const qs = new URLSearchParams();
  if (params.page) qs.set("page", String(params.page));
  if (params.slug) qs.set("slug", params.slug);
  const str = qs.toString();
  return str ? `/api/tools/history?${str}` : "/api/tools/history";
};

/**
 * Fetches the signed-in user's tool run history from GET /api/tools/history.
 *
 * @param {{ page?: number, slug?: string, signal?: AbortSignal }} [opts]
 * @returns {Promise<{ data: object[], pagination: { total: number, currentPage: number, totalPages: number, hasNextPage: boolean } }>}
 */
export async function fetchToolHistory({ page = 1, slug, signal } = {}) {
  const res = await fetch(historyUrl({ page, slug }), {
    credentials: "include",
    signal,
    headers: { "Cache-Control": "no-store" },
  });

  if (!res.ok) {
    const body = await res.json().catch(() => null);
    const message = body?.message ?? body?.error?.message ?? tx("tools:history.loadFailed", "Could not load tool history.");
    const code = body?.code ?? body?.error?.code ?? "upstream_failed";
    throw Object.assign(new Error(message), { code, status: res.status });
  }

  return res.json();
}

export const HISTORY_LIMIT = 20;
/** Without IndexedDB, an inline data: link this small still goes in the list itself. */
const MAX_INLINE_BYTES = 200_000;
const TITLE_MAX = 80;
const MAX_DETAILS = 3;

const key = (userId, slug) => `tools-hub:history:${userId ?? "anon"}:${slug}`;
const keepable = (v) => typeof v === "string" || typeof v === "boolean" || (typeof v === "number" && Number.isFinite(v));

function storage() {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

/**
 * A media item worth keeping: a lasting link, one moved to the media store (`ref`),
 * or a small data: link. A blob: link dies with the tab.
 */
const durable = (item) => {
  if (typeof item?.ref === "string") return true;
  if (typeof item?.url !== "string" || item.url.startsWith("blob:")) return false;
  return !item.url.startsWith("data:") || item.url.length <= MAX_INLINE_BYTES;
};
const durableList = (list) => (Array.isArray(list) ? list.filter(durable) : []);

/** The part of a finished run worth replaying. */
export function snapshotRun(run) {
  return {
    model: run.model ?? null,
    texts: run.texts ?? [],
    sources: run.sources ?? [],
    images: durableList(run.images),
    audios: durableList(run.audios),
    files: durableList(run.files),
    media: run.media && durable(run.media) ? run.media : null,
  };
}

const hasContent = (s) => s.texts.some((t) => t.trim()) || s.images.length || s.audios.length || s.files.length || Boolean(s.media);

/** A saved snapshot as the run object workspaces render. */
export const runFromSnapshot = (snap) => ({ phase: "done", gate: null, error: null, sawDone: true, job: null, progress: null, ...snap });

/** What the run made, for the row's picture: image, video, audio, file, text (agent runs say so themselves). */
export function runKind(run) {
  if (run.images?.length) return "image";
  if (run.media?.kind === "video") return "video";
  if (run.audios?.length || run.media?.kind === "audio") return "audio";
  if (run.files?.length && !run.texts?.some((t) => t.trim())) return "file";
  return "text";
}

const TEXT_TYPES = new Set(["text", "textarea", "url"]);
const CHOICE_TYPES = new Set(["select", "segmented"]);

/** The fields a person writes in. A tool without one has no prompt to put back. */
export const promptFields = (fields) => (fields ?? []).filter((f) => TEXT_TYPES.has(f.type));
export const hasPrompt = (fields) => promptFields(fields).length > 0;

const oneLine = (text) => String(text).trim().replace(/\s+/g, " ");
const clip = (line) => (line.length > TITLE_MAX ? `${line.slice(0, TITLE_MAX - 3)}…` : line);
const optionOf = (field, value) => field.options?.find((o) => String(o.value) === String(value)) ?? null;
const isDefault = (field, value) => {
  const fallback = field.default !== undefined && optionOf(field, field.default) ? field.default : field.options?.[0]?.value;
  return String(value) === String(fallback);
};

/** A choice as words: its option label, with the field's name in front when the label is just a number ("How many: 2"). */
function choiceWords(field, value) {
  const label = optionOf(field, value)?.label ?? (value === undefined || value === null ? "" : String(value));
  if (!String(label).trim()) return null;
  return /^\d+([.,]\d+)?$/.test(String(label).trim()) && field.label ? `${field.label}: ${label}` : String(label);
}

/** Every choice made in the form, in field order, as words. */
export function choiceLabels(fields, values) {
  return (fields ?? []).filter((f) => CHOICE_TYPES.has(f.type)).map((f) => choiceWords(f, values?.[f.id])).filter(Boolean);
}

/** The choices that differ from the tool's defaults, for the row's second line. */
function changedChoices(fields, values) {
  return (fields ?? [])
    .filter((f) => CHOICE_TYPES.has(f.type) && values && f.id in values && !isDefault(f, values[f.id]))
    .map((f) => choiceWords(f, values[f.id]))
    .filter(Boolean);
}

/** Names of the files picked in the form (they are never kept, their names are). */
export function fileNames(fields, values) {
  const names = [];
  for (const f of fields ?? []) {
    const v = values?.[f.id];
    for (const file of Array.isArray(v) ? v : v ? [v] : []) if (typeof file?.name === "string" && file.name.trim()) names.push(file.name.trim());
  }
  return names;
}

/** Before tools passed their fields: the first text value, else the answer's first line. */
function legacyTitle(values, snap) {
  const text = Object.values(values).find((v) => typeof v === "string" && v.trim()) ?? snap.texts.find((t) => t.trim()) ?? "";
  return clip(oneLine(text)) || tx("tools:history.untitled", "Untitled run");
}

/**
 * The row's name: what the person wrote; else the choices they made ("Light grey studio",
 * not the stored value "grey"); else the file they uploaded; else the answer's first line;
 * else the tool's name. `details` is the second line: changed choices the title does not already say.
 */
export function historyTitle({ fields, values = {}, snap, files = [], toolName }) {
  if (!fields) return { title: legacyTitle(values, snap), details: [] };
  const prompt = promptFields(fields)
    .map((f) => values[f.id])
    .find((v) => typeof v === "string" && v.trim());
  const changed = changedChoices(fields, values).slice(0, MAX_DETAILS);
  if (prompt) return { title: clip(oneLine(prompt)), details: changed };
  const choices = choiceLabels(fields, values);
  if (choices.length) return { title: clip(choices.join(" · ")), details: [] };
  if (files.length) return { title: clip(files.join(", ")), details: [] };
  const answer = snap.texts.find((t) => t.trim());
  if (answer) return { title: clip(oneLine(answer)), details: [] };
  return { title: toolName || tx("tools:history.untitled", "Untitled run"), details: [] };
}

/** `<time36>-<random>`: the media store reads the time back to leave a save in progress alone. */
export function newHistoryId(now = Date.now()) {
  return `${now.toString(36)}-${Math.random().toString(36).slice(2, 7) || "0"}`;
}

/** When an entry was made, from its id (null for ids made before ids carried it). */
export function historyIdTime(id) {
  const [time, rest] = String(id).split("-");
  if (rest === undefined) return null;
  const at = parseInt(time, 36);
  return Number.isFinite(at) ? at : null;
}

const validEntry = (e) => e && typeof e.id === "string" && e.run && Array.isArray(e.run.texts);

export function loadHistory(userId, slug) {
  try {
    const parsed = JSON.parse(storage()?.getItem(key(userId, slug)) ?? "null");
    return Array.isArray(parsed) ? parsed.filter(validEntry) : [];
  } catch {
    return [];
  }
}

function write(userId, slug, entries) {
  try {
    storage()?.setItem(key(userId, slug), JSON.stringify(entries));
    return true;
  } catch {
    return false;
  }
}

/** Writes the list, dropping the oldest until it fits; returns what was written. */
function writeFitting(userId, slug, list) {
  let next = list.slice(0, HISTORY_LIMIT);
  while (next.length > 1 && !write(userId, slug, next)) next = next.slice(0, -1);
  if (next.length === 1) write(userId, slug, next);
  return next;
}

/**
 * Saves a finished run at the front of the list; returns the new list (unchanged when
 * there is nothing to keep). Pass the tool's `fields` (and `toolName`) for a readable title.
 * `threadId`: an agent run, which its Agentic Chat thread holds in full.
 * `uploads`: {fieldId: slot} for uploads kept in the media store.
 * `runId`: the id the server saved this run under, so its copy there isn't listed twice.
 */
export function addHistory(userId, slug, { id, values, run, fields, files, toolName, kind, threadId, uploads, runId, now = Date.now() }) {
  const snap = snapshotRun(run);
  const current = loadHistory(userId, slug);
  if (!hasContent(snap) && !threadId) return current;
  const inputs = Object.fromEntries(Object.entries(values ?? {}).filter(([, v]) => keepable(v)));
  const { title, details } = historyTitle({ fields, values: inputs, snap, files: files ?? fileNames(fields, values), toolName });
  const entry = {
    id: id ?? newHistoryId(now),
    at: now,
    title,
    ...(details.length ? { details } : {}),
    kind: kind ?? runKind(snap),
    values: inputs,
    run: snap,
    ...(threadId ? { threadId } : {}),
    ...(runId ? { runId } : {}),
    ...(uploads && Object.keys(uploads).length ? { uploads } : {}),
  };
  return writeFitting(userId, slug, [entry, ...current.filter((e) => e.id !== entry.id)]);
}

export function removeHistory(userId, slug, id) {
  const next = loadHistory(userId, slug).filter((e) => e.id !== id);
  write(userId, slug, next);
  return next;
}

/** Undo for a delete: the entry goes back where it was (when it is not there already). */
export function restoreHistory(userId, slug, entry, index = 0) {
  const current = loadHistory(userId, slug);
  if (!validEntry(entry) || current.some((e) => e.id === entry.id)) return current;
  const next = [...current];
  next.splice(Math.max(0, Math.min(index, next.length)), 0, entry);
  return writeFitting(userId, slug, next);
}

export function clearHistory(userId, slug) {
  try {
    storage()?.removeItem(key(userId, slug));
  } catch {
    /* nothing to clear */
  }
  return [];
}

/** `t`: the component's t() when it renders the label; tx() otherwise. */
export function timeAgo(at, now = Date.now(), t = tx) {
  const s = Math.max(0, Math.round((now - at) / 1000));
  if (s < 60) return t("tools:history.ago.now", "Just now");
  const m = Math.round(s / 60);
  if (m < 60) return t("tools:history.ago.minutes", "{{n}} min ago", { n: m });
  const h = Math.round(m / 60);
  if (h < 24) return t("tools:history.ago.hours", "{{n}} h ago", { n: h });
  const d = Math.round(h / 24);
  return d < 7 ? t("tools:history.ago.days", "{{n}} d ago", { n: d }) : new Date(at).toLocaleDateString();
}

/** The list's sections: "Today", "Yesterday", "Earlier" (by the reader's calendar, not 24-hour blocks). */
export function dayGroup(at, now = Date.now()) {
  const n = new Date(now);
  const today = new Date(n.getFullYear(), n.getMonth(), n.getDate()).getTime();
  if (at >= today) return "Today";
  const yesterday = new Date(n.getFullYear(), n.getMonth(), n.getDate() - 1).getTime();
  return at >= yesterday ? "Yesterday" : "Earlier";
}

/** Entries in their day sections, newest first, empty sections left out. */
export function groupByDay(entries, now = Date.now()) {
  const groups = [];
  for (const e of entries) {
    const label = dayGroup(e.at, now);
    const last = groups[groups.length - 1];
    if (last?.label === label) last.entries.push(e);
    else groups.push({ label, entries: [e] });
  }
  return groups;
}
