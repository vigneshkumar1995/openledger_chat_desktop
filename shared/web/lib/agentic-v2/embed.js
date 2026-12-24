/**
 * The browser-extension embed surface (Phase 5 S5, plan §3.5/§3.6) — pure.
 * ------------------------------------------------------------------
 * `/agentic-chat?surface=extension` is the v2 chat inside the extension's
 * side panel (an iframe). Three rules live here so the middleware, the
 * config route and the screen agree:
 *
 *   1. Framing: ONLY that route, and only with `surface=extension`, sends
 *      `Content-Security-Policy: frame-ancestors chrome-extension://<id> …`
 *      for the ids in AGENTIC_EXTENSION_IDS (comma-separated). Empty or no
 *      valid id → `frame-ancestors 'none'`. Every other route is untouched.
 *   2. Messages in: `{type:"heyopen:page", version:1, page:{title, url,
 *      text, selection?, mode}}` is accepted only from `window.parent` and
 *      only when the event's origin is one of those extension origins.
 *   3. Message out: `{type:"heyopen:ready"}` to the parent, on every mount.
 *
 * Edge-safe (imported by middleware.js): no Node APIs.
 */

import { tx } from "@/lib/i18n/translate";

export const EMBED_SURFACE = "extension";
export const PAGE_MESSAGE = "heyopen:page";
export const READY_MESSAGE = "heyopen:ready";
export const MAX_PAGE_TEXT = 60_000;
export const MAX_PAGE_TITLE = 300;
const MAX_URL = 2048;

/** Chrome extension ids are 32 letters a–p. */
const EXTENSION_ID_RE = /^[a-p]{32}$/;

/** AGENTIC_EXTENSION_IDS → ["chrome-extension://<id>", …] (invalid ids dropped). */
export function extensionOrigins(raw) {
  return [
    ...new Set(
      String(raw || "")
        .split(",")
        .map((s) => s.trim())
        .filter((s) => EXTENSION_ID_RE.test(s))
        .map((id) => `chrome-extension://${id}`),
    ),
  ];
}

/** /agentic-chat and /agentic-chat/<thread id> — never the side pages. */
export function isEmbedPath(pathname) {
  if (pathname === "/agentic-chat" || pathname === "/agentic-chat/") return true;
  const m = /^\/agentic-chat\/([^/]+)\/?$/.exec(pathname || "");
  return Boolean(m && /^(?:[0-9a-f-]{36}|tmp_[0-9A-Za-z]{1,60})$/i.test(m[1]));
}

export const isEmbedSurface = (searchParams) => {
  try {
    return (searchParams?.get?.("surface") || "") === EMBED_SURFACE;
  } catch {
    return false;
  }
};

/**
 * The CSP header value for this request, or null to leave the response
 * alone (every non-embed request).
 */
export function embedFrameAncestors(pathname, searchParams, rawIds) {
  if (!isEmbedPath(pathname) || !isEmbedSurface(searchParams)) return null;
  const origins = extensionOrigins(rawIds);
  return `frame-ancestors ${origins.length ? origins.join(" ") : "'none'"}`;
}

const clean = (s, n) => (typeof s === "string" ? s.replace(/\s+/g, " ").trim().slice(0, n) : "");

function httpUrl(u) {
  if (typeof u !== "string" || u.length > MAX_URL) return null;
  try {
    const url = new URL(u);
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
}

/**
 * A page from the extension → the attached document the run carries:
 * {kind:"page", title, url, text, mode}. Null when it isn't one.
 */
export function pageDocument(page) {
  if (!page || typeof page !== "object") return null;
  const url = httpUrl(page.url);
  const text = typeof page.text === "string" ? page.text.trim().slice(0, MAX_PAGE_TEXT) : "";
  if (!url || !text) return null;
  const title = clean(page.title, MAX_PAGE_TITLE) || url.slice(0, MAX_PAGE_TITLE);
  return { kind: "page", title, url, text, mode: page.mode === "selection" ? "selection" : "page" };
}

/**
 * A `message` event → the page document, or null when it must be ignored
 * (wrong sender, wrong origin, wrong shape).
 */
export function readPageMessage(event, { allowedOrigins, parent }) {
  if (!event || !Array.isArray(allowedOrigins) || !allowedOrigins.length) return null;
  if (parent == null || event.source !== parent) return null;
  if (!allowedOrigins.includes(event.origin)) return null;
  const d = event.data;
  if (!d || typeof d !== "object" || d.type !== PAGE_MESSAGE || d.version !== 1) return null;
  return pageDocument(d.page);
}

/** Tell the parent (whichever allowed extension it is) that a page can come. */
export function postReady(parent, allowedOrigins) {
  if (!parent || typeof parent.postMessage !== "function") return 0;
  let sent = 0;
  for (const origin of allowedOrigins || []) {
    try {
      // A non-matching targetOrigin is dropped by the browser, so only the
      // real parent ever receives it.
      parent.postMessage({ type: READY_MESSAGE }, origin);
      sent += 1;
    } catch {
      /* ignore */
    }
  }
  return sent;
}

/** The chip's words: "Page: <title>" / "Selection from <title>". */
export function pageChipLabel(doc) {
  if (!doc) return "";
  const t = doc.title.length > 60 ? `${doc.title.slice(0, 59)}…` : doc.title;
  return doc.mode === "selection" ? tx("agents:lib.embed.selectionFrom", "Selection from {{title}}", { title: t }) : t;
}

// ------------------------------------------------------------ BFF side

/**
 * The run body's `documents` → the valid page documents (at most one).
 * Anything else is dropped.
 */
export function cleanDocuments(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (const d of raw.slice(0, 3)) {
    if (d?.kind !== "page") continue;
    const doc = pageDocument(d);
    if (doc) out.push(doc);
    if (out.length) break;
  }
  return out;
}

export const MAX_FILE_DOCUMENTS = 5;
export const MAX_FILE_DOCUMENT_CHARS = 200_000;
export const MAX_FILE_DOCUMENTS_CHARS = 400_000;
export const FILE_DOCUMENT_MIMES = Object.freeze(["text/plain", "text/markdown", "text/csv", "application/json", "text/html"]);
const MAX_FILE_NAME = 200;

/** "Text/CSV; charset=utf-8" → "text/csv", or "" when it isn't a string. */
const baseMime = (mime) => (typeof mime === "string" ? mime.split(";")[0].trim().toLowerCase() : "");

function fileDocument(d) {
  const name = clean(d.name, MAX_FILE_NAME);
  const mime = baseMime(d.mime);
  if (!name || typeof d.text !== "string" || !FILE_DOCUMENT_MIMES.includes(mime)) return null;
  return { kind: "file", name, mime, text: d.text };
}

/**
 * The run body's `documents` for the harness: every `kind: "file"` entry
 * (a text file read in the browser) plus the first valid page
 * (cleanDocuments). {ok: true, documents} or {ok: false, message} when a
 * file is malformed, not a text type, or over the count / size limits.
 */
export function runDocuments(raw) {
  if (!Array.isArray(raw)) return { ok: true, documents: [] };
  const rawFiles = raw.filter((d) => d?.kind === "file");
  if (rawFiles.length > MAX_FILE_DOCUMENTS) return { ok: false, message: `Attach at most ${MAX_FILE_DOCUMENTS} files to one message.` };
  const files = rawFiles.map(fileDocument);
  if (files.includes(null)) return { ok: false, message: "Only plain text, Markdown, CSV, JSON and HTML files can be attached." };
  if (files.some((f) => f.text.length > MAX_FILE_DOCUMENT_CHARS)) return { ok: false, message: "A file is too long to read. Try a shorter one." };
  if (files.reduce((n, f) => n + f.text.length, 0) > MAX_FILE_DOCUMENTS_CHARS) return { ok: false, message: "These files are too long to read together. Try fewer." };
  return { ok: true, documents: [...files, ...cleanDocuments(raw.filter((d) => d?.kind === "page"))] };
}

/**
 * Documents → the harness's `file_chunks` (`[{source, text}]`), the
 * existing attached-documents path: the harness wraps them as untrusted
 * data before the model reads them.
 */
export function documentsToFileChunks(docs) {
  return (docs || []).map((d) => ({
    source:
      d.kind === "file"
        ? `Attached file "${d.name}" (${d.mime})`
        : `${d.mode === "selection" ? "Selected text from the web page" : "Web page"} "${d.title}" (${d.url})`,
    text: d.text,
  }));
}
