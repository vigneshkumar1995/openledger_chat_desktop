/**
 * One History for Quick Chat, Compare and Agentic Chat.
 * ------------------------------------------------------------------
 * Pure helpers behind the sidebar's History (components/agentic-v2/
 * sidebar-threads.jsx) and the search palette (components/chat/
 * search-dialog.jsx). Two stores feed them:
 *   - the device conversation store: Quick Chat, Compare, agent chats and
 *     chats from the first Agentic Chat screen — told apart by the marker
 *     maps in ./agent-conversations.js, ./council-conversations.js and
 *     ./agentic-chat-conversations.js, exactly as the sidebar always did;
 *   - Agentic Chat v2: synced threads (Studio) and device-only threads.
 *
 * Every row comes out in ONE shape, so grouping (Pinned / folders /
 * Recent), sorting and search ranking never need to know where a row
 * came from. Only opening it and its menu actions do, through `source`.
 */

import { SOURCE_CLASSIC, SOURCE_DEVICE_AGENTIC, folderKey, metaFor } from "./history-meta";

export const KIND_QUICK = "quick";
export const KIND_COMPARE = "compare";
export const KIND_AGENTIC = "agentic";
export const KIND_AGENT = "agent";

/** Where a row lives, which decides how it opens and where its flags are kept. */
export const ROW_CLASSIC = "classic"; // device conversation store; opens via the page's onSelect(id)
export const ROW_SYNCED = "synced"; // Agentic v2, Studio; flags on the server
export const ROW_DEVICE = "device"; // Agentic v2, this device only; flags in history-meta

/**
 * Which kind a device-store conversation is. Agent before Compare before
 * Agentic, the order the sidebar's row badges have always used.
 *
 * @param {string} id
 * @param {{agents?: object, councils?: object, agenticChats?: object}} maps
 */
export function classicKind(id, { agents = {}, councils = {}, agenticChats = {} } = {}) {
  if (agents[id]) return KIND_AGENT;
  if (councils[id]) return KIND_COMPARE;
  if (agenticChats[id]) return KIND_AGENTIC;
  return KIND_QUICK;
}

/**
 * Device-store threads → History rows.
 *
 * @param {Array<{id:string, title?:string, updatedAt?:number}>} threads
 * @param {object} maps see classicKind
 * @param {object} meta lib/chat/history-meta.js map
 */
export function classicRows(threads = [], maps = {}, meta = {}) {
  return threads
    .filter((t) => t?.id)
    .map((t) => {
      const flags = metaFor(SOURCE_CLASSIC, t.id, meta);
      return {
        key: `${ROW_CLASSIC}:${t.id}`,
        id: t.id,
        title: t.title || "",
        at: Number(t.updatedAt) || 0,
        kind: classicKind(t.id, maps),
        source: ROW_CLASSIC,
        device: true,
        pinned: Boolean(flags.pinned),
        archived: Boolean(flags.archived),
        folder: flags.folder || null,
      };
    });
}

/**
 * Agentic v2 rows (lib/agentic-v2/sidebar.js sidebarRows) → History rows.
 * Synced rows keep the server's flags; device rows take theirs from meta,
 * since the server has never heard of them.
 */
export function agenticRows(rows = [], meta = {}) {
  return rows
    .filter((r) => r?.id)
    .map((r) => {
      const source = r.device ? ROW_DEVICE : ROW_SYNCED;
      const flags = r.device ? metaFor(SOURCE_DEVICE_AGENTIC, r.id, meta) : r;
      return {
        ...r,
        key: `${source}:${r.id}`,
        kind: KIND_AGENTIC,
        source,
        pinned: Boolean(flags.pinned),
        archived: Boolean(flags.archived),
        folder: flags.folder || null,
      };
    });
}

/** Newest first, across every source. Ties keep their input order. */
export function mergeHistory(...lists) {
  return lists
    .flat()
    .filter(Boolean)
    .map((row, i) => [row, i])
    .sort((a, b) => (b[0].at || 0) - (a[0].at || 0) || a[1] - b[1])
    .map(([row]) => row);
}

/**
 * Search hits from both stores → one ranked list: title matches before
 * message matches, and within each, newest first. A synced chat the
 * server matched on its text counts as a message match.
 *
 * @param {Array<{id, title, updatedAt, snippet?, match?}>} classicHits repo.search()
 * @param {Array<{id, title, updatedAt, href, matched?, snippet?, device?}>} agenticHits
 * @param {(id:string) => string} kindOfClassic
 */
export function mergeSearchHits(classicHits = [], agenticHits = [], kindOfClassic = () => KIND_QUICK) {
  const rows = [
    ...classicHits.map((h) => ({
      ...h,
      key: `${ROW_CLASSIC}:${h.id}`,
      kind: kindOfClassic(h.id),
      source: ROW_CLASSIC,
      titleHit: h.match !== "message",
    })),
    ...agenticHits.map((h) => ({
      ...h,
      key: `${h.device ? ROW_DEVICE : ROW_SYNCED}:${h.id}`,
      kind: KIND_AGENTIC,
      source: h.device ? ROW_DEVICE : ROW_SYNCED,
      titleHit: h.matched !== "message",
    })),
  ];
  return rows
    .map((row, i) => [row, i])
    .sort((a, b) => Number(b[0].titleHit) - Number(a[0].titleHit) || (b[0].updatedAt || 0) - (a[0].updatedAt || 0) || a[1] - b[1])
    .map(([row]) => row);
}

const byName = (a, b) => a.localeCompare(b, undefined, { sensitivity: "base" });

/**
 * Every folder name the reader can file into: labels on chats (any view)
 * and folders made with "New folder", once each regardless of case (the
 * first spelling seen wins), A–Z.
 *
 * @param {Array<{folder?:string|null}>} rows
 * @param {string[]} created lib/chat/history-meta.js createdFolders()
 */
export function listFolderNames(rows = [], created = []) {
  const seen = new Map();
  for (const name of [...rows.map((r) => r?.folder), ...created]) {
    const clean = String(name || "").trim();
    if (clean && !seen.has(folderKey(clean))) seen.set(folderKey(clean), clean);
  }
  return [...seen.values()].sort(byName);
}

/**
 * groupRows()' folders plus the created ones that hold no shown chat yet
 * (they show as empty), A–Z. A created folder whose name matches a label
 * in another case is the same folder and is not shown twice.
 */
export function withCreatedFolders(folders = [], created = []) {
  const have = new Set(folders.map((f) => folderKey(f.name)));
  const empty = created.filter((n) => !have.has(folderKey(n))).map((name) => ({ name, rows: [] }));
  return [...folders, ...empty].sort((a, b) => byName(a.name, b.name));
}
