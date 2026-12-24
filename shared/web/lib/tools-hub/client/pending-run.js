/**
 * A guest's pressed Generate, kept across the sign-in so it can run once signed in.
 * ------------------------------------------------------------------
 * The typed inputs already survive a sign-in (./persist.js, sessionStorage). This keeps
 * the rest: the picked files and painted masks, and the fact that Generate was pressed.
 *
 * - The record is per tab (sessionStorage) and lives TTL_MS. Picked files go to IndexedDB
 *   (blobs do not fit sessionStorage), one key per file, and are deleted when the run is
 *   claimed, replaced, dropped, or found expired.
 * - Over MAX_PARKED_BYTES of files, none are kept (`filesDropped`): the form asks for them
 *   again instead of a run going out without them.
 * - claimRun() is the ONLY way to start the pending run and answers true once per record:
 *   it removes the record before returning, and remembers claimed ids for this document so
 *   a remount (React StrictMode, the client remount in workspaces/index.jsx) cannot claim
 *   it twice. One claim = one request = at most one charge.
 */

const DB_NAME = "tools-hub-pending";
const STORE = "files";
const VERSION = 1;
const SEP = "::";
export const PENDING_TTL_MS = 15 * 60 * 1000;
export const MAX_PARKED_BYTES = 50 * 1024 * 1024;
/** Field types whose value is a picked file (or a mask painted on one). */
const FILE_TYPES = new Set(["image", "audio", "video", "file"]);

const recordKey = (slug) => `tools-hub:pending-run:${slug}`;
const fileKey = (id, field, index) => [id, field, index].join(SEP);
const claimed = new Set();

function session() {
  try {
    return typeof window === "undefined" ? null : window.sessionStorage;
  } catch {
    return null;
  }
}

let opening = null;

function openDb() {
  let idb = null;
  try {
    idb = typeof indexedDB === "undefined" ? null : indexedDB;
  } catch {
    idb = null;
  }
  if (!idb) return Promise.resolve(null);
  if (!opening) {
    opening = new Promise((resolve) => {
      let req;
      try {
        req = idb.open(DB_NAME, VERSION);
      } catch {
        resolve(null);
        return;
      }
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    }).then((db) => {
      if (!db) opening = null;
      return db;
    });
  }
  return opening;
}

async function withStore(mode, fn, fallback) {
  const db = await openDb();
  if (!db) return fallback;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE, mode);
      const req = fn(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(req ? req.result : true);
      tx.onerror = () => resolve(fallback);
      tx.onabort = () => resolve(fallback);
    } catch {
      resolve(fallback);
    }
  });
}

const putAll = (pairs) => withStore("readwrite", (s) => pairs.forEach(([k, blob]) => s.put(blob, k)), false).then((r) => r !== false);
const getOne = (k) => withStore("readonly", (s) => s.get(k), null).then((r) => r ?? null);
const allKeys = () => withStore("readonly", (s) => s.getAllKeys(), []);
const deleteKeys = (keys) => (keys.length ? withStore("readwrite", (s) => keys.forEach((k) => s.delete(k)), false) : Promise.resolve(true));

/** Deletes the stored files of run `id`, or of every run but `keep` that is older than the TTL. */
async function deleteFiles({ id = null, keepId = null, now = Date.now() } = {}) {
  const keys = await allKeys();
  const stale = keys.filter((k) => {
    const [runId] = String(k).split(SEP);
    if (id) return runId === id;
    if (runId === keepId) return false;
    const at = Number(runId.split("-")[0]);
    return !Number.isFinite(at) || now - at > PENDING_TTL_MS;
  });
  return deleteKeys(stale);
}

const filesOf = (value) => (Array.isArray(value) ? value : value ? [value] : []).filter((f) => typeof Blob !== "undefined" && f instanceof Blob);

function readRecord(slug) {
  try {
    const raw = session()?.getItem(recordKey(slug));
    const record = raw ? JSON.parse(raw) : null;
    return record && typeof record.id === "string" && Number.isFinite(record.at) ? record : null;
  } catch {
    return null;
  }
}

function removeRecord(slug) {
  try {
    session()?.removeItem(recordKey(slug));
  } catch {
    /* nothing to remove */
  }
}

/**
 * Keeps a guest's pressed Generate for `slug`: files and masks from `values` (the typed
 * inputs are ./persist.js's). Replaces any earlier one for the slug. Resolves the record,
 * or null when the browser will not store it (the run then simply is not resumed).
 */
export async function parkRun({ slug, fields, values, now = Date.now() }) {
  const store = session();
  if (!store) return null;
  const previous = readRecord(slug);
  const id = `${now}-${Math.random().toString(36).slice(2, 10)}`;
  const files = [];
  const masks = {};
  for (const f of fields) {
    if (f.type === "mask" && values[f.id]?.strokes?.length) masks[f.id] = values[f.id];
    if (!FILE_TYPES.has(f.type)) continue;
    filesOf(values[f.id]).forEach((blob, index) => files.push({ field: f.id, index, list: Array.isArray(values[f.id]), blob }));
  }
  const bytes = files.reduce((n, f) => n + (f.blob.size || 0), 0);
  let filesDropped = false;
  let kept = [];
  if (files.length) {
    if (bytes > MAX_PARKED_BYTES) filesDropped = true;
    else if (await putAll(files.map((f) => [fileKey(id, f.field, f.index), f.blob]))) kept = files;
    else filesDropped = true;
  }
  const record = {
    id,
    at: now,
    slug,
    files: kept.map((f) => ({ field: f.field, index: f.index, list: f.list, name: f.blob.name || f.field, type: f.blob.type || "", lastModified: f.blob.lastModified || now })),
    masks: filesDropped ? {} : masks,
    filesDropped,
  };
  try {
    store.setItem(recordKey(slug), JSON.stringify(record));
  } catch {
    await deleteFiles({ id });
    return null;
  }
  if (previous && previous.id !== id) deleteFiles({ id: previous.id });
  deleteFiles({ keepId: id, now });
  return record;
}

/** The live pending run for `slug`, or null. An expired or claimed one is removed. */
export function peekRun(slug, now = Date.now()) {
  const record = readRecord(slug);
  if (!record) return null;
  if (claimed.has(record.id) || now - record.at > PENDING_TTL_MS || record.at > now + 60_000) {
    removeRecord(slug);
    deleteFiles({ id: record.id });
    return null;
  }
  return record;
}

/** The record's files and masks as form values ({fieldId: File | File[] | mask}). */
export async function loadRunUploads(record) {
  if (!record) return {};
  const out = { ...(record.masks ?? {}) };
  const lists = {};
  for (const f of record.files ?? []) {
    const blob = await getOne(fileKey(record.id, f.field, f.index));
    if (!blob) continue;
    const file = typeof File !== "undefined" && !(blob instanceof File) ? new File([blob], f.name, { type: f.type, lastModified: f.lastModified }) : blob;
    if (f.list) (lists[f.field] ??= [])[f.index] = file;
    else out[f.field] = file;
  }
  for (const [field, list] of Object.entries(lists)) out[field] = list.filter(Boolean);
  return out;
}

/**
 * Takes the pending run `id` for `slug` so it can start. True exactly once per record;
 * the record and its files are gone before this returns true.
 */
export function claimRun(slug, id) {
  if (!id || claimed.has(id)) return false;
  const record = readRecord(slug);
  if (!record || record.id !== id) return false;
  claimed.add(id);
  removeRecord(slug);
  deleteFiles({ id });
  return true;
}

/** Forgets the pending run for `slug` (and its files) without running it. */
export function dropRun(slug) {
  const record = readRecord(slug);
  removeRecord(slug);
  if (record) deleteFiles({ id: record.id });
}

export function resetPendingRunsForTests() {
  claimed.clear();
  opening = null;
}
