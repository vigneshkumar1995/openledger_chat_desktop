/**
 * Media for the browser history list (history.js), kept in IndexedDB.
 *
 * localStorage holds about 5 MB as text and every write rewrites the whole list,
 * so a tool's audio (an inline data: MP3 or WAV, often megabytes) never fitted:
 * a 20-second speech clip was dropped and its run not saved at all, a podcast kept
 * its script without the episode. Here such media is a Blob under
 * `<user>::<slug>::<entryId>::<slot>`, and the entry names it by `ref: <slot>`.
 * Lasting links (pictures on our asset store) stay in the entry as they are.
 *
 * Everything fails soft: without IndexedDB (private windows, old browsers) or past
 * a size cap the item keeps its link and history.js decides as before.
 */

const DB_NAME = "tools-hub-history";
const STORE = "media";
const VERSION = 1;
/** One item at most: a long WAV podcast is about 30 MB. */
export const MAX_MEDIA_BYTES = 40 * 1024 * 1024;
/** A save writes its media before its entry: media this new is never pruned as an orphan. */
const SAVING_GRACE_MS = 2 * 60 * 1000;
const SEP = "::";

const mediaKey = (userId, slug, entryId, slot) => [userId ?? "anon", slug, entryId, slot].join(SEP);
const prefixOf = (userId, slug) => `${userId ?? "anon"}${SEP}${slug}${SEP}`;

let opening = null;

function factory() {
  try {
    return typeof indexedDB === "undefined" ? null : indexedDB;
  } catch {
    return null;
  }
}

function openDb() {
  const idb = factory();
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

/** Runs `fn(store)` in one transaction; resolves its request's result, or `fallback` on any failure. */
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

export const putMedia = (k, blob) => withStore("readwrite", (s) => s.put(blob, k), false).then((r) => r !== false);
export const getMedia = (k) => withStore("readonly", (s) => s.get(k), null).then((r) => r ?? null);
const allKeys = () => withStore("readonly", (s) => s.getAllKeys(), []);
const deleteKeys = (keys) => (keys.length ? withStore("readwrite", (s) => keys.forEach((k) => s.delete(k)), false) : Promise.resolve(true));

/** A data: link as a Blob (null when it is not one). */
export function dataUrlToBlob(url) {
  const match = /^data:([^,]*?)(;base64)?,(.*)$/s.exec(String(url));
  if (!match) return null;
  const mime = match[1] || "application/octet-stream";
  try {
    if (!match[2]) return new Blob([decodeURIComponent(match[3])], { type: mime });
    const bin = atob(match[3]);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new Blob([bytes], { type: mime });
  } catch {
    return null;
  }
}

const passing = (url) => typeof url === "string" && (url.startsWith("data:") || url.startsWith("blob:"));

async function blobOf(url, doFetch) {
  if (url.startsWith("data:")) return dataUrlToBlob(url);
  try {
    return await (await doFetch(url)).blob();
  } catch {
    return null;
  }
}

/**
 * The run with every data:/blob: media item moved to the store: its `url` gives way
 * to `ref` (the slot). An item that cannot be moved keeps its link.
 */
export async function stashRunMedia({ userId, slug, entryId, run, fetch: doFetch = globalThis.fetch }) {
  const move = async (item, slot) => {
    if (!passing(item?.url)) return item;
    const blob = await blobOf(item.url, doFetch);
    if (!blob || blob.size > MAX_MEDIA_BYTES) return item;
    if (!(await putMedia(mediaKey(userId, slug, entryId, slot), blob))) return item;
    const { url: _gone, ...rest } = item;
    return { ...rest, mime: item.mime ?? blob.type, ref: slot };
  };
  const list = (name) => Promise.all((run[name] ?? []).map((item, i) => move(item, `${name}-${i}`)));
  const [images, audios, files, media] = await Promise.all([list("images"), list("audios"), list("files"), run.media ? move(run.media, "media") : null]);
  return { ...run, images, audios, files, media };
}

/** Keeps an uploaded picture (already made small) under `upload-<fieldId>`; resolves the slot, or null. */
export async function stashUpload({ userId, slug, entryId, fieldId, blob }) {
  if (!blob) return null;
  const slot = `upload-${fieldId}`;
  return (await putMedia(mediaKey(userId, slug, entryId, slot), blob)) ? slot : null;
}

/**
 * A saved entry made playable: `ref` items get object URLs from the store. Items whose
 * media is gone are left out and counted in `missing`. `release()` frees the URLs.
 * `uploads`: {fieldId: [Blob]} for the kept upload pictures.
 */
export async function hydrateEntry({ userId, slug, entry, makeUrl = (b) => URL.createObjectURL(b), freeUrl = (u) => URL.revokeObjectURL(u) }) {
  const made = [];
  let missing = 0;
  const load = async (item) => {
    if (typeof item?.ref !== "string") return item;
    const blob = await getMedia(mediaKey(userId, slug, entry.id, item.ref));
    if (!blob) {
      missing += 1;
      return null;
    }
    const url = makeUrl(blob);
    made.push(url);
    const { ref: _slot, ...rest } = item;
    return { ...rest, url };
  };
  const list = async (items) => (await Promise.all((items ?? []).map(load))).filter(Boolean);
  const run = entry.run;
  const [images, audios, files, media] = await Promise.all([list(run.images), list(run.audios), list(run.files), run.media ? load(run.media) : null]);
  const uploads = {};
  for (const [fieldId, slot] of Object.entries(entry.uploads ?? {})) {
    const blob = await getMedia(mediaKey(userId, slug, entry.id, slot));
    if (blob) uploads[fieldId] = [blob];
  }
  return {
    run: { ...run, images, audios, files, media },
    uploads,
    missing,
    release: () => made.splice(0).forEach((u) => freeUrl(u)),
  };
}

/** Deletes this tool's stored media that no listed entry uses (a save still in progress is left alone). */
export async function pruneHistoryMedia({ userId, slug, keepIds, now = Date.now() }) {
  const prefix = prefixOf(userId, slug);
  const keep = new Set(keepIds);
  const stale = (await allKeys()).filter((k) => {
    if (typeof k !== "string" || !k.startsWith(prefix)) return false;
    const entryId = k.slice(prefix.length).split(SEP)[0];
    if (keep.has(entryId)) return false;
    const [time, rest] = entryId.split("-");
    const at = rest === undefined ? NaN : parseInt(time, 36);
    return !(Number.isFinite(at) && now - at < SAVING_GRACE_MS);
  });
  await deleteKeys(stale);
  return stale.length;
}

/**
 * A small JPEG of an uploaded photo (longest side `max`), for the before/after slider
 * of a saved photo edit. Null where the browser cannot draw it.
 */
export async function shrinkPicture(file, max = 640) {
  try {
    if (!file || typeof createImageBitmap !== "function" || typeof document === "undefined") return null;
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close?.();
    return await new Promise((resolve) => canvas.toBlob((b) => resolve(b), "image/jpeg", 0.82));
  } catch {
    return null;
  }
}

/** Tests only: forget the open connection (fake-indexeddb is reset between files). */
export function resetMediaStoreForTests() {
  opening = null;
}
