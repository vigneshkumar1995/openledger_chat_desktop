/**
 * Sidebar organisation (M2, plan §3.2): grouping, search highlights and
 * folder names. Pure, so the sidebar renders the same in tests.
 */

import { tx } from "@/lib/i18n/translate";

export const FOLDER_MAX = 60;
export const UNDO_MS = 6000;
/** Fired on window when device threads were added by something other than the chat on screen (a guest's chats adopted at sign-in). */
export const DEVICE_THREADS_CHANGED_EVENT = "agentic-v2:device-threads-changed";

/** A folder name the user typed → the stored value (null clears it). */
export function cleanFolder(name) {
  const t = typeof name === "string" ? name.replace(/\s+/g, " ").trim().slice(0, FOLDER_MAX) : "";
  return t || null;
}

/**
 * A snippet and the query → [{text, hit}] parts. Studio may mark hits
 * itself with <b>…</b> or [[…]]; otherwise the query words are matched
 * case-insensitively. Never HTML: the parts are rendered as text.
 */
export function highlightParts(snippet, q) {
  // A snippet is a line or two; anything longer is cut so the lazy matches below stay cheap.
  const s = String(snippet || "").slice(0, 2000);
  if (/<b>|\[\[/.test(s)) {
    const parts = [];
    const re = /<b>(.*?)<\/b>|\[\[(.*?)\]\]/g;
    let last = 0;
    let m;
    while ((m = re.exec(s))) {
      if (m.index > last) parts.push({ text: stripTags(s.slice(last, m.index)), hit: false });
      parts.push({ text: stripTags(m[1] ?? m[2]), hit: true });
      last = re.lastIndex;
    }
    if (last < s.length) parts.push({ text: stripTags(s.slice(last)), hit: false });
    return parts.filter((p) => p.text);
  }
  const words = String(q || "")
    .slice(0, 200)
    .trim()
    .split(/\s+/)
    .filter((w) => w.length > 1)
    .slice(0, 12)
    .map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  if (!words.length) return s ? [{ text: s, hit: false }] : [];
  const re = new RegExp(`(${words.join("|")})`, "gi");
  // split() with one capture group puts the matches at the odd indexes.
  return s
    .split(re)
    .map((text, i) => ({ text, hit: i % 2 === 1 }))
    .filter((p) => p.text);
}

const stripTags = (t) => String(t || "").replace(/<[^>]*>/g, "");

/** Synced Studio rows + device rows → display rows (newest first). */
export function sidebarRows(synced = [], device = []) {
  const rows = [
    ...synced.map((t) => ({
      id: t.id,
      title: t.title || tx("agents:lib.sidebar.untitled", "Untitled"),
      at: Date.parse(t.last_run_at || t.updated_at || 0) || 0,
      device: false,
      pinned: Boolean(t.pinned),
      archived: Boolean(t.archived),
      folder: t.folder || null,
      project_id: t.project_id || null,
    })),
    ...device.map((t) => ({ id: t.id, title: t.title || tx("agents:lib.sidebar.untitled", "Untitled"), at: Number(t.updated_at) || 0, device: true, pinned: false, archived: false, folder: null, project_id: null })),
  ];
  return rows.sort((a, b) => b.at - a.at);
}

/** Rows → {pinned, folders:[{name, rows}], recent}. Archived rows are left out. */
export function groupRows(rows) {
  const live = rows.filter((r) => !r.archived);
  const pinned = live.filter((r) => r.pinned);
  const byFolder = new Map();
  const recent = [];
  for (const r of live) {
    if (r.pinned) continue;
    if (r.folder) {
      if (!byFolder.has(r.folder)) byFolder.set(r.folder, []);
      byFolder.get(r.folder).push(r);
    } else recent.push(r);
  }
  const folders = [...byFolder.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([name, list]) => ({ name, rows: list }));
  return { pinned, folders, recent };
}
