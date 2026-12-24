/** Pure history logic: grouping for the sidebar, filtering and sorting for the History screen. */
import { KIND_AGENTIC, KIND_QUICK, withCreatedFolders } from "@/lib/chat/unified-history";

const DAY = 86_400_000;
const startOfDay = (time) => new Date(time).setHours(0, 0, 0, 0);

export function ageGroup(at, now = Date.now()) {
  const days = Math.round((startOfDay(now) - startOfDay(at)) / DAY);
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  if (days < 7) return "Previous 7 days";
  return "Older";
}
const AGES = ["Today", "Yesterday", "Previous 7 days", "Older"];
const KINDS = { all: null, chat: KIND_QUICK, agentic: KIND_AGENTIC };

export function filterRows(rows, { kind = "all", text = "", archived = false } = {}) {
  const words = text.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return rows.filter((r) => Boolean(r.archived) === archived && (!KINDS[kind] || r.kind === KINDS[kind]) && words.every((w) => `${r.title} ${r.folder ?? ""}`.toLowerCase().includes(w)));
}

/** [{ id, label, folder?, rows }] in display order: pinned, folders, then by age. */
export function groupHistory(rows, { created = [], now = Date.now() } = {}) {
  const pinned = rows.filter((r) => r.pinned);
  const rest = rows.filter((r) => !r.pinned);
  const names = [...new Set(rest.map((r) => r.folder).filter(Boolean))];
  const folders = withCreatedFolders(names.map((name) => ({ name, rows: rest.filter((r) => r.folder === name) })), created);
  const loose = rest.filter((r) => !r.folder);
  return [
    ...(pinned.length ? [{ id: "pinned", label: "Pinned", rows: pinned }] : []),
    ...folders.map((f) => ({ id: `folder:${f.name}`, label: f.name, folder: f.name, rows: f.rows })),
    ...AGES.map((label) => ({ id: label, label, rows: loose.filter((r) => ageGroup(r.at, now) === label) })).filter((g) => g.rows.length),
  ];
}

const VALUE = { title: (r) => r.title.toLowerCase(), kind: (r) => r.kind, folder: (r) => (r.folder ?? "").toLowerCase(), at: (r) => r.at };
export function sortRows(rows, { by = "at", down = true } = {}) {
  const value = VALUE[by] ?? VALUE.at;
  const sign = down ? -1 : 1;
  return [...rows].sort((a, b) => {
    const x = value(a);
    const y = value(b);
    return (typeof x === "string" ? x.localeCompare(y) : x - y) * sign || b.at - a.at;
  });
}

/** The selection after a click, as in a file manager. */
export function selectWith({ keys, selected, anchor }, key, { toggle = false, range = false } = {}) {
  if (range && anchor != null && keys.includes(anchor)) {
    const [from, to] = [keys.indexOf(anchor), keys.indexOf(key)].sort((a, b) => a - b);
    return { selected: new Set(keys.slice(from, to + 1)), anchor };
  }
  if (!toggle) return { selected: new Set([key]), anchor: key };
  const next = new Set(selected);
  if (!next.delete(key)) next.add(key);
  return { selected: next, anchor: key };
}

export function timeLabel(at, now = Date.now(), locale) {
  if (!at) return "";
  const age = ageGroup(at, now);
  if (age === "Today") return new Date(at).toLocaleTimeString(locale, { hour: "numeric", minute: "2-digit" });
  return new Date(at).toLocaleDateString(locale, { day: "numeric", month: "short", ...(new Date(at).getFullYear() === new Date(now).getFullYear() ? {} : { year: "numeric" }) });
}
