/**
 * Usage history for Settings → Usage: one row per chat, research report,
 * document or media job, newest first.
 * ------------------------------------------------------------------
 * GET /proxyllm/usage-history?cursor=&limit=&days= ->
 *   { entries: [{ id, at, product, kind, title, thread_id, messages,
 *                 credits, cost_usd }],
 *     next_cursor, credits_per_usd }
 * GET /proxyllm/usage-history.csv?days= -> the same rows as a CSV file.
 *
 * Only the fields above leave this module, each checked: anything else in
 * the payload (a model id, a provider) never reaches the page.
 */

import nodeServerAxios from "@/lib/auth/node-server-axios";
import { creditBalance } from "@/lib/billing/usage";
import { usdToCredits } from "@/lib/agentic-v2/money";

export const HISTORY_PAGE_SIZE = 25;
export const HISTORY_DAYS = 30;

const PRODUCTS = new Set(["agentic", "quick", "compare", "other", "tool"]);
const KINDS = new Set(["chat", "research", "document", "image", "video", "audio", "other", "tool"]);
const THREAD_ID = /^[A-Za-z0-9_-]{1,128}$/;
const TITLE_MAX = 200;
const CURSOR_MAX = 512;

/**
 * @typedef {object} UsageEntry
 * @property {string} id
 * @property {string|null} at        ISO timestamp
 * @property {"agentic"|"quick"|"compare"|"other"} product
 * @property {"chat"|"research"|"document"|"image"|"video"|"audio"|"other"} kind
 * @property {string|null} title
 * @property {string|null} threadId  only ids safe to put in a URL path
 * @property {number} messages
 * @property {number|null} credits   never below 0; null when unknown
 */

const finite = (value) => {
  if (value === null || value === undefined || value === "" || typeof value === "boolean") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
};

function entryId(raw) {
  if (typeof raw === "string" && raw.trim()) return raw.trim();
  return typeof raw === "number" && Number.isFinite(raw) ? String(raw) : null;
}

function isoTime(raw) {
  if (typeof raw !== "string") return null;
  return Number.isNaN(new Date(raw).getTime()) ? null : raw;
}

function title(raw) {
  if (typeof raw !== "string") return null;
  const text = raw.replace(/\s+/g, " ").trim();
  return text ? text.slice(0, TITLE_MAX) : null;
}

/** @returns {UsageEntry|null} */
function adaptEntry(raw, rate) {
  if (!raw || typeof raw !== "object") return null;
  const id = entryId(raw.id);
  if (!id) return null;
  const messages = finite(raw.messages);
  const credits = finite(raw.credits) ?? usdToCredits(finite(raw.cost_usd), rate);
  return {
    id,
    at: isoTime(raw.at),
    product: PRODUCTS.has(raw.product) ? raw.product : "other",
    kind: KINDS.has(raw.kind) ? raw.kind : "other",
    title: title(raw.title),
    threadId: typeof raw.thread_id === "string" && THREAD_ID.test(raw.thread_id) ? raw.thread_id : null,
    messages: messages !== null && messages > 0 ? Math.floor(messages) : 0,
    credits: creditBalance(credits),
  };
}

/**
 * A history page as the page reads it.
 * @returns {{ entries: UsageEntry[], nextCursor: string|null }}
 */
export function adaptUsageHistory(payload) {
  const data = payload?.data ?? payload;
  const rate = finite(data?.credits_per_usd);
  const list = Array.isArray(data?.entries) ? data.entries : [];
  const cursor = data?.next_cursor;
  return {
    entries: list.map((raw) => adaptEntry(raw, rate !== null && rate > 0 ? rate : null)).filter(Boolean),
    nextCursor: typeof cursor === "string" && cursor && cursor.length <= CURSOR_MAX ? cursor : null,
  };
}

/** `next` after `current`, without a row the cursor handed back twice. */
export function appendEntries(current, next) {
  const seen = new Set(current.map((e) => e.id));
  return [...current, ...next.filter((e) => !seen.has(e.id))];
}

export async function getUsageHistory({ cursor = null, limit = HISTORY_PAGE_SIZE, days = HISTORY_DAYS, signal } = {}) {
  const params = { limit, days, ...(cursor ? { cursor } : {}) };
  const res = await nodeServerAxios.get("/proxyllm/usage-history", { params, signal });
  return adaptUsageHistory(res.data);
}

/** The CSV export as a Blob, ready for saveBlob. */
export async function getUsageHistoryCsv({ days = HISTORY_DAYS, signal } = {}) {
  const res = await nodeServerAxios.get("/proxyllm/usage-history.csv", { params: { days }, responseType: "blob", signal });
  return res.data instanceof Blob ? res.data : new Blob([res.data ?? ""], { type: "text/csv" });
}

export function usageHistoryFileName(now = new Date()) {
  const pad = (n) => String(n).padStart(2, "0");
  return `usage-history-${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}.csv`;
}
