/**
 * Reminders and scheduled tasks (Phase 5, plan §3.1/§3.2/§3.5) — pure,
 * shared by the browser (cards, Scheduled panel, editor) and the BFF.
 * ------------------------------------------------------------------
 * Studio validates every schedule and is the one source of truth; the
 * helpers here only check the SHAPE (BFF) and the editor's fields (so a
 * mistake is shown next to the field instead of as a failed save).
 *
 * Schedule JSON (plan §3.1):
 *   {type:"once", at:"<ISO with offset>"}         ≥ 1 min and ≤ 365 days ahead
 *   {type:"daily", time:"HH:MM"}
 *   {type:"weekdays", time:"HH:MM"}              Mon–Fri
 *   {type:"weekly", days:["mon",…], time:"HH:MM"}
 *   {type:"monthly", day:1–28, time:"HH:MM"}
 *   {type:"interval", hours:1–24}                run tasks only
 *
 * Visible words are translated when read (tx / lazyText). The BFF-side
 * shape errors (cleanTaskBody) stay English: they are API responses.
 */

import { UUID_RE } from "./ids";
import { tx, activeLanguage } from "@/lib/i18n/translate";
import { msg } from "@/lib/i18n/msg";
import { intlLocale } from "@/lib/i18n/format";
import { lazyText } from "./lazy-text";

export const TASK_KINDS = ["reminder", "run"];
export const TASK_STATUSES = ["active", "paused", "done", "failed"];
export const NOTIFY_MODES = ["in_app", "email"];
export const SCHEDULE_TYPES = ["once", "daily", "weekdays", "weekly", "monthly", "interval"];
export const WEEK_DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
export const DAY_LABELS = lazyText({
  mon: msg("agents:lib.scheduled.days.mon", "Mon"),
  tue: msg("agents:lib.scheduled.days.tue", "Tue"),
  wed: msg("agents:lib.scheduled.days.wed", "Wed"),
  thu: msg("agents:lib.scheduled.days.thu", "Thu"),
  fri: msg("agents:lib.scheduled.days.fri", "Fri"),
  sat: msg("agents:lib.scheduled.days.sat", "Sat"),
  sun: msg("agents:lib.scheduled.days.sun", "Sun"),
});
export const REPEAT_LABELS = lazyText({
  once: msg("agents:lib.scheduled.repeat.once", "Once"),
  daily: msg("agents:lib.scheduled.repeat.daily", "Every day"),
  weekdays: msg("agents:lib.scheduled.repeat.weekdays", "Weekdays"),
  weekly: msg("agents:lib.scheduled.repeat.weekly", "Every week"),
  monthly: msg("agents:lib.scheduled.repeat.monthly", "Every month"),
  interval: msg("agents:lib.scheduled.repeat.interval", "Every few hours"),
});
export const KIND_LABELS = lazyText({
  reminder: msg("agents:lib.scheduled.kind.reminder", "Reminder"),
  run: msg("agents:lib.scheduled.kind.run", "Task"),
});

export const MAX_TITLE = 120;
export const MAX_PROMPT = 2000;
const MIN_AHEAD_MS = 60_000;
const MAX_AHEAD_MS = 365 * 24 * 3600_000;

const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const ISO_OFFSET_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/;

export const isTaskId = (id) => typeof id === "string" && UUID_RE.test(id);
export const isUuid = isTaskId;

/** An IANA zone this runtime knows ("Asia/Kolkata", "UTC"). */
export function isTimezone(tz) {
  if (typeof tz !== "string" || !tz || tz.length > 64 || !/^[A-Za-z0-9_+\-/]+$/.test(tz)) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** The browser's IANA zone, or "UTC". */
export function browserTimezone() {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return isTimezone(tz) ? tz : "UTC";
  } catch {
    return "UTC";
  }
}

// ------------------------------------------------------------ shape checks

/**
 * The schedule's shape (types, ranges), not its timing — Studio decides
 * "too soon". @returns {{value:object}|{error:string}}
 */
export function checkScheduleShape(raw, { kind } = {}) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { error: "Choose when it should happen." };
  const type = raw.type;
  if (!SCHEDULE_TYPES.includes(type)) return { error: "Choose how often it repeats." };
  if (type === "once") {
    if (typeof raw.at !== "string" || !ISO_OFFSET_RE.test(raw.at) || Number.isNaN(Date.parse(raw.at))) return { error: "Choose a date and time." };
    return { value: { type, at: raw.at } };
  }
  if (type === "interval") {
    if (kind === "reminder") return { error: "Reminders can't repeat every few hours. Pick a time of day instead." };
    const hours = raw.hours;
    if (!Number.isInteger(hours) || hours < 1 || hours > 24) return { error: "Pick every 1 to 24 hours." };
    return { value: { type, hours } };
  }
  if (typeof raw.time !== "string" || !TIME_RE.test(raw.time)) return { error: "Choose a time." };
  if (type === "weekly") {
    const days = Array.isArray(raw.days) ? [...new Set(raw.days)] : [];
    if (!days.length || days.some((d) => !WEEK_DAYS.includes(d))) return { error: "Pick at least one day." };
    return { value: { type, days: WEEK_DAYS.filter((d) => days.includes(d)), time: raw.time } };
  }
  if (type === "monthly") {
    if (!Number.isInteger(raw.day) || raw.day < 1 || raw.day > 28) return { error: "Pick a day from 1 to 28." };
    return { value: { type, day: raw.day, time: raw.time } };
  }
  return { value: { type, time: raw.time } };
}

const cleanTitle = (t) => (typeof t === "string" ? t.replace(/\s+/g, " ").trim() : "");
const cleanPrompt = (p) => (typeof p === "string" ? p.trim() : "");

/**
 * A task body from the browser → what the BFF sends Studio (POST, or a
 * PATCH when `partial`). Unknown keys are dropped.
 * @returns {{value:object}|{error:string}}
 */
export function cleanTaskBody(body, { partial = false } = {}) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return { error: "Send the reminder or task to save." };
  const out = {};
  if (!partial) {
    if (!TASK_KINDS.includes(body.kind)) return { error: "Choose a reminder or a task." };
    out.kind = body.kind;
  }
  const kind = partial ? (TASK_KINDS.includes(body.kind) ? body.kind : undefined) : out.kind;
  if (!partial || "title" in body) {
    const title = cleanTitle(body.title);
    if (!title) return { error: "Give it a title." };
    if (title.length > MAX_TITLE) return { error: `Keep the title under ${MAX_TITLE} characters.` };
    out.title = title;
  }
  if ("prompt" in body || (!partial && kind === "run")) {
    if (kind === "reminder") return { error: "A reminder has no prompt." };
    const prompt = cleanPrompt(body.prompt);
    if (!prompt) return { error: "Say what the task should do." };
    if (prompt.length > MAX_PROMPT) return { error: `Keep the task under ${MAX_PROMPT} characters.` };
    out.prompt = prompt;
  }
  if (!partial || "schedule" in body) {
    const s = checkScheduleShape(body.schedule, { kind });
    if (s.error) return s;
    out.schedule = s.value;
  }
  if (!partial || "timezone" in body) {
    if (!isTimezone(body.timezone)) return { error: "Choose a time zone." };
    out.timezone = body.timezone;
  }
  if ("notify" in body) {
    if (!NOTIFY_MODES.includes(body.notify)) return { error: "Choose in-app or email." };
    out.notify = body.notify;
  }
  if (partial && "status" in body) {
    if (body.status !== "active" && body.status !== "paused") return { error: "A task can be resumed or paused." };
    out.status = body.status;
  }
  if (!partial && isUuid(body.source_thread_id)) out.source_thread_id = body.source_thread_id;
  if (partial && !Object.keys(out).length) return { error: "Nothing to change." };
  return { value: out };
}

const str = (v) => (typeof v === "string" && v ? v : null);

/** Studio's Task JSON → only the public fields (plan §3.2). */
export function publicTask(t) {
  if (!t || typeof t !== "object" || !isTaskId(t.id)) return null;
  return {
    id: t.id,
    kind: TASK_KINDS.includes(t.kind) ? t.kind : "reminder",
    title: cleanTitle(t.title).slice(0, MAX_TITLE) || "Untitled",
    ...(t.kind === "run" && typeof t.prompt === "string" ? { prompt: t.prompt.slice(0, MAX_PROMPT) } : {}),
    timezone: isTimezone(t.timezone) ? t.timezone : "UTC",
    schedule: t.schedule && typeof t.schedule === "object" ? t.schedule : null,
    schedule_text: str(t.schedule_text),
    next_run_at: str(t.next_run_at),
    status: TASK_STATUSES.includes(t.status) ? t.status : "active",
    notify: NOTIFY_MODES.includes(t.notify) ? t.notify : "in_app",
    thread_id: isUuid(t.thread_id) ? t.thread_id : null,
    last_run_at: str(t.last_run_at),
    last_status: ["ok", "failed", "skipped"].includes(t.last_status) ? t.last_status : null,
    last_error: typeof t.last_error === "string" ? t.last_error.slice(0, 300) : null,
    last_result_thread_id: isUuid(t.last_result_thread_id) ? t.last_result_thread_id : null,
    created_at: str(t.created_at),
  };
}

// ------------------------------------------------------------ time in a zone

/** {y, m, d, hh, mm, wd} of an instant, as the wall clock in `tz` shows it. */
export function zonedParts(date, tz) {
  const f = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    weekday: "short",
  });
  const p = Object.fromEntries(f.formatToParts(date).map((x) => [x.type, x.value]));
  return { y: Number(p.year), m: Number(p.month), d: Number(p.day), hh: Number(p.hour) % 24, mm: Number(p.minute), ss: Number(p.second), wd: String(p.weekday).slice(0, 3).toLowerCase() };
}

/** Minutes `tz` is ahead of UTC at that instant. */
export function zoneOffsetMinutes(date, tz) {
  const p = zonedParts(date, tz);
  const wall = Date.UTC(p.y, p.m - 1, p.d, p.hh, p.mm, p.ss);
  return Math.round((wall - Math.floor(date.getTime() / 1000) * 1000) / 60000);
}

const pad = (n) => String(n).padStart(2, "0");

function offsetText(min) {
  const sign = min < 0 ? "-" : "+";
  const a = Math.abs(min);
  return `${sign}${pad(Math.floor(a / 60))}:${pad(a % 60)}`;
}

/**
 * A wall-clock date and time in `tz` → ISO with that zone's offset
 * ("2026-11-26T18:00:00+05:30"). A time the clocks skip moves forward with
 * them (Studio applies the same rule). Null when the input isn't a date.
 */
export function zonedToIso(dateStr, timeStr, tz) {
  const dm = DATE_RE.exec(dateStr || "");
  const tm = TIME_RE.exec(timeStr || "");
  if (!dm || !tm || !isTimezone(tz)) return null;
  const wall = Date.UTC(Number(dm[1]), Number(dm[2]) - 1, Number(dm[3]), Number(tm[1]), Number(tm[2]));
  if (Number.isNaN(wall) || new Date(wall).getUTCDate() !== Number(dm[3]) || new Date(wall).getUTCMonth() !== Number(dm[2]) - 1) return null;
  // Two candidates from the offsets either side; keep the one whose wall
  // clock is the one asked for (the earlier when both are: an ambiguous
  // hour takes the first), else the later (a skipped hour moves forward).
  const c1 = wall - zoneOffsetMinutes(new Date(wall), tz) * 60000;
  const c2 = wall - zoneOffsetMinutes(new Date(c1), tz) * 60000;
  const c3 = wall - zoneOffsetMinutes(new Date(c2), tz) * 60000;
  const wallOf = (t) => {
    const p = zonedParts(new Date(t), tz);
    return Date.UTC(p.y, p.m - 1, p.d, p.hh, p.mm);
  };
  const exact = [c1, c2, c3].filter((t) => wallOf(t) === wall).sort((a, b) => a - b);
  const instant = new Date(exact.length ? exact[0] : Math.max(c1, c2, c3));
  const p = zonedParts(instant, tz);
  const off = zoneOffsetMinutes(instant, tz);
  return `${p.y}-${pad(p.m)}-${pad(p.d)}T${pad(p.hh)}:${pad(p.mm)}:00${offsetText(off)}`;
}

/** "6:00 pm" from "18:00". */
export function timeWords(hhmm) {
  const m = TIME_RE.exec(hhmm || "");
  if (!m) return "";
  const h = Number(m[1]);
  if (!isEnglish()) return new Intl.DateTimeFormat(intlLocale(), { hour: "numeric", minute: "2-digit", timeZone: "UTC" }).format(Date.UTC(2000, 0, 1, h, Number(m[2])));
  return `${h % 12 || 12}:${m[2]} ${h < 12 ? "am" : "pm"}`;
}

/* English keeps its hand-written forms ("Fri 28 Nov, 9:00 am"); other
   languages get Intl's own date and time order. */
const isEnglish = () => activeLanguage() === "en";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const dayKey = (p) => p.y * 10000 + p.m * 100 + p.d;

/**
 * An instant in plain words, in the user's zone: "Today 6:00 pm",
 * "Tomorrow 9:00 am", "Fri 28 Nov, 9:00 am" (the year when it isn't this one).
 */
export function formatWhen(iso, tz, now = new Date()) {
  const t = Date.parse(iso || "");
  if (Number.isNaN(t)) return "";
  const zone = isTimezone(tz) ? tz : browserTimezone();
  const p = zonedParts(new Date(t), zone);
  const n = zonedParts(now, zone);
  const time = timeWords(`${pad(p.hh)}:${pad(p.mm)}`);
  const tomorrow = zonedParts(new Date(now.getTime() + 24 * 3600_000), zone);
  if (dayKey(p) === dayKey(n)) return tx("agents:lib.scheduled.when.today", "Today {{time}}", { time });
  if (dayKey(p) === dayKey(tomorrow)) return tx("agents:lib.scheduled.when.tomorrow", "Tomorrow {{time}}", { time });
  if (!isEnglish()) {
    const date = new Intl.DateTimeFormat(intlLocale(), { weekday: "short", day: "numeric", month: "short", ...(p.y !== n.y ? { year: "numeric" } : {}), timeZone: zone }).format(new Date(t));
    return tx("agents:lib.scheduled.when.date", "{{date}}, {{time}}", { date, time });
  }
  const wd = DAY_LABELS[p.wd] || "";
  return `${wd} ${p.d} ${MONTHS[p.m - 1]}${p.y !== n.y ? ` ${p.y}` : ""}, ${time}`;
}

function joinWords(list) {
  if (list.length <= 1) return list.join("");
  if (!isEnglish()) return new Intl.ListFormat(intlLocale(), { style: "long", type: "conjunction" }).format(list);
  return `${list.slice(0, -1).join(", ")} and ${list[list.length - 1]}`;
}

/** The schedule in plain words — used only when Studio sent no `schedule_text`. */
export function scheduleWords(schedule, tz, now = new Date()) {
  const s = schedule || {};
  switch (s.type) {
    case "once":
      return formatWhen(s.at, tz, now)
        ? tx("agents:lib.scheduled.words.onceAt", "Once · {{when}}", { when: formatWhen(s.at, tz, now) })
        : tx("agents:lib.scheduled.repeat.once", "Once");
    case "daily":
      return tx("agents:lib.scheduled.words.daily", "Every day at {{time}}", { time: timeWords(s.time) });
    case "weekdays":
      return tx("agents:lib.scheduled.words.weekdays", "Weekdays at {{time}}", { time: timeWords(s.time) });
    case "weekly":
      return tx("agents:lib.scheduled.words.weekly", "Every {{days}} at {{time}}", {
        days: joinWords((s.days || []).map((d) => DAY_LABELS[d]).filter(Boolean)),
        time: timeWords(s.time),
      });
    case "monthly":
      // English ordinal suffixes come from the ordinal plural forms.
      return tx("agents:lib.scheduled.words.monthly", {
        count: Number(s.day) || 1,
        ordinal: true,
        time: timeWords(s.time),
        defaultValue_ordinal_one: "Monthly on the {{count}}st at {{time}}",
        defaultValue_ordinal_two: "Monthly on the {{count}}nd at {{time}}",
        defaultValue_ordinal_few: "Monthly on the {{count}}rd at {{time}}",
        defaultValue_ordinal_other: "Monthly on the {{count}}th at {{time}}",
      });
    case "interval":
      return tx("agents:lib.scheduled.words.interval", {
        count: Number(s.hours) || 1,
        defaultValue_one: "Every hour",
        defaultValue_other: "Every {{count}} hours",
      });
    default:
      return "";
  }
}

export const scheduleTextOf = (task, now) => task?.schedule_text || scheduleWords(task?.schedule, task?.timezone, now);

/** What the row/card says about the task's state. */
export function statusWords(task) {
  if (task?.status === "paused") return { label: tx("agents:lib.scheduled.status.paused", "Paused"), tone: "neutral" };
  if (task?.status === "done") return { label: tx("agents:lib.scheduled.status.done", "Done"), tone: "success" };
  if (task?.status === "failed") return { label: tx("agents:lib.scheduled.status.failed", "Stopped"), tone: "danger" };
  return { label: tx("agents:lib.scheduled.status.on", "On"), tone: "accent" };
}

// ------------------------------------------------------------ the list

export const TASK_FILTERS = [
  lazyText({ id: "all", label: msg("agents:lib.scheduled.filters.all", "All") }),
  lazyText({ id: "reminder", label: msg("agents:lib.scheduled.filters.reminder", "Reminders") }),
  lazyText({ id: "run", label: msg("agents:lib.scheduled.filters.run", "Tasks") }),
  lazyText({ id: "paused", label: msg("agents:lib.scheduled.filters.paused", "Paused") }),
];

export function filterTasks(tasks, filter = "all") {
  const list = Array.isArray(tasks) ? tasks : [];
  if (filter === "reminder" || filter === "run") return list.filter((t) => t.kind === filter);
  if (filter === "paused") return list.filter((t) => t.status === "paused");
  return list;
}

/** Active first, soonest next time first; then paused, then finished. */
export function sortTasks(tasks) {
  const rank = { active: 0, paused: 1, failed: 2, done: 3 };
  return [...(tasks || [])].sort((a, b) => (rank[a.status] ?? 9) - (rank[b.status] ?? 9) || (Date.parse(a.next_run_at || "") || Infinity) - (Date.parse(b.next_run_at || "") || Infinity));
}

// ------------------------------------------------------------ the editor

function nextHour(now, tz) {
  const t = new Date(now.getTime() + 3600_000);
  const p = zonedParts(t, tz);
  return { date: `${p.y}-${pad(p.m)}-${pad(p.d)}`, time: `${pad(p.hh)}:00` };
}

/** The editor's fields for a task, or a new reminder (`task` null). */
export function draftFrom(task, { now = new Date(), timezone, kind } = {}) {
  const tz = isTimezone(task?.timezone) ? task.timezone : isTimezone(timezone) ? timezone : browserTimezone();
  const s = task?.schedule || {};
  const soon = nextHour(now, tz);
  const draft = {
    kind: task?.kind || (kind === "run" ? "run" : "reminder"),
    title: task?.title || "",
    prompt: task?.prompt || "",
    repeat: SCHEDULE_TYPES.includes(s.type) ? s.type : "once",
    date: soon.date,
    time: typeof s.time === "string" && TIME_RE.test(s.time) ? s.time : soon.time,
    days: Array.isArray(s.days) && s.days.length ? s.days.filter((d) => WEEK_DAYS.includes(d)) : ["mon"],
    day: Number.isInteger(s.day) ? s.day : 1,
    hours: Number.isInteger(s.hours) ? s.hours : 1,
    timezone: tz,
    notify: task?.notify === "email" ? "email" : "in_app",
  };
  if (s.type === "once" && typeof s.at === "string" && !Number.isNaN(Date.parse(s.at))) {
    const p = zonedParts(new Date(Date.parse(s.at)), tz);
    draft.date = `${p.y}-${pad(p.m)}-${pad(p.d)}`;
    draft.time = `${pad(p.hh)}:${pad(p.mm)}`;
  }
  return draft;
}

/**
 * The editor's fields → {errors, value}. `errors` is {field: sentence};
 * `value` (only when there are none) is the Studio body:
 * {kind, title, prompt?, schedule, timezone, notify}.
 */
export function validateDraft(d, { now = new Date() } = {}) {
  const errors = {};
  const title = cleanTitle(d?.title);
  if (!title) errors.title = tx("agents:lib.scheduled.errors.title", "Give it a title.");
  else if (title.length > MAX_TITLE) errors.title = tx("agents:lib.scheduled.errors.titleLong", "Keep the title under {{max}} characters.", { max: MAX_TITLE });
  const kind = d?.kind === "run" ? "run" : "reminder";
  const prompt = cleanPrompt(d?.prompt);
  if (kind === "run") {
    if (!prompt) errors.prompt = tx("agents:lib.scheduled.errors.prompt", "Say what the task should do.");
    else if (prompt.length > MAX_PROMPT) errors.prompt = tx("agents:lib.scheduled.errors.promptLong", "Keep it under {{max}} characters.", { max: MAX_PROMPT });
  }
  const tz = d?.timezone;
  if (!isTimezone(tz)) errors.timezone = tx("agents:lib.scheduled.errors.timezone", "Choose a time zone.");
  const repeat = SCHEDULE_TYPES.includes(d?.repeat) ? d.repeat : null;
  let schedule = null;
  if (!repeat) errors.repeat = tx("agents:lib.scheduled.errors.repeat", "Choose how often it repeats.");
  else if (repeat === "interval") {
    const hours = Number(d.hours);
    if (kind !== "run") errors.repeat = tx("agents:lib.scheduled.errors.reminderInterval", "Reminders can't repeat every few hours.");
    else if (!Number.isInteger(hours) || hours < 1 || hours > 24) errors.hours = tx("agents:lib.scheduled.errors.hours", "Pick every 1 to 24 hours.");
    else schedule = { type: "interval", hours };
  } else if (!TIME_RE.test(d?.time || "")) errors.time = tx("agents:lib.scheduled.errors.time", "Choose a time.");
  else if (repeat === "once") {
    const at = isTimezone(tz) ? zonedToIso(d.date, d.time, tz) : null;
    if (!at) errors.date = tx("agents:lib.scheduled.errors.date", "Choose a date.");
    else {
      const ms = Date.parse(at) - now.getTime();
      if (ms < MIN_AHEAD_MS) errors.time = tx("agents:lib.scheduled.errors.tooSoon", "Pick a time at least a minute from now.");
      else if (ms > MAX_AHEAD_MS) errors.date = tx("agents:lib.scheduled.errors.tooFar", "Pick a date within a year.");
      else schedule = { type: "once", at };
    }
  } else if (repeat === "weekly") {
    const days = WEEK_DAYS.filter((x) => (d.days || []).includes(x));
    if (!days.length) errors.days = tx("agents:lib.scheduled.errors.days", "Pick at least one day.");
    else schedule = { type: "weekly", days, time: d.time };
  } else if (repeat === "monthly") {
    const day = Number(d.day);
    if (!Number.isInteger(day) || day < 1 || day > 28) errors.day = tx("agents:lib.scheduled.errors.day", "Pick a day from 1 to 28.");
    else schedule = { type: "monthly", day, time: d.time };
  } else schedule = { type: repeat, time: d.time };
  if (Object.keys(errors).length) return { errors, value: null };
  return {
    errors,
    value: { kind, title, ...(kind === "run" ? { prompt } : {}), schedule, timezone: tz, notify: d?.notify === "email" ? "email" : "in_app" },
  };
}

/** A few common zones for the picker, with the user's own first. */
export function timezoneOptions(current) {
  let all = [];
  try {
    all = typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : [];
  } catch {
    all = [];
  }
  if (!all.length) all = ["UTC", "Europe/London", "Europe/Berlin", "America/New_York", "America/Chicago", "America/Los_Angeles", "Asia/Kolkata", "Asia/Singapore", "Asia/Tokyo", "Australia/Sydney"];
  const own = browserTimezone();
  return [...new Set([current, own, ...all].filter(isTimezone))];
}

// ------------------------------------------------------------ the cards

/** A `schedule` card's data (or a `schedule_list` item) → a task-like view. */
export function scheduleCardView(data) {
  const d = data || {};
  const id = isTaskId(d.task_id) ? d.task_id : isTaskId(d.id) ? d.id : null;
  return {
    id,
    kind: TASK_KINDS.includes(d.kind) ? d.kind : "reminder",
    title: cleanTitle(d.title).slice(0, MAX_TITLE) || tx("agents:lib.scheduled.untitled", "Untitled"),
    prompt: typeof d.prompt === "string" ? d.prompt : "",
    schedule: d.schedule && typeof d.schedule === "object" ? d.schedule : null,
    schedule_text: str(d.schedule_text),
    next_run_at: str(d.next_run_at),
    timezone: isTimezone(d.timezone) ? d.timezone : browserTimezone(),
    notify: d.notify === "email" ? "email" : "in_app",
    status: TASK_STATUSES.includes(d.status) ? d.status : "active",
    state: ["created", "updated", "cancelled"].includes(d.state) ? d.state : "created",
  };
}

/** The card's heading for its harness state. */
export function scheduleCardTitle(view) {
  const run = view.kind === "run";
  if (view.state === "cancelled") return run ? tx("agents:lib.scheduled.card.runCancelled", "Task cancelled") : tx("agents:lib.scheduled.card.reminderCancelled", "Reminder cancelled");
  if (view.state === "updated") return run ? tx("agents:lib.scheduled.card.runUpdated", "Task updated") : tx("agents:lib.scheduled.card.reminderUpdated", "Reminder updated");
  return run ? tx("agents:lib.scheduled.card.runCreated", "Task scheduled") : tx("agents:lib.scheduled.card.reminderCreated", "Reminder set");
}

/**
 * What the schedule cards get from the screen: one shared, briefly cached
 * task list (so ten cards in a chat cost one request), and update/remove
 * that drop the cache.
 */
export function createTaskCache(api, { ttlMs = 30_000, now = () => Date.now() } = {}) {
  let pending = null;
  let at = 0;
  return {
    list() {
      if (!pending || now() - at > ttlMs) {
        at = now();
        pending = Promise.resolve(api.listTasks()).catch((err) => {
          pending = null;
          throw err;
        });
      }
      return pending;
    },
    async update(id, patch) {
      const task = await api.updateTask(id, patch);
      pending = null;
      return task;
    },
    async remove(id) {
      await api.deleteTask(id);
      pending = null;
    },
  };
}
