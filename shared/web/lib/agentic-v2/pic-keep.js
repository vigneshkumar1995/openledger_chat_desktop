/**
 * Pictures a synced run showed inline because Studio could not store them
 * (empty bucket, presign failed). Kept in this browser so a refresh still
 * shows the pic. Private / unsaved pictures are never kept.
 */

const MAX_KEEP = 12;
const memory = new Map();

export function keepableImageCard(card) {
  const data = card?.kind === "image" ? card.data : null;
  if (!data || typeof card.id !== "string" || !card.id) return false;
  if (data.unsaved === true || data.asset_id) return false;
  return typeof data.b64 === "string" && data.b64.length > 0;
}

export function picKeepId(threadId, cardId) {
  return `${threadId}:${cardId}`;
}

export function withKeptPics(cards, kept) {
  const list = cards || [];
  if (!kept || !kept.size) return list;
  let changed = false;
  const next = list.map((card) => {
    if (card?.kind !== "image") return card;
    const data = card.data || {};
    if (data.asset_id || data.url || data.b64) return card;
    const hit = kept.get(card.id);
    if (!hit?.b64) return card;
    changed = true;
    return { ...card, data: { ...data, b64: hit.b64, mime: hit.mime || data.mime || "image/png" } };
  });
  return changed ? next : list;
}

function remember(row) {
  memory.set(row.id, row);
  if (memory.size <= MAX_KEEP) return;
  const oldest = [...memory.values()].sort((a, b) => (a.at || 0) - (b.at || 0))[0];
  if (oldest) memory.delete(oldest.id);
}

export function keepPic(threadId, card) {
  if (!threadId || !keepableImageCard(card)) return;
  remember({
    id: picKeepId(threadId, card.id),
    threadId,
    cardId: card.id,
    b64: card.data.b64,
    mime: card.data.mime || "image/png",
    at: Date.now(),
  });
  persistIdb().catch(() => {});
}

export function keptPicsFor(threadId) {
  const out = new Map();
  if (!threadId) return out;
  for (const row of memory.values()) {
    if (row.threadId === threadId) out.set(row.cardId, row);
  }
  return out;
}

export function applyKeptPicsToTurns(threadId, turns) {
  const kept = keptPicsFor(threadId);
  if (!kept.size) return turns || [];
  return (turns || []).map((turn) => {
    if (!turn?.stored?.cards?.length) return turn;
    const cards = withKeptPics(turn.stored.cards, kept);
    return cards === turn.stored.cards ? turn : { ...turn, stored: { ...turn.stored, cards } };
  });
}

function openIdb() {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  return new Promise((resolve, reject) => {
    const req = indexedDB.open("openledger_agentic_pic_keep", 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains("pics")) db.createObjectStore("pics", { keyPath: "id" });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function persistIdb() {
  const db = await openIdb();
  if (!db) return;
  const rows = [...memory.values()].sort((a, b) => (b.at || 0) - (a.at || 0)).slice(0, MAX_KEEP);
  await new Promise((resolve, reject) => {
    const tx = db.transaction("pics", "readwrite");
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    const store = tx.objectStore("pics");
    store.clear();
    for (const row of rows) store.put(row);
  });
  db.close();
}

export async function loadKeptPics(threadId) {
  if (!threadId) return keptPicsFor(threadId);
  try {
    const db = await openIdb();
    if (db) {
      const rows = await new Promise((resolve, reject) => {
        const tx = db.transaction("pics", "readonly");
        const req = tx.objectStore("pics").getAll();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => reject(req.error);
      });
      db.close();
      for (const row of rows) {
        if (row?.id && row.b64 && row.threadId && row.cardId) remember(row);
      }
    }
  } catch {
    /* memory only */
  }
  return keptPicsFor(threadId);
}

export function resetPicKeep() {
  memory.clear();
}
