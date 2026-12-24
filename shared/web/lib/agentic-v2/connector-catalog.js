/**
 * Connector catalog (Browse) and in-chat suggestions — pure, shared by
 * the BFF, the Connectors page and the chat screen.
 * ------------------------------------------------------------------
 * Studio lists public connectors (a curated "featured" list plus the public
 * registry). The browser sees only publicCatalogItem(): never a full server
 * URL (a URL may carry a key in its query), only its host.
 *
 * Suggestions are featured, verified entries the user hasn't connected,
 * each with lowercase trigger words. matchSuggestion() checks the text the
 * user sent (whole words, any case, multi-word phrases) and picks at most
 * one; nothing is ever sent to a model. Dismissals live in localStorage
 * under the signed-in account's scope (the same `u_<id>` scope the thread
 * repository uses), for 30 days.
 */

import { CONNECTORS_PATH } from "./connectors";
import { UUID_RE } from "./ids";
import { tx } from "@/lib/i18n/translate";
import { msg } from "@/lib/i18n/msg";
import { lazyText } from "./lazy-text";

export const CATALOG_CATEGORIES = [
  "Productivity",
  "Developer tools",
  "Data & analytics",
  "Finance & crypto",
  "Marketing & sales",
  "Communication",
  "Design & media",
  "Search & web",
  "Other",
];
export const AUTH_HINTS = ["oauth", "token", "none"];
export const AUTH_HINT_WORDS = lazyText({
  oauth: msg("agents:lib.connectorCatalog.authHint.oauth", "Sign in"),
  token: msg("agents:lib.connectorCatalog.authHint.token", "Needs an access key"),
  none: msg("agents:lib.connectorCatalog.authHint.none", "No sign-in"),
});

/* CATALOG_CATEGORIES are values (sent to Studio as ?category=); show one
   with categoryLabel(). */
const CATEGORY_LABELS = {
  Productivity: msg("agents:lib.connectorCatalog.category.productivity", "Productivity"),
  "Developer tools": msg("agents:lib.connectorCatalog.category.developerTools", "Developer tools"),
  "Data & analytics": msg("agents:lib.connectorCatalog.category.data", "Data & analytics"),
  "Finance & crypto": msg("agents:lib.connectorCatalog.category.finance", "Finance & crypto"),
  "Marketing & sales": msg("agents:lib.connectorCatalog.category.marketing", "Marketing & sales"),
  Communication: msg("agents:lib.connectorCatalog.category.communication", "Communication"),
  "Design & media": msg("agents:lib.connectorCatalog.category.design", "Design & media"),
  "Search & web": msg("agents:lib.connectorCatalog.category.search", "Search & web"),
  Other: msg("agents:lib.connectorCatalog.category.other", "Other"),
};

/** A catalog category's label in the reader's language (unknown → as given). */
export function categoryLabel(category) {
  const m = CATEGORY_LABELS[category];
  return m ? tx(m.key, m.defaultValue) : category;
}

export const MAX_CATALOG_QUERY = 100;
export const MAX_CATALOG_CURSOR = 200;
export const COMMUNITY_WARNING = "Community connectors aren't checked by us. Only add ones you trust.";
/** COMMUNITY_WARNING in the reader's language. */
export const communityWarning = () => tx("agents:lib.connectorCatalog.communityWarning", "Community connectors aren't checked by us. Only add ones you trust.");

const HOST_RE = /^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?)*$/i;
const CURSOR_RE = /^[\x21-\x7e]+$/;

export const isCatalogId = (s) => typeof s === "string" && UUID_RE.test(s);

/** Plain one-line text: no control characters or markup. */
function cleanText(v, max) {
  if (typeof v !== "string") return null;
  const t = v
    // [^<>]: a stray "<" ends the tag search (a run of "<" was rescanned to its end from each one).
    .replace(/<[^<>]*>/g, " ")
    .replace(/[\u0000-\u001f\u007f-\u009f<>]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return t ? t.slice(0, max) : null;
}

/** An icon address the page may load: https only, no credentials, else null. */
export function safeIconUrl(raw) {
  if (typeof raw !== "string" || raw.length > 2048) return null;
  try {
    const u = new URL(raw.trim());
    if (u.protocol !== "https:" || !u.hostname || u.username || u.password) return null;
    return u.href;
  } catch {
    return null;
  }
}

/** Where a suggestion chip points: Browse, opened at that entry. */
export const browsePath = (id) => `${CONNECTORS_PATH}?browse=${encodeURIComponent(id)}`;

/** `?browse=<id>` of the Connectors page → the catalog id, or null. */
export function browseTarget(search) {
  const q = new URLSearchParams(typeof search === "string" ? search : "");
  if (!q.has("browse")) return null;
  const id = q.get("browse");
  return isCatalogId(id) ? id.toLowerCase() : "";
}

// ---------------------------------------------------------------- catalog

/**
 * A search request's query string → the params sent to Studio
 * ({q?, category?, featured?, cursor?}) or {problem} (a sentence).
 */
export function catalogParams(searchParams) {
  const sp = searchParams instanceof URLSearchParams ? searchParams : new URLSearchParams(searchParams || "");
  const out = {};
  const q = sp.get("q");
  if (q != null) {
    if (q.length > MAX_CATALOG_QUERY) return { problem: `Keep the search under ${MAX_CATALOG_QUERY} characters.` };
    const t = q.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
    if (t) out.q = t;
  }
  const category = sp.get("category");
  if (category) {
    if (!CATALOG_CATEGORIES.includes(category)) return { problem: "Pick a category from the list." };
    out.category = category;
  }
  const featured = sp.get("featured");
  if (featured) {
    if (featured !== "1") return { problem: "That filter isn't available." };
    out.featured = "1";
  }
  const cursor = sp.get("cursor");
  if (cursor) {
    if (cursor.length > MAX_CATALOG_CURSOR || !CURSOR_RE.test(cursor)) return { problem: "Couldn't load more. Search again." };
    out.cursor = cursor;
  }
  return { params: out };
}

/** The params as a query string (stable order). */
export function catalogQueryString(params = {}) {
  const sp = new URLSearchParams();
  for (const k of ["q", "category", "featured", "cursor"]) if (params[k]) sp.set(k, String(params[k]));
  return sp.toString();
}

/** One Studio catalog row → what the browser may see, or null. */
export function publicCatalogItem(raw) {
  if (!raw || typeof raw !== "object" || !isCatalogId(raw.id)) return null;
  const title = cleanText(raw.title, 80);
  if (!title) return null;
  const host = typeof raw.remote_host === "string" && HOST_RE.test(raw.remote_host.trim()) ? raw.remote_host.trim().toLowerCase() : null;
  return {
    id: raw.id.toLowerCase(),
    title,
    description: cleanText(raw.description, 500),
    publisher: cleanText(raw.publisher, 80),
    icon_url: safeIconUrl(raw.icon_url),
    categories: Array.isArray(raw.categories) ? [...new Set(raw.categories.filter((c) => CATALOG_CATEGORIES.includes(c)))] : [],
    auth_hint: AUTH_HINTS.includes(raw.auth_hint) ? raw.auth_hint : null,
    featured: raw.featured === true,
    verified: raw.verified === true,
    remote_host: host,
  };
}

/** Studio's catalog body → {items, next_cursor}. */
export function publicCatalogPage(body) {
  const b = body?.data && typeof body.data === "object" && !Array.isArray(body.data) ? body.data : body || {};
  const items = (Array.isArray(b.items) ? b.items : []).slice(0, 100).map(publicCatalogItem).filter(Boolean);
  const c = b.next_cursor;
  const next_cursor = typeof c === "string" && c.length <= MAX_CATALOG_CURSOR && CURSOR_RE.test(c) ? c : null;
  return { items, next_cursor };
}

// ---------------------------------------------------------------- suggestions

export const MAX_SUGGESTIONS = 50;
const MAX_KEYWORDS = 30;
const MAX_KEYWORD = 60;
const MAX_MATCH_TEXT = 4000;

function cleanKeyword(k) {
  if (typeof k !== "string") return null;
  const t = k.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().toLowerCase();
  return t && t.length <= MAX_KEYWORD ? t : null;
}

/** Studio's suggestions body → {items:[{id, title, keywords, icon_url}]} (rows without words are dropped). */
export function publicSuggestions(body) {
  const b = body?.data && typeof body.data === "object" && !Array.isArray(body.data) ? body.data : body || {};
  const items = [];
  for (const raw of Array.isArray(b.items) ? b.items : []) {
    if (items.length >= MAX_SUGGESTIONS) break;
    if (!raw || typeof raw !== "object" || !isCatalogId(raw.id)) continue;
    const title = cleanText(raw.title, 60);
    const keywords = [...new Set((Array.isArray(raw.keywords) ? raw.keywords : []).map(cleanKeyword).filter(Boolean))].slice(0, MAX_KEYWORDS);
    if (!title || !keywords.length) continue;
    items.push({ id: raw.id.toLowerCase(), title, keywords, icon_url: safeIconUrl(raw.icon_url) });
  }
  return { items };
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** A keyword or phrase → a whole-word, any-case pattern (words of a phrase may be split by any spaces). */
export function keywordPattern(keyword) {
  const words = String(keyword ?? "")
    .toLowerCase()
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!words.length) return null;
  return new RegExp(`(?<![\\p{L}\\p{N}_])${words.map(escapeRe).join("\\s+")}(?![\\p{L}\\p{N}_])`, "iu");
}

/** Does `text` contain the keyword as whole word(s)? */
export function hasKeyword(text, keyword) {
  const re = keywordPattern(keyword);
  return Boolean(re && typeof text === "string" && re.test(text.slice(0, MAX_MATCH_TEXT).toLowerCase()));
}

/*
 * A connector's own one-word name is often a plain word too ("neon",
 * "linear", "notion", "slack", "drive"): "a pink neon sign" is not about
 * the Neon app. Such a NAME keyword counts only with app context next to
 * it (an app word after it, or a connect/sync verb before it), or written
 * as a name (capitalised) after in/on/to/from/with/via/using. Phrases and
 * other trigger words (Studio picks them on purpose) match as before.
 */
const NB = "[^\\p{L}\\p{N}_]";
const APP_NOUN_AFTER = new RegExp(
  `^(?:'s)?\\s+(?:workspace|account|database|db|project|board|page|app|integration|api|dashboard|docs|channel|repo|repository|branch|issue|ticket|table|connector|server|instance|cluster|inbox|vault|bucket|org|organization)s?(?!\\p{L}|\\p{N}|_)`,
  "iu",
);
const CONNECT_VERB_BEFORE = new RegExp(
  `(?:^|${NB})(?:connect|connected|connecting|sync|synced|syncing|link|linked|integrate|integrated|log\\s+into|sign\\s+into|log\\s+in\\s+to|sign\\s+in\\s+to)\\s+(?:(?:to|with|my|our|the|your)\\s+)*$`,
  "iu",
);
const PREPOSITION_BEFORE = new RegExp(`(?:^|${NB})(?:in|on|to|into|from|with|via|using)\\s+(?:(?:my|our|the|your)\\s+)?$`, "iu");
const CONTEXT_CHARS = 48;

/** Is this one-word keyword the connector's own name (or a word of it)? */
function isNameKeyword(keyword, title) {
  if (/\s/.test(keyword)) return false;
  const words = String(title || "")
    .toLowerCase()
    .split(/[^\p{L}\p{N}+.#]+/u)
    .filter(Boolean);
  return words.includes(keyword);
}

/** `text` (as typed, not lowercased) names the app `keyword` in an app-ish context. */
export function mentionsAppName(text, keyword) {
  const word = String(keyword ?? "").trim();
  if (!word || typeof text !== "string") return false;
  const re = new RegExp(`(?<![\\p{L}\\p{N}_])${escapeRe(word)}(?![\\p{L}\\p{N}_])`, "giu");
  const t = text.slice(0, MAX_MATCH_TEXT);
  for (const m of t.matchAll(re)) {
    const before = t.slice(Math.max(0, m.index - CONTEXT_CHARS), m.index);
    const after = t.slice(m.index + m[0].length, m.index + m[0].length + CONTEXT_CHARS);
    if (APP_NOUN_AFTER.test(after) || CONNECT_VERB_BEFORE.test(before)) return true;
    // Written as a name: capitalised, but not SHOUTED (all capitals count only for short names like "AWS").
    const asName = /^\p{Lu}/u.test(m[0]) && (m[0] !== m[0].toUpperCase() || word.length <= 3);
    if (asName && PREPOSITION_BEFORE.test(before)) return true;
  }
  return false;
}

/**
 * The one suggestion to offer for what the user sent, or null: the first
 * (Studio's order) that isn't dismissed and has a keyword in the text
 * (the connector's bare name only in app context, see mentionsAppName).
 * @param {string} text
 * @param {{id, title, keywords}[]} suggestions
 * @param {{dismissed?: Record<string, number> | Set<string>}} [opts]
 */
export function matchSuggestion(text, suggestions, { dismissed } = {}) {
  if (typeof text !== "string" || !text.trim() || !Array.isArray(suggestions)) return null;
  const isOff = (id) => (dismissed instanceof Set ? dismissed.has(id) : Boolean(dismissed && Object.prototype.hasOwnProperty.call(dismissed, id)));
  const raw = text.slice(0, MAX_MATCH_TEXT);
  const t = raw.toLowerCase();
  for (const s of suggestions) {
    if (!s?.id || isOff(s.id) || !Array.isArray(s.keywords)) continue;
    const hit = (k) => (isNameKeyword(String(k ?? "").trim().toLowerCase(), s.title) ? mentionsAppName(raw, k) : hasKeyword(t, k));
    if (s.keywords.some(hit)) return s;
  }
  return null;
}

// ---------------------------------------------------------------- dismissals

export const DISMISS_TTL_MS = 30 * 24 * 3600_000;
const MAX_DISMISSALS = 200;

/** The localStorage key for one account's dismissals (`scope` = userScope(id)). */
export const dismissalKey = (scope) => `agentic-v2:${scope}:connector-dismissed`;

function storageOf(storage) {
  if (storage) return storage;
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
}

/** {id: dismissedAtMs} still in force (30 days); {} when signed out, unreadable or blocked. */
export function readDismissals(scope, { storage, now = Date.now() } = {}) {
  if (!scope) return {};
  try {
    const s = storageOf(storage);
    const raw = s?.getItem(dismissalKey(scope));
    const parsed = raw ? JSON.parse(raw) : null;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const out = {};
    for (const [id, at] of Object.entries(parsed)) {
      if (isCatalogId(id) && Number.isFinite(at) && at <= now && now - at < DISMISS_TTL_MS) out[id] = at;
    }
    return out;
  } catch {
    return {};
  }
}

/** Remember that this account dismissed `id`; returns the dismissals now in force. */
export function saveDismissal(scope, id, { storage, now = Date.now() } = {}) {
  const current = readDismissals(scope, { storage, now });
  if (!scope || !isCatalogId(id)) return current;
  const next = { ...current, [id.toLowerCase()]: now };
  const kept = Object.fromEntries(
    Object.entries(next)
      .sort((a, b) => b[1] - a[1])
      .slice(0, MAX_DISMISSALS),
  );
  try {
    storageOf(storage)?.setItem(dismissalKey(scope), JSON.stringify(kept));
  } catch {
    /* blocked or full: dismissed for this page only */
  }
  return kept;
}
