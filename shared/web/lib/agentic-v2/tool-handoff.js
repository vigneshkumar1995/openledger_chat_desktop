/**
 * Tool page → Agentic Chat hand-off (T1 T3). Browser only.
 * ------------------------------------------------------------------
 * A tool page (/ai-tools/<slug>) leaves the person's prompt here and opens
 * `/agentic-chat?preset=<slug>`; the chat takes it ONCE and starts the run
 * with it. Signed out, the page keeps it while the person signs in, and
 * the chat (or any app page after a sign-in that left the site, see
 * components/tool-pages/tool-handoff-resume.jsx) picks it up after.
 *
 * Same pattern as office-ask.js: localStorage (a new tab or a sign-in
 * round trip starts with empty sessionStorage), short-lived (10 minutes)
 * and removed when read, so it never shows up in a later chat.
 *
 * Shared browsers: a hand-off records WHO left it (`owner`, a fingerprint
 * of the session token, never the token) when that person was signed in.
 * The chat starts the run at once only for that same session; a hand-off
 * left signed out, or by someone else, only fills the message box and
 * waits for Send. A sign-out clears any waiting hand-off.
 *
 * A picked file can't go in localStorage, so its bytes wait in IndexedDB
 * (as an ArrayBuffer, which every engine can store) under one fixed key
 * with the same lifetime; it is deleted when the hand-off
 * is read, replaced, or found stale. Only the file's name, type and size
 * are in localStorage.
 */

import { fingerprint } from "@/lib/auth/user-cache";

export const TOOL_HANDOFF_KEY = "agentic-tools:handoff";
export const TOOL_HANDOFF_TTL_MS = 10 * 60_000;
export const TOOL_PRESET_PARAM = "preset";
const MAX_CHARS = 20_000;
/** The composer's own caps decide in the end; this only stops a huge file being parked. */
export const MAX_HANDOFF_FILE_BYTES = 50 * 1024 * 1024;

const DB_NAME = "agentic-tools";
const STORE = "files";
const FILE_KEY = "handoff";
const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;

function store() {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
}

function idb() {
  try {
    return typeof indexedDB !== "undefined" ? indexedDB : null;
  } catch {
    return null;
  }
}

function openDb() {
  const factory = idb();
  if (!factory) return Promise.resolve(null);
  return new Promise((resolve) => {
    let req;
    try {
      req = factory.open(DB_NAME, 1);
    } catch {
      return resolve(null);
    }
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => resolve(null);
    req.onblocked = () => resolve(null);
  });
}

async function withStore(mode, fn) {
  const db = await openDb();
  if (!db) return null;
  try {
    return await new Promise((resolve) => {
      let out = null;
      const tx = db.transaction(STORE, mode);
      const os = tx.objectStore(STORE);
      const r = fn(os);
      if (r) r.onsuccess = () => (out = r.result ?? null);
      tx.oncomplete = () => resolve(out);
      tx.onerror = () => resolve(null);
      tx.onabort = () => resolve(null);
    });
  } catch {
    return null;
  } finally {
    db.close();
  }
}

function bytesOf(file) {
  if (typeof file.arrayBuffer === "function") return file.arrayBuffer();
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(r.error);
    r.readAsArrayBuffer(file);
  });
}

async function putFile(file) {
  let bytes;
  try {
    bytes = await bytesOf(file);
  } catch {
    return null;
  }
  return withStore("readwrite", (os) => os.put(bytes, FILE_KEY));
}
const getFile = () => withStore("readonly", (os) => os.get(FILE_KEY));
export const dropHandoffFile = () => withStore("readwrite", (os) => os.delete(FILE_KEY));

function readRaw(s) {
  try {
    const raw = s.getItem(TOOL_HANDOFF_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

/**
 * Whose session a hand-off belongs to: a fingerprint of the session token
 * (lib/auth/user-cache.js), so a hand-off can be matched to the session
 * that left it without keeping the token. null when signed out.
 */
export function handoffOwner(token) {
  return typeof token === "string" && token ? fingerprint(token) : null;
}

/** Removes the waiting hand-off and its file (sign-out, or found stale). */
export async function clearToolHandoff() {
  const s = store();
  try {
    s?.removeItem(TOOL_HANDOFF_KEY);
  } catch {
    /* blocked storage: nothing to clear */
  }
  await dropHandoffFile();
}

const fresh = (h, now) => typeof h?.at === "number" && now - h.at <= TOOL_HANDOFF_TTL_MS && h.at - now <= TOOL_HANDOFF_TTL_MS;

/**
 * Leaves the prompt (and the picked file) for the chat.
 * `owner`: handoffOwner(token) of the signed-in person (ignored when signedOut).
 * `autoSend: false`: only fill the chat's box (and attach the file), never
 * start the run (a result carried over by "Continue in chat").
 * @param {{slug:string, text:string, file?:File|Blob|null, assetId?:string|null, assetIds?:string[]|null, signedOut?:boolean, owner?:string|null, autoSend?:boolean}} h
 * @returns {Promise<boolean>} false when storage is blocked or the input is bad
 */
export async function putToolHandoff({ slug, text, file = null, assetId = null, assetIds = null, signedOut = false, owner = null, autoSend = true }, { now = Date.now } = {}) {
  const s = store();
  const body = typeof text === "string" ? text.trim().slice(0, MAX_CHARS) : "";
  if (!s || !body || typeof slug !== "string" || !SLUG_RE.test(slug)) return false;

  const validAssetId = typeof assetId === "string" && assetId.length > 0 ? assetId : null;
  const validAssetIds = Array.isArray(assetIds) && assetIds.length > 1
    ? assetIds.filter((id) => typeof id === "string" && id.length > 0)
    : null;
  const hasAsset = Boolean(validAssetIds?.length || validAssetId);

  let fileMeta = null;
  if (!hasAsset && file && typeof file.size === "number" && file.size > 0 && file.size <= MAX_HANDOFF_FILE_BYTES) {
    if ((await putFile(file)) === null) return false;
    fileMeta = { name: String(file.name || "file").slice(0, 200), type: String(file.type || ""), size: file.size };
  } else {
    await dropHandoffFile();
  }
  try {
    const who = !signedOut && typeof owner === "string" && owner ? owner.slice(0, 40) : null;
    s.setItem(TOOL_HANDOFF_KEY, JSON.stringify({
      slug, text: body, at: now(), signedOut: Boolean(signedOut), owner: who, file: fileMeta,
      ...(validAssetIds?.length ? { assetIds: validAssetIds } : validAssetId ? { assetId: validAssetId } : {}),
      ...(autoSend === false ? { autoSend: false } : {}),
    }));
    return true;
  } catch {
    if (fileMeta) await dropHandoffFile();
    return false;
  }
}

/**
 * The waiting hand-off's slug if there is a fresh one (NOT removed): used
 * to send a person who signed in elsewhere back to the chat. A stale or
 * broken one is deleted here, file included.
 */
export function peekToolHandoff({ now = Date.now } = {}) {
  const s = store();
  if (!s) return null;
  let raw = null;
  try {
    raw = s.getItem(TOOL_HANDOFF_KEY);
  } catch {
    return null;
  }
  if (!raw) return null;
  const h = readRaw(s);
  if (!h || !fresh(h, now()) || typeof h.slug !== "string" || !SLUG_RE.test(h.slug)) {
    clearToolHandoff().catch(() => {});
    return null;
  }
  return { slug: h.slug, signedOut: h.signedOut === true, at: h.at };
}

/**
 * Takes the hand-off for this slug: removed as it is read (whatever its
 * slug), null if none, stale, or for another page.
 * `owner` is the fingerprint of the session that left it (null: signed out).
 * @returns {Promise<{text:string, file:File|null, signedOut:boolean, owner:string|null} | null>}
 */
export async function takeToolHandoff(slug, { now = Date.now } = {}) {
  const s = store();
  if (!s) return null;
  const h = readRaw(s);
  try {
    s.removeItem(TOOL_HANDOFF_KEY);
  } catch {
    return null;
  }
  const ok = h && fresh(h, now()) && h.slug === slug && typeof h.text === "string" && h.text.trim();
  const assetId = ok && typeof h.assetId === "string" && h.assetId ? h.assetId : null;
  const assetIds = ok && Array.isArray(h.assetIds) && h.assetIds.length > 1
    ? h.assetIds.filter((id) => typeof id === "string" && id)
    : null;
  const hasAsset = Boolean(assetIds?.length || assetId);
  if (!ok || (!h.file && !hasAsset)) {
    await dropHandoffFile();
    return ok ? { text: h.text.slice(0, MAX_CHARS), file: null, assetId, assetIds, signedOut: h.signedOut === true, owner: ownerOf(h), ...autoSendOf(h) } : null;
  }
  if (hasAsset) {
    await dropHandoffFile();
    return { text: h.text.slice(0, MAX_CHARS), file: null, assetId, assetIds, signedOut: h.signedOut === true, owner: ownerOf(h), ...autoSendOf(h) };
  }
  const bytes = await getFile();
  await dropHandoffFile();
  let file = null;
  if (bytes && typeof bytes.byteLength === "number" && bytes.byteLength === h.file.size) {
    try {
      file = new File([bytes], h.file.name, { type: h.file.type });
    } catch {
      file = null;
    }
  }
  return { text: h.text.slice(0, MAX_CHARS), file, assetId: null, assetIds: null, signedOut: h.signedOut === true, owner: ownerOf(h), ...autoSendOf(h) };
}

const ownerOf = (h) => (h.signedOut !== true && typeof h.owner === "string" && h.owner ? h.owner : null);
const autoSendOf = (h) => (h.autoSend === false ? { autoSend: false } : {});

/**
 * May the chat start this hand-off's run without the person pressing Send?
 * Only when the session that left it (signed in) is the one reading it now,
 * and never for a hand-off left with `autoSend: false`.
 */
export function mayAutoSend(handoff, currentToken) {
  const me = handoffOwner(currentToken);
  return Boolean(handoff && handoff.autoSend !== false && handoff.signedOut !== true && handoff.owner && me && handoff.owner === me);
}

/** The chat link for a preset. */
export const presetChatHref = (slug) => `/agentic-chat?${TOOL_PRESET_PARAM}=${encodeURIComponent(slug)}`;

/** `?preset=` read off a URL search string, or null. */
export function presetFromSearch(search) {
  try {
    const v = new URLSearchParams(search || "").get(TOOL_PRESET_PARAM);
    return v && v.length <= 60 && SLUG_RE.test(v) ? v : null;
  } catch {
    return null;
  }
}
