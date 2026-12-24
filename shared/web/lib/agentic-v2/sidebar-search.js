/**
 * The Agentic Chat half of the sidebar's "Search chats ⌘K" palette.
 * ------------------------------------------------------------------
 * Studio's GET /agentic/threads/search for synced chats (signed in only)
 * and a title match over this device's chats. Each row opens
 * /agentic-chat/<id>. The palette merges these with the Quick Chat and
 * Compare matches on every page (lib/chat/unified-history.js); the
 * sidebar's own Agentic search box is gone.
 */

import { AGENTIC_CHAT_PATH } from "@/lib/agentic-chat/constants";
import { sidebarRows } from "./sidebar";

/** Is this an Agentic Chat route? (The palette now searches agentic threads on every route.) */
export function isAgenticRoute(pathname) {
  const p = String(pathname || "");
  return p === AGENTIC_CHAT_PATH || p.startsWith(`${AGENTIC_CHAT_PATH}/`) || p === "/soul" || p.startsWith("/soul/");
}

/**
 * @returns {Promise<Array<{id:string, title:string, href:string, updatedAt:number}>>}
 */
export async function searchAgenticThreads(query, { api, device, signedIn, limit = 20 } = {}) {
  const q = String(query || "").trim();
  if (!q) return [];
  const synced = signedIn && api ? await api.searchThreads(q, { limit }).catch(() => []) : [];
  const local = device ? (await device.listThreads().catch(() => ({ threads: [] })))?.threads || [] : [];
  const needle = q.toLowerCase();
  const hits = (Array.isArray(synced) ? synced : []).filter((r) => r?.thread?.id);
  /* What Studio matched (title or message text), and its snippet, by thread id. */
  const how = new Map(hits.map((r) => [r.thread.id, { matched: r.matched || "title", snippet: r.snippet || "" }]));
  const rows = sidebarRows(
    hits.map((r) => r.thread),
    local.filter((t) => t?.id && String(t.title || "").toLowerCase().includes(needle)),
  );
  return rows.map((r) => ({ ...paletteRow(r), ...(how.get(r.id) && !r.device ? how.get(r.id) : { matched: "title", snippet: "" }) }));
}

/**
 * The Agentic half of the palette's list before anything is typed (on every
 * route): the newest synced and on-device threads, archived ones left out.
 * `agentic: true` makes the palette open each row with onNavigate(href).
 *
 * @returns {Promise<Array<{id:string, title:string, href:string, updatedAt:number, agentic:true}>>}
 */
export async function recentAgenticThreads({ api, device, signedIn, limit = 20 } = {}) {
  const [synced, local] = await Promise.all([
    signedIn && api ? api.listThreads({ limit }).catch(() => null) : null,
    device ? device.listThreads().catch(() => null) : null,
  ]);
  return sidebarRows(synced?.threads || [], (local?.threads || []).filter((t) => t?.id))
    .filter((r) => !r.archived)
    .slice(0, limit)
    .map((r) => ({ ...paletteRow(r), agentic: true }));
}

function paletteRow(r) {
  return {
    id: r.id,
    title: r.title,
    updatedAt: r.at,
    device: Boolean(r.device),
    href: `${AGENTIC_CHAT_PATH}/${encodeURIComponent(r.id)}`,
  };
}
