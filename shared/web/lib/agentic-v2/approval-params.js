/**
 * Approval parameters and edits (F25), pure — shared by the approval card
 * and the BFF.
 */

import { friendlyAspect, friendlyModelName, friendlyQuality } from "./media-format";
import { tx } from "@/lib/i18n/translate";
import { msg } from "@/lib/i18n/msg";
import { intlLocale } from "@/lib/i18n/format";
import { lazyText } from "./lazy-text";

export const EDIT_MAX_PROMPT = 4000;
/** A connected app's inputs, as JSON text (the agent service's cap). */
export const ARGUMENTS_MAX = 20000;
export const APPROVAL_USD_MAX = 5;
export const APPROVAL_USD_DEFAULT = 0.5;
const ASPECT_RE = /^\d{1,2}:\d{1,2}$/;
export const COMMON_ASPECTS = ["16:9", "9:16", "1:1", "4:3", "3:4"];

const FIELDS = [
  ["model", msg("agents:lib.approvalParams.field.model", "Model")],
  ["prompt", msg("agents:lib.approvalParams.field.prompt", "Prompt")],
  ["query", msg("agents:lib.approvalParams.field.query", "Topic")],
  ["seconds", msg("agents:lib.approvalParams.field.seconds", "Length")],
  ["aspect", msg("agents:lib.approvalParams.field.aspect", "Aspect")],
  ["resolution", msg("agents:lib.approvalParams.field.resolution", "Resolution")],
  ["size", msg("agents:lib.approvalParams.field.size", "Size")],
  ["n", msg("agents:lib.approvalParams.field.n", "Images")],
  ["count", msg("agents:lib.approvalParams.field.count", "Count")],
  ["audio", msg("agents:lib.approvalParams.field.audio", "Audio")],
];

/**
 * Fields an approval may name in `payload.editable` (the Google writes: a
 * Gmail draft, a calendar event). `list` = email addresses (one
 * comma-separated input), `line` = one line, `text` = several lines,
 * `datetime` = a local date and time (sent as ISO with the user's offset).
 */
export const TYPED_FIELDS = {
  to: lazyText({ kind: "list", label: msg("agents:lib.approvalParams.typed.to", "To") }),
  cc: lazyText({ kind: "list", label: msg("agents:lib.approvalParams.typed.cc", "Cc") }),
  subject: lazyText({ kind: "line", label: msg("agents:lib.approvalParams.typed.subject", "Subject"), max: 500 }),
  body: lazyText({ kind: "text", label: msg("agents:lib.approvalParams.typed.body", "Message"), max: 20000 }),
  title: lazyText({ kind: "line", label: msg("agents:lib.approvalParams.typed.title", "Title"), max: 300 }),
  start: lazyText({ kind: "datetime", label: msg("agents:lib.approvalParams.typed.start", "Starts") }),
  end: lazyText({ kind: "datetime", label: msg("agents:lib.approvalParams.typed.end", "Ends") }),
  timezone: lazyText({ kind: "line", label: msg("agents:lib.approvalParams.typed.timezone", "Time zone"), max: 64 }),
  location: lazyText({ kind: "line", label: msg("agents:lib.approvalParams.typed.location", "Where"), max: 500 }),
  attendees: lazyText({ kind: "list", label: msg("agents:lib.approvalParams.typed.attendees", "Guests") }),
  description: lazyText({ kind: "text", label: msg("agents:lib.approvalParams.typed.description", "Details"), max: 8000 }),
  // A connected app's action (mcp__…): its inputs as JSON object text.
  arguments: lazyText({ kind: "json", label: msg("agents:lib.approvalParams.typed.arguments", "Inputs"), max: ARGUMENTS_MAX }),
};
const TYPED_ORDER = ["to", "cc", "subject", "body", "title", "start", "end", "timezone", "location", "attendees", "description"];
export const MAX_RECIPIENTS = 20;
const EMAIL_RE = /^[^\s@<>,;"]{1,64}@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/;
export const isEmail = (s) => typeof s === "string" && s.length <= 254 && EMAIL_RE.test(s);

/** A connected app's action (a tool named mcp__…): shown as app, action and inputs. */
export const isConnectorAction = (data = {}) => typeof data.payload?.tool === "string" && data.payload.tool.startsWith("mcp__");

/** JSON text → a plain object, or null. */
export function parseObject(text) {
  if (typeof text !== "string" || text.length > ARGUMENTS_MAX) return null;
  try {
    const v = JSON.parse(text);
    return v && typeof v === "object" && !Array.isArray(v) ? v : null;
  } catch {
    return null;
  }
}

const prettyJson = (v) => {
  try {
    return JSON.stringify(v ?? {}, null, 2);
  } catch {
    return "{}";
  }
};

/** This card is never skipped by a "don't ask again" setting. */
export const isAlwaysAsk = (data = {}) => data.payload?.always_ask === true;

/** The price shown is an estimate for a call with no set price (deep research): it asks every time. */
export const isPriceEstimate = (data = {}) => data.payload?.price_estimate === true;

/** The field names the card may edit, when the approval lists them (else null = the F25 defaults). */
export function editableList(data = {}) {
  const e = data.payload?.editable;
  return Array.isArray(e) ? e.filter((k) => typeof k === "string") : null;
}

/** "a@x.com, b@y.org" → ["a@x.com", "b@y.org"] (commas, semicolons or spaces). */
export function splitEmails(text) {
  return String(text ?? "")
    .split(/[\s,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

const pad = (n) => String(n).padStart(2, "0");

/** An ISO time → the browser's local "YYYY-MM-DDTHH:mm" for <input type="datetime-local">, or "". */
export function toLocalInput(iso) {
  const t = typeof iso === "string" ? Date.parse(iso) : NaN;
  if (!Number.isFinite(t)) return "";
  const d = new Date(t);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** A local "YYYY-MM-DDTHH:mm" → ISO with the user's own offset ("…T17:00:00-05:00"), or null. */
export function localInputToIso(value) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(String(value || ""));
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]));
  if (!Number.isFinite(d.getTime())) return null;
  const off = -d.getTimezoneOffset();
  const sign = off >= 0 ? "+" : "-";
  const abs = Math.abs(off);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:00${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
}

/** A readable local date and time for an ISO value (the raw text when it isn't one). */
function readableTime(v) {
  const t = Date.parse(v);
  if (!Number.isFinite(t)) return String(v);
  try {
    return new Date(t).toLocaleString(intlLocale(), { dateStyle: "medium", timeStyle: "short" });
  } catch {
    return new Date(t).toString();
  }
}

/** The parameters object of an approval (tool args, or a video proposal). */
export function paramsOf(data = {}) {
  const p = data.payload || {};
  return p.args || p.params || p.proposals?.[0] || p.proposal || {};
}

/** [{key, label, value}] — exactly what will run, in a fixed order, user-readable values only. */
export function approvalParams(data) {
  const params = paramsOf(data);
  const out = [];
  if (isConnectorAction(data)) {
    // Which app, what it will do, and exactly the inputs it gets (never the tool id).
    const p = data.payload || {};
    const app = typeof p.connector === "string" && p.connector.trim() ? p.connector.trim() : null;
    const action = [p.action, p.connector_tool].find((x) => typeof x === "string" && x.trim());
    if (app) out.push({ key: "connector", label: tx("agents:lib.approvalParams.app", "App"), value: app });
    if (action) out.push({ key: "action", label: tx("agents:lib.approvalParams.action", "Action"), value: action.trim() });
    out.push({ key: "arguments", label: tx("agents:lib.approvalParams.typed.arguments", "Inputs"), value: prettyJson(params), multiline: true, mono: true });
    return out;
  }
  if (editableList(data) || isAlwaysAsk(data)) {
    // A Gmail draft or calendar event: exactly what will be saved.
    for (const key of TYPED_ORDER) {
      const v = params[key];
      if (v === undefined || v === null || v === "" || (Array.isArray(v) && !v.length)) continue;
      const f = TYPED_FIELDS[key];
      const value = Array.isArray(v) ? v.filter((x) => typeof x === "string").join(", ") : f.kind === "datetime" ? readableTime(v) : typeof v === "object" ? null : String(v);
      if (value) out.push({ key, label: f.label, value, multiline: f.kind === "text" });
    }
    return out;
  }
  for (const [key, label] of FIELDS) {
    const v = params[key];
    if (v === undefined || v === null || v === "") continue;
    const value = key === "seconds" ? `${v}s` : key === "audio" ? (v ? "On" : "Off") : typeof v === "object" ? null : String(v);
    if (value) out.push({ key, label: tx(label.key, label.defaultValue), value });
  }
  return out;
}

const FRIENDLY = { model: friendlyModelName, aspect: friendlyAspect, resolution: friendlyQuality };
/** Long text the card clamps to a few lines (with "Show more"). */
const CLAMPED = new Set(["prompt", "body", "description"]);

/**
 * What the approval card shows: only meaningful values, in plain words.
 * Size is left out when the aspect or resolution already says it, Audio
 * when it is off; model, aspect and resolution read as "Wan 3.0",
 * "Landscape", "Full HD". Long text (a prompt, a message) is marked
 * `clamp`. The raw values stay in the approval (and in edits).
 */
export function friendlyParams(list) {
  const rows = Array.isArray(list) ? list : [];
  const has = (k) => rows.some((p) => p.key === k);
  return rows
    .filter((p) => !(p.key === "size" && (has("aspect") || has("resolution"))) && !(p.key === "audio" && p.value === "Off"))
    .map((p) => {
      const f = FRIENDLY[p.key];
      // "On" is a value (compared above); shown in the reader's language.
      const value = p.key === "audio" && p.value === "On" ? tx("agents:lib.approvalParams.on", "On") : f ? f(p.value) || p.value : p.value;
      const clamp = !p.mono && (CLAMPED.has(p.key) || p.multiline === true);
      return { ...p, value, ...(clamp ? { clamp: true } : {}) };
    });
}

/** Which fields can be edited, with their limits. */
export function editableFields(data) {
  const params = paramsOf(data);
  const limits = params.limits?.[params.model] || {};
  const fields = {};
  const only = editableList(data);
  if (only) {
    // The approval names its editable fields: offer exactly those.
    for (const key of only) {
      const f = TYPED_FIELDS[key];
      if (!f) continue;
      const v = params[key];
      if (f.kind === "json") {
        if (isConnectorAction(data)) fields[key] = { ...f, value: prettyJson(params) };
      } else if (f.kind === "list") fields[key] = { ...f, value: Array.isArray(v) ? v.filter((x) => typeof x === "string") : [] };
      else if (f.kind === "datetime") fields[key] = { ...f, value: typeof v === "string" ? v : "" };
      else fields[key] = { ...f, value: typeof v === "string" ? v : "" };
    }
    if (!only.includes("prompt") && !only.includes("seconds") && !only.includes("aspect")) return fields;
  }
  if (typeof params.prompt === "string" && (!only || only.includes("prompt"))) fields.prompt = { value: params.prompt };
  if (typeof params.seconds === "number" && (!only || only.includes("seconds"))) {
    const durations = Array.isArray(limits.durations) && limits.durations.length ? limits.durations : null;
    fields.seconds = { value: params.seconds, min: durations ? Math.min(...durations) : 1, max: durations ? Math.max(...durations) : 60, allowed: durations };
  }
  if (typeof params.aspect === "string" && (!only || only.includes("aspect"))) {
    const aspects = Array.isArray(limits.aspects) && limits.aspects.length ? limits.aspects : COMMON_ASPECTS;
    fields.aspect = { value: params.aspect, options: aspects.includes(params.aspect) ? aspects : [params.aspect, ...aspects] };
  }
  return fields;
}

/** The editor's starting values: lists as "a, b", times as local datetime-local text. */
export function draftValues(fields) {
  return Object.fromEntries(
    Object.entries(fields).map(([k, f]) => [k, f.kind === "list" ? f.value.join(", ") : f.kind === "datetime" ? toLocalInput(f.value) : f.value]),
  );
}

const typedKeys = (fields) => Object.keys(fields).filter((k) => fields[k]?.kind);

/**
 * A typed length → the nearest length the model allows (or the min–max
 * range when it lists none). Not a number → null (left for the user to fix).
 */
export function snapSeconds(field, raw) {
  if (!field || raw === "" || raw == null) return null;
  const n = Number(raw);
  if (!Number.isFinite(n)) return null;
  const clamped = Math.min(Math.max(Math.round(n), field.min), field.max);
  if (!Array.isArray(field.allowed) || !field.allowed.length) return clamped;
  return field.allowed.reduce((best, x) => {
    const d = Math.abs(x - clamped);
    const bestD = Math.abs(best - clamped);
    return d < bestD || (d === bestD && x > best) ? x : best;
  }, field.allowed[0]);
}

/** Why an edited draft can't be approved (a short sentence), or null when it can. */
export function draftProblem(fields, draft) {
  if (!draft) return null;
  for (const key of typedKeys(fields)) {
    const f = fields[key];
    const v = draft[key];
    if (f.kind === "list") {
      const list = splitEmails(v);
      const bad = list.find((x) => !isEmail(x));
      if (bad) return tx("agents:lib.approvalParams.problem.badEmail", "“{{address}}” isn't an email address.", { address: bad.slice(0, 60) });
      if (list.length > MAX_RECIPIENTS) return tx("agents:lib.approvalParams.problem.tooMany", "Add up to {{max}} addresses in {{field}}.", { max: MAX_RECIPIENTS, field: f.label });
    } else if (f.kind === "json") {
      if (typeof v === "string" && v.length > f.max) return tx("agents:lib.approvalParams.problem.inputsLong", "Those inputs are too long.");
      if (!parseObject(v)) return tx("agents:lib.approvalParams.problem.inputsJson", "Write the inputs as a JSON object, like {\"name\": \"value\"}.");
    } else if (f.kind === "datetime") {
      if (f.value && !localInputToIso(v)) return tx("agents:lib.approvalParams.problem.pickTime", "Pick a date and time for {{field}}.", { field: f.label });
    } else if (typeof v === "string" && f.max && v.length > f.max) {
      return tx("agents:lib.approvalParams.problem.tooLong", "{{field}} is too long.", { field: f.label });
    }
  }
  if (fields.title && typeof draft.title === "string" && !draft.title.trim()) return tx("agents:lib.approvalParams.problem.title", "Give the event a title.");
  if (fields.start && fields.end) {
    const a = Date.parse(localInputToIso(draft.start) || "");
    const b = Date.parse(localInputToIso(draft.end) || "");
    if (Number.isFinite(a) && Number.isFinite(b) && b <= a) return tx("agents:lib.approvalParams.problem.endBeforeStart", "The end must be after the start.");
  }
  if (fields.prompt && (typeof draft.prompt !== "string" || !draft.prompt.trim())) return tx("agents:lib.approvalParams.problem.prompt", "Write a prompt.");
  if (fields.seconds) {
    const f = fields.seconds;
    const n = draft.seconds === "" || draft.seconds == null ? NaN : Number(draft.seconds);
    const allowed = Array.isArray(f.allowed) && f.allowed.length ? f.allowed : null;
    if (!Number.isInteger(n) || n < f.min || n > f.max || (allowed && !allowed.includes(n))) {
      return allowed && allowed.length <= 8
        ? tx("agents:lib.approvalParams.problem.lengthOneOf", "Length must be one of {{list}}s.", { list: allowed.join(", ") })
        : tx("agents:lib.approvalParams.problem.lengthRange", "Length must be {{min}}–{{max}}s.", { min: f.min, max: f.max });
    }
  }
  if (fields.aspect && !fields.aspect.options.includes(draft.aspect)) return tx("agents:lib.approvalParams.problem.aspect", "Pick an aspect.");
  return null;
}

/** Only the fields that changed, or null. */
export function diffEdits(fields, draft) {
  const out = {};
  for (const key of typedKeys(fields)) {
    const f = fields[key];
    const v = draft[key];
    if (v === undefined) continue;
    if (f.kind === "json") {
      // Sent as compact JSON text, only when the object itself changed.
      const next = parseObject(v);
      const before = parseObject(f.value);
      if (next && JSON.stringify(next) !== JSON.stringify(before)) out[key] = JSON.stringify(next);
    } else if (f.kind === "list") {
      const list = splitEmails(v);
      if (list.join("\n") !== f.value.join("\n")) out[key] = list;
    } else if (f.kind === "datetime") {
      const iso = localInputToIso(v);
      if (iso && Date.parse(iso) !== Date.parse(f.value)) out[key] = iso;
    } else if (typeof v === "string") {
      const next = f.kind === "text" ? v : v.trim();
      if (next !== f.value && (f.kind === "text" ? next.trim() !== f.value.trim() : true)) out[key] = next;
    }
  }
  if (fields.prompt && typeof draft.prompt === "string" && draft.prompt.trim() && draft.prompt.trim() !== fields.prompt.value) out.prompt = draft.prompt.trim();
  if (fields.seconds && Number(draft.seconds) !== fields.seconds.value && Number.isFinite(Number(draft.seconds))) out.seconds = Number(draft.seconds);
  if (fields.aspect && draft.aspect && draft.aspect !== fields.aspect.value) out.aspect = draft.aspect;
  return Object.keys(out).length ? out : null;
}

/** BFF: validate the client's edits; null when invalid or empty. */
export function cleanEdits(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const out = {};
  // The Google fields (the agent service re-checks addresses, times and which tool allows which).
  for (const [key, f] of Object.entries(TYPED_FIELDS)) {
    if (raw[key] === undefined) continue;
    const v = raw[key];
    if (f.kind === "json") {
      if (!parseObject(v)) return null;
      out[key] = v;
    } else if (f.kind === "list") {
      if (!Array.isArray(v) || v.length > MAX_RECIPIENTS || !v.every((x) => typeof x === "string" && x.length <= 254)) return null;
      out[key] = v.map((x) => x.trim()).filter(Boolean);
    } else if (f.kind === "datetime") {
      if (typeof v !== "string" || v.length > 40 || !Number.isFinite(Date.parse(v))) return null;
      out[key] = v;
    } else {
      if (typeof v !== "string" || v.length > f.max) return null;
      out[key] = v;
    }
  }
  if (raw.prompt !== undefined) {
    if (typeof raw.prompt !== "string" || !raw.prompt.trim() || raw.prompt.length > EDIT_MAX_PROMPT) return null;
    out.prompt = raw.prompt.trim();
  }
  if (raw.seconds !== undefined) {
    if (!Number.isInteger(raw.seconds) || raw.seconds < 1 || raw.seconds > 120) return null;
    out.seconds = raw.seconds;
  }
  if (raw.aspect !== undefined) {
    if (typeof raw.aspect !== "string" || !ASPECT_RE.test(raw.aspect)) return null;
    out.aspect = raw.aspect;
  }
  for (const k of Object.keys(raw)) if (!["prompt", "seconds", "aspect"].includes(k) && !TYPED_FIELDS[k]) return null;
  return Object.keys(out).length ? out : null;
}

/** approval_usd clamped to [0, 5], 2 dp; null when not a number. */
export function clampApprovalUsd(v) {
  const n = typeof v === "string" && v.trim() ? Number(v) : v;
  if (typeof n !== "number" || !Number.isFinite(n)) return null;
  return Math.round(Math.min(APPROVAL_USD_MAX, Math.max(0, n)) * 100) / 100;
}

/** "Don't ask again under $X": the cost rounded up to the next $0.25 (≤ $5), or null above $5. */
export function nextApprovalStep(cost) {
  if (typeof cost !== "number" || !Number.isFinite(cost) || cost > APPROVAL_USD_MAX) return null;
  return Math.min(APPROVAL_USD_MAX, Math.ceil((cost + 0.0001) / 0.25) * 0.25);
}
