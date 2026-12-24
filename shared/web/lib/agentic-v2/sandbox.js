/**
 * Code tasks (R3 sandbox, contract X4): run events → the task panel's state. Pure.
 * ------------------------------------------------------------------
 * The agent service sends, beside the usual run events:
 *   SANDBOX_STARTED {sandbox_id}
 *   SANDBOX_EXEC    {lang, code_preview ≤ 2,000 chars}
 *   SANDBOX_OUTPUT  {stream: "stdout"|"stderr", text ≤ 4 KB}
 *   SANDBOX_FILE    {id, kind, name, url}
 *   SANDBOX_USAGE   {wall_seconds, cost_usd} one command's (or browse step's) own numbers
 *   SANDBOX_STOPPED {reason, wall_seconds, cost_usd}
 *   TASK_PROGRESS   {task_id, step, of, label}
 * Time and cost: the sum of SANDBOX_USAGE; SANDBOX_STOPPED's totals only
 * when a run sent no SANDBOX_USAGE (an older agent).
 * After a reload the same events come back from the turn's saved "sandbox"
 * card ({kind: "sandbox", data: {events}}): taskFromStoredEvents.
 * reducer.js keeps one `sandbox` object per run with `reduceSandbox`; a turn's
 * runs (approval continuations) are merged by `taskView`.
 *
 * Output can stream fast, so everything here is bounded: the kept output
 * is the newest OUTPUT_KEEP_CHARS characters in at most MAX_CHUNKS chunks
 * (consecutive lines of one stream are joined), the code list and the file
 * list are capped, and every string is clipped. The panel renders a smaller
 * tail still (OUTPUT_SHOW_CHARS). Credentials in code and output are hidden
 * here, once per event, never in a render.
 */

import { LIBRARY_PATH } from "@/lib/agentic-chat/constants";
import { tx } from "@/lib/i18n/translate";
import { msg } from "@/lib/i18n/msg";
import { lazyText } from "./lazy-text";
import { guardText, redactSecrets } from "./display-guard";
import { isDocumentId, safeHttpUrl } from "./documents";
import { officeEditorHref, OPEN_LABEL } from "@/components/agentic-v2/office/office-links";

export const SANDBOX_EVENT_TYPES = Object.freeze(["SANDBOX_STARTED", "SANDBOX_EXEC", "SANDBOX_OUTPUT", "SANDBOX_FILE", "SANDBOX_USAGE", "SANDBOX_STOPPED", "TASK_PROGRESS"]);
const SANDBOX_EVENTS = new Set(SANDBOX_EVENT_TYPES);

export const CODE_MAX = 2_000;
export const OUTPUT_TEXT_MAX = 4_096;
export const OUTPUT_KEEP_CHARS = 24_000;
export const OUTPUT_SHOW_CHARS = 8_000;
export const MAX_CHUNKS = 400;
export const MAX_EXECS = 30;
export const MAX_FILES = 50;
export const MAX_STEPS = 50;
export const MAX_STORED_EVENTS = 2_000;
const LABEL_MAX = 200;
const NAME_MAX = 160;

/** `map[key]` only when it is the map's own entry ("__proto__" or "constructor" off the wire read the prototype's). */
export const ownValue = (map, key) => (typeof key === "string" && Object.prototype.hasOwnProperty.call(map, key) ? map[key] : undefined);
const clip = (s, n) => (typeof s === "string" ? (s.length > n ? s.slice(0, n) : s) : "");
const num = (x) => (typeof x === "number" && Number.isFinite(x) && x >= 0 ? x : null);
const plainLabel = (s) => guardText(clip(String(s ?? "").replace(/\s+/g, " ").trim(), LABEL_MAX));

export function initialSandbox() {
  return {
    sandboxIds: [],
    status: "running", // running | stopped
    taskId: null,
    steps: [], // {step, of, label}, by step number
    execs: [], // {n, lang, code}
    execCount: 0,
    output: { chunks: [], chars: 0, dropped: 0 }, // chunks: {stream, text}
    files: [], // {id, kind, name, url}
    stop: null, // {reason, wall_seconds, cost_usd}
    wallSeconds: 0,
    costUsd: 0,
    // Per-command sums (SANDBOX_USAGE) and the stop totals (SANDBOX_STOPPED, the fallback).
    usage: { seen: false, wall: 0, cost: 0 },
    stopTotals: { wall: 0, cost: 0 },
    startedAt: null,
  };
}

/** Append one output piece, keeping the newest OUTPUT_KEEP_CHARS characters in ≤ MAX_CHUNKS chunks. */
export function appendOutput(output, stream, text) {
  const piece = clip(text, OUTPUT_TEXT_MAX);
  if (!piece) return output;
  const st = stream === "stderr" ? "stderr" : "stdout";
  const chunks = output.chunks.slice();
  const last = chunks[chunks.length - 1];
  if (last && last.stream === st && last.text.length + piece.length <= OUTPUT_TEXT_MAX * 2) chunks[chunks.length - 1] = { stream: st, text: last.text + piece };
  else chunks.push({ stream: st, text: piece });
  let chars = output.chars + piece.length;
  let dropped = output.dropped;
  while (chunks.length > MAX_CHUNKS || chars > OUTPUT_KEEP_CHARS) {
    const first = chunks[0];
    const over = chars - OUTPUT_KEEP_CHARS;
    if (chunks.length <= MAX_CHUNKS && over > 0 && over < first.text.length) {
      chunks[0] = { stream: first.stream, text: first.text.slice(over) };
      chars -= over;
      dropped += over;
    } else {
      chunks.shift();
      chars -= first.text.length;
      dropped += first.text.length;
    }
  }
  return { chunks, chars, dropped };
}

/** A file the task made, as the panel may use it (an id and a name; a link only when it is http(s) or this site's own path). */
export function cleanFile(f) {
  if (!f || typeof f !== "object") return null;
  const id = typeof f.id === "string" && f.id.length <= 128 ? f.id : null;
  const name = guardText(clip(String(f.name ?? "").trim(), NAME_MAX));
  if (!id || !name) return null;
  const kind = typeof f.kind === "string" && /^[a-z_]{1,24}$/.test(f.kind) ? f.kind : "file";
  return { id, kind, name, url: safeLink(f.url) };
}

/** http(s) URLs and same-site paths ("/api/…"), nothing else (no javascript:, no //host). */
export function safeLink(url) {
  if (typeof url !== "string" || !url) return null;
  if (url.startsWith("/") && !url.startsWith("//") && !url.includes("\\")) return url;
  return safeHttpUrl(url);
}

/** Time and cost shown: the commands' own numbers, else (none sent) the stop totals. */
function setTotals(sb) {
  if (sb.usage?.seen) {
    sb.wallSeconds = sb.usage.wall;
    sb.costUsd = sb.usage.cost;
  } else {
    sb.wallSeconds = sb.stopTotals?.wall ?? 0;
    sb.costUsd = sb.stopTotals?.cost ?? 0;
  }
}

/**
 * Apply one SANDBOX_* or TASK_PROGRESS event.
 * @param {ReturnType<typeof initialSandbox>|null} prev
 */
export function reduceSandbox(prev, event) {
  const sb = prev ? { ...prev } : { ...initialSandbox(), startedAt: event.ts || null };
  switch (event.type) {
    case "SANDBOX_STARTED":
      if (typeof event.sandbox_id === "string" && !sb.sandboxIds.includes(event.sandbox_id)) sb.sandboxIds = [...sb.sandboxIds, event.sandbox_id].slice(-10);
      sb.status = "running";
      break;
    case "SANDBOX_EXEC": {
      sb.execCount += 1;
      const lang = typeof event.lang === "string" && /^[a-z0-9_+-]{1,16}$/i.test(event.lang) ? event.lang.toLowerCase() : "code";
      sb.execs = [...sb.execs, { n: sb.execCount, lang, code: redactSecrets(clip(event.code_preview, CODE_MAX)) }].slice(-MAX_EXECS);
      sb.status = "running";
      break;
    }
    case "SANDBOX_OUTPUT":
      if (typeof event.text === "string" && event.text) sb.output = appendOutput(sb.output, event.stream, redactSecrets(clip(event.text, OUTPUT_TEXT_MAX)));
      break;
    case "SANDBOX_FILE": {
      const file = cleanFile(event);
      if (file) {
        const at = sb.files.findIndex((x) => x.id === file.id);
        if (at >= 0) sb.files = sb.files.map((x, i) => (i === at ? file : x));
        else if (sb.files.length < MAX_FILES) sb.files = [...sb.files, file];
      }
      break;
    }
    case "SANDBOX_USAGE": {
      const u = sb.usage || { seen: false, wall: 0, cost: 0 };
      sb.usage = { seen: true, wall: u.wall + (num(event.wall_seconds) ?? 0), cost: u.cost + (num(event.cost_usd) ?? 0) };
      setTotals(sb);
      break;
    }
    case "SANDBOX_STOPPED": {
      const wall = num(event.wall_seconds) ?? 0;
      const cost = num(event.cost_usd) ?? 0;
      sb.stop = { reason: typeof event.reason === "string" ? clip(event.reason, 40) : null, wall_seconds: wall, cost_usd: cost };
      // One run may use more than one sandbox: the totals add up.
      const t = sb.stopTotals || { wall: 0, cost: 0 };
      sb.stopTotals = { wall: t.wall + wall, cost: t.cost + cost };
      setTotals(sb);
      sb.status = "stopped";
      break;
    }
    case "TASK_PROGRESS": {
      if (typeof event.task_id === "string" && event.task_id) sb.taskId = clip(event.task_id, 64);
      const step = Number.isInteger(event.step) && event.step >= 0 ? event.step : null;
      if (step === null) break;
      const of = Number.isInteger(event.of) && event.of >= step ? event.of : null;
      const row = { step, of, label: plainLabel(event.label) };
      const others = sb.steps.filter((x) => x.step !== step);
      sb.steps = [...others, row].sort((a, b) => a.step - b.step).slice(-MAX_STEPS);
      break;
    }
    default:
      return prev;
  }
  return sb;
}

/**
 * A step's line in the task panel: "Step 2 of 4" and its label. Step 0 is the
 * task getting ready ("Starting"), never "Step 0 of N"; a label that only
 * says "Starting" again is not repeated.
 */
export function stepLine(s) {
  const label = s?.label || "";
  if (!s || s.step === 0) return { heading: tx("agents:lib.sandbox.starting", "Starting"), label: /^starting\b\W*$/i.test(label.trim()) ? "" : label };
  return { heading: s.of ? tx("agents:lib.sandbox.stepOf", "Step {{step}} of {{total}}", { step: s.step, total: s.of }) : tx("agents:lib.sandbox.step", "Step {{step}}", { step: s.step }), label };
}

/** "45 s", "3 min", "1 min 20 s", "1 h 5 min". */
export function formatDuration(seconds) {
  const s = Math.max(0, Math.round(Number(seconds) || 0));
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  if (m < 60) return s % 60 ? `${m} min ${s % 60} s` : `${m} min`;
  const h = Math.floor(m / 60);
  return m % 60 ? `${h} h ${m % 60} min` : `${h} h`;
}

const STOPPED = msg("agents:lib.sandbox.stop.stopped", "Stopped");
const FINISHED = msg("agents:lib.sandbox.stop.finished", "Finished");
const OUT_OF_TIME = msg("agents:lib.sandbox.stop.outOfTime", "Stopped: it ran out of time");
const LIMIT = msg("agents:lib.sandbox.stop.limit", "Stopped: you've reached today's limit");
const PROBLEM = msg("agents:lib.sandbox.stop.problem", "Stopped after a problem");
const REASONS = lazyText({
  user: STOPPED,
  stopped: STOPPED,
  done: FINISHED,
  finished: FINISHED,
  completed: FINISHED,
  idle: FINISHED,
  timeout: OUT_OF_TIME,
  deadline: OUT_OF_TIME,
  limit_reached: LIMIT,
  limit: LIMIT,
  error: PROBLEM,
  failed: PROBLEM,
});
export const stopReasonText = (reason) => ownValue(REASONS, reason) || tx(FINISHED.key, FINISHED.defaultValue);

const singleViews = new WeakMap();

/**
 * A turn's runs → the task panel's view, or null when no run used a sandbox.
 * `runs` are reducer RunStates; the view is rebuilt only when a run changes
 * (view-cache.js keeps the turn view while its runs are the same objects).
 */
export function taskView(runs) {
  const list = (runs || []).filter((r) => r && r.sandbox);
  if (!list.length) return null;
  if (list.length === 1) {
    // The same object while the sandbox and the run's status are unchanged, so
    // answer text streaming in the same run doesn't re-render the panel.
    const sb = list[0].sandbox;
    const hit = singleViews.get(sb);
    if (hit && hit.status === list[0].status) return hit.view;
    const view = { ...sb, running: sb.status === "running" && list[0].status === "running", runEnded: list[0].status !== "running" };
    singleViews.set(sb, { status: list[0].status, view });
    return view;
  }
  const merged = list.map((r) => r.sandbox).reduce((a, b) => ({
    ...b,
    sandboxIds: [...new Set([...a.sandboxIds, ...b.sandboxIds])],
    taskId: b.taskId || a.taskId,
    steps: b.steps.length ? b.steps : a.steps,
    execs: [...a.execs, ...b.execs].slice(-MAX_EXECS),
    execCount: a.execCount + b.execCount,
    output: b.output.chunks.length ? b.output : a.output,
    // Unsaved files (temporary chats, "unsaved-<n>") are numbered per run: never merged across runs.
    files: [...a.files, ...b.files.filter((f) => isUnsavedId(f.id) || !a.files.some((x) => x.id === f.id))].slice(0, MAX_FILES),
    wallSeconds: a.wallSeconds + b.wallSeconds,
    costUsd: a.costUsd + b.costUsd,
    startedAt: a.startedAt || b.startedAt,
  }));
  const last = list[list.length - 1];
  return { ...merged, running: last.sandbox.status === "running" && last.status === "running", runEnded: last.status !== "running" };
}

const isUnsavedId = (id) => typeof id === "string" && id.startsWith("unsaved");

/**
 * A saved "sandbox" card's events (runs/persist.py: one run's SANDBOX_* and
 * TASK_PROGRESS events, output already joined) → that run's sandbox state,
 * through the same reducer as live events. Null when there are none.
 */
export function sandboxFromStoredEvents(events) {
  if (!Array.isArray(events) || !events.length) return null;
  let sb = null;
  for (const e of events.slice(0, MAX_STORED_EVENTS)) {
    if (!e || typeof e !== "object" || !SANDBOX_EVENTS.has(e.type)) continue;
    sb = reduceSandbox(sb, e) ?? sb;
  }
  return sb;
}

/**
 * A turn's saved "sandbox" cards (one per run: {kind: "sandbox", data: {events}})
 * → the task panel's view after a reload, merged like live runs (taskView).
 * The runs have ended; a long task may still run (the panel asks Studio).
 */
export function taskFromStoredCards(cards) {
  const runs = [];
  for (const c of cards || []) {
    const sandbox = c?.kind === "sandbox" ? sandboxFromStoredEvents(c.data?.events) : null;
    if (sandbox) runs.push({ sandbox, status: "finished" });
  }
  return taskView(runs);
}

/** The newest `max` characters of the output, as chunks (for the panel). */
export function outputTail(output, max = OUTPUT_SHOW_CHARS) {
  if (!output || !output.chunks.length) return { chunks: [], hidden: 0 };
  const out = [];
  let left = max;
  for (let i = output.chunks.length - 1; i >= 0 && left > 0; i -= 1) {
    const c = output.chunks[i];
    if (c.text.length <= left) {
      out.push(c);
      left -= c.text.length;
    } else {
      out.push({ stream: c.stream, text: c.text.slice(c.text.length - left) });
      left = 0;
    }
  }
  out.reverse();
  const shown = max - left;
  return { chunks: out, hidden: output.chars - shown + output.dropped };
}

const EDITOR_KIND = { document: "document", doc: "document", docx: "document", slides: "slides", deck: "slides", pptx: "slides", sheet: "sheet", xlsx: "sheet", csv: "sheet" };

/** Where a made file opens: {href, label} in Docs/Slides/Sheets for a saved document, else the library. */
export function fileOpenLink(file) {
  if (!file) return null;
  const editor = ownValue(EDITOR_KIND, file.kind);
  if (editor && isDocumentId(file.id)) return { href: officeEditorHref(editor, file.id), label: OPEN_LABEL[editor] };
  return { href: LIBRARY_PATH, label: tx("agents:lib.sandbox.openInLibrary", "Open in library") };
}

const FILE_KINDS = lazyText({
  document: msg("agents:lib.sandbox.kind.document", "Document"),
  slides: msg("agents:lib.sandbox.kind.slides", "Slides"),
  sheet: msg("agents:lib.sandbox.kind.sheet", "Spreadsheet"),
  image: msg("agents:lib.sandbox.kind.image", "Picture"),
  chart: msg("agents:lib.sandbox.kind.chart", "Chart"),
  pdf: "PDF",
  audio: msg("agents:lib.sandbox.kind.audio", "Audio"),
  video: msg("agents:lib.sandbox.kind.video", "Video"),
});

/** Plain words for a file's kind. */
export function fileKindLabel(kind) {
  return ownValue(FILE_KINDS, kind) || tx("agents:lib.sandbox.kind.file", "File");
}

// ------------------------------------------------------------- BFF shapes

export const LONG_TASK_STATUSES = Object.freeze(["queued", "running", "waiting_approval", "done", "failed", "stopped"]);
const LIVE = new Set(["queued", "running", "waiting_approval"]);
export const isLiveTask = (t) => Boolean(t && LIVE.has(t.status));

const iso = (v) => (typeof v === "string" && Number.isFinite(Date.parse(v)) ? v : null);

/** A Studio long task → the fields the browser gets (never the checkpoint). */
export function publicLongTask(t) {
  if (!t || typeof t !== "object" || typeof t.id !== "string") return null;
  if (!LONG_TASK_STATUSES.includes(t.status)) return null;
  const plan = Array.isArray(t.plan) ? t.plan : Array.isArray(t.plan?.steps) ? t.plan.steps : [];
  return {
    id: t.id,
    thread_id: typeof t.thread_id === "string" ? t.thread_id : null,
    status: t.status,
    steps: plan
      .slice(0, MAX_STEPS)
      .map((s) => plainLabel(typeof s === "string" ? s : s?.label ?? s?.title))
      .filter(Boolean),
    started_at: iso(t.started_at),
    deadline_at: iso(t.deadline_at),
    cost_usd: num(Number(t.cost_usd)) ?? 0,
    result_summary: typeof t.result_summary === "string" ? guardText(clip(t.result_summary, 600)) : null,
  };
}

/** Studio's sandbox usage {plan, minutes_used, minutes_limit, active, active_limit, resets_at} → {plan, minutes:{used, limit}, sandboxes:{active, limit}, resets_at}. */
export function publicSandboxUsage(u, fallbackPlan = null) {
  const d = u && typeof u === "object" ? u : {};
  const pick = (...keys) => {
    for (const k of keys) {
      const v = k.split(".").reduce((o, p) => (o && typeof o === "object" ? o[p] : undefined), d);
      if (v !== undefined && v !== null && Number.isFinite(Number(v))) return Number(v);
    }
    return null;
  };
  const used = pick("minutes_used", "used_minutes", "minutes.used", "used");
  const limit = pick("minutes_limit", "limit_minutes", "minutes.limit", "limits.minutes_per_day", "limit");
  const conc = pick("active_limit", "concurrent_limit", "sandboxes.limit", "limits.concurrent");
  const active = pick("active", "sandboxes.active");
  return {
    plan: typeof d.plan === "string" ? d.plan : fallbackPlan,
    minutes: { used: used !== null && used > 0 ? Math.round(used * 10) / 10 : 0, limit: limit !== null && limit >= 0 ? limit : null },
    sandboxes: { active: active !== null && active >= 0 ? Math.floor(active) : null, limit: conc !== null && conc >= 0 ? conc : null },
    resets_at: iso(d.resets_at),
  };
}

/** The settings line: "12 of 15 minutes used today". */
export function usageLine(u) {
  if (!u?.minutes) return null;
  const used = u.minutes.used;
  const shown = Number.isInteger(used) ? String(used) : used.toFixed(1);
  if (u.minutes.limit === null) {
    return tx("agents:lib.sandbox.minutesUsed", { count: used, shown, defaultValue_one: "{{shown}} minute used today", defaultValue_other: "{{shown}} minutes used today" });
  }
  return tx("agents:lib.sandbox.minutesUsedOf", { count: u.minutes.limit, shown, defaultValue_one: "{{shown}} of {{count}} minute used today", defaultValue_other: "{{shown}} of {{count}} minutes used today" });
}

/** "1 of 3 running now", or null when Studio didn't say. */
export function activeLine(u) {
  const a = u?.sandboxes?.active;
  const l = u?.sandboxes?.limit;
  if (a === null || a === undefined || l === null || l === undefined) return null;
  return tx("agents:lib.sandbox.running", "{{active}} of {{limit}} running now", { active: a, limit: l });
}

/** Long-task approval (plan §3.5): the payload says how long, in whole minutes. */
export function longTaskMinutes(approval) {
  const p = approval?.payload;
  if (!p || typeof p !== "object") return null;
  if (!(p.long_task === true || p.kind === "long_task")) return null;
  const m = Number(p.estimate_minutes ?? p.minutes);
  return Number.isFinite(m) && m > 0 ? Math.max(1, Math.round(m)) : null;
}
