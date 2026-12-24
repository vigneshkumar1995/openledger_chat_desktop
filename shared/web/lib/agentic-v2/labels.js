/**
 * Image tags for a v2 thread (plan §3.1, F1).
 * ------------------------------------------------------------------
 * Every image in a thread gets a short label, `img1`, `img2`, … in thread
 * order: for each turn, the user's attached images first (they came with
 * the question), then the images the assistant produced for it. Images are
 * only ever appended to a thread, so a label never changes once given.
 *
 * RW2-1: a long synced chat loads its newest page first and earlier pages
 * on request. Loading an earlier page pins every label given so far
 * (`state.labelPins`, key → number); the earlier pictures then get the next
 * free numbers, so a label on screen (or typed as `@img3`) never moves.
 * Without pins (the whole chat in one page) it is plain thread order.
 *
 * Labels are display/reference names only. The asset id is what the BFF
 * resolves and Studio checks for ownership; a label is never trusted for
 * access (§3.1).
 */

import { cachedAssistantView } from "./view-cache";

export const LABEL_RE = /^[a-z0-9_-]{1,24}$/;
export const isLabel = (s) => typeof s === "string" && LABEL_RE.test(s);
export const labelAt = (n) => `img${n}`;

/** `@img2` anywhere in a message (word-bounded), in order, unique. */
export function mentionedLabels(text) {
  const out = [];
  for (const m of String(text || "").matchAll(/(^|[^\w@])@(img\d{1,4})\b/g)) {
    if (!out.includes(m[2])) out.push(m[2]);
  }
  return out;
}

function imageCardSrc(data = {}) {
  if (data.asset_id) return `/api/agentic/v2/assets/${encodeURIComponent(data.asset_id)}`;
  if (data.url) return data.url;
  if (data.b64) return `data:${data.mime || "image/png"};base64,${data.b64}`;
  return null;
}

function viewOfTurn(state, turn) {
  // The cached view (the same image cards as turnView): not rebuilt per streamed event.
  if (turn.runIds?.length) return cachedAssistantView(state, turn);
  return turn.stored || null;
}

/**
 * Every image in the thread, labelled.
 * @returns {Array<{label:string, asset_id:string|null, src:string|null, origin:"attached"|"generated", turnId:string, cardId?:string, runId?:string|null, prompt?:string, minor_subject?:true}>}
 */
export function threadImages(state) {
  const out = [];
  const seenAssets = new Set();
  const pins = state?.labelPins && typeof state.labelPins === "object" ? state.labelPins : null;
  const taken = new Set(pins ? Object.values(pins) : []);
  let free = 1;
  const push = (img, key) => {
    if (img.asset_id) {
      if (seenAssets.has(img.asset_id)) return;
      seenAssets.add(img.asset_id);
    }
    if (!pins) return out.push({ ...img, key, label: labelAt(out.length + 1) });
    let n = pins[key];
    if (!Number.isInteger(n)) {
      while (taken.has(free)) free += 1;
      n = free;
      taken.add(n);
    }
    out.push({ ...img, key, label: labelAt(n) });
  };
  for (const turn of state?.turns || []) {
    // A message refused before any run started is not part of the chat (its pictures go back to the composer).
    if (turn.failed && !turn.runIds?.length) continue;
    (turn.user?.attachments || []).forEach((a, i) => {
      if (a.kind && a.kind !== "image") return;
      if (!a.asset_id && !a.preview && !a.data_url) return;
      const key = a.asset_id ? `a:${a.asset_id}` : `u:${turn.id}:${i}`;
      // data_url: the picture itself, kept on a turn of a chat that is not synced (A5); src stays the display preview.
      push({ asset_id: a.asset_id || null, src: a.preview || a.data_url || (a.asset_id ? imageCardSrc({ asset_id: a.asset_id }) : null), ...(!a.asset_id && typeof a.data_url === "string" ? { data_url: a.data_url } : {}), origin: "attached", turnId: turn.id }, key);
    });
    const view = viewOfTurn(state, turn);
    for (const card of view?.cards || []) {
      if (card.kind !== "image") continue;
      const src = imageCardSrc(card.data);
      if (!src) continue;
      // A private-model or temporary-chat picture was never stored: edits of it mustn't be either.
      const key = card.data?.asset_id ? `a:${card.data.asset_id}` : `c:${card.run_id || turn.id}:${card.id}`;
      push({ asset_id: card.data?.asset_id || null, src, origin: "generated", turnId: turn.id, cardId: card.id, runId: card.run_id || null, prompt: card.data?.prompt, ...(card.data?.minor_subject === true ? { minor_subject: true } : {}), ...(card.data?.unsaved || !card.data?.asset_id ? { unsaved: true } : {}) }, key);
    }
  }
  return out;
}

/** Every label given so far, as pins (key → number): taken before earlier history is put in front. */
export function pinLabels(state) {
  const pins = {};
  for (const img of threadImages(state)) {
    const n = Number.parseInt(String(img.label).slice(3), 10);
    if (img.key && Number.isInteger(n)) pins[img.key] = n;
  }
  return pins;
}

export const MAX_INLINE_IMAGES = 3;
export const MAX_INLINE_IMAGE_CHARS = 8 * 1024 * 1024;
export const MAX_INLINE_TOTAL_CHARS = 16 * 1024 * 1024;

/**
 * Earlier pictures that exist only in this browser tab (temporary and
 * on-device chats, and pictures from private models, which are never
 * stored): newest first, at most 3 and 16 MB, sent with the next question
 * so "@img1 make it blue" still works. Ids are `tmp-<label>`; `lane` is the
 * turn's (a missing lane is "uncensored", so a standard run drops it).
 */
export function inlineThreadImages(state, { max = MAX_INLINE_IMAGES, maxChars = MAX_INLINE_IMAGE_CHARS, totalChars = MAX_INLINE_TOTAL_CHARS } = {}) {
  const laneOf = new Map((state?.turns || []).map((t) => [t.id, t.lane === "standard" || t.lane === "uncensored" ? t.lane : "uncensored"]));
  const out = [];
  let total = 0;
  for (const img of threadImages(state).reverse()) {
    if (out.length >= max) break;
    // ⚠️ An attached picture's src is its blob: preview, which can't be sent: its kept data URL is (A5).
    const src = img.data_url || img.src;
    if (img.asset_id || typeof src !== "string" || !src.startsWith("data:image/") || !isLabel(img.label)) continue;
    if (src.length > maxChars || total + src.length > totalChars) continue;
    total += src.length;
    // No asset id = never stored, so the run is told not to store edits of it either.
    out.push({ id: `tmp-${img.label}`, data_url: src, label: img.label, lane: laneOf.get(img.turnId) || "uncensored", turnId: img.turnId, unsaved: true, ...(typeof img.prompt === "string" ? { prompt: img.prompt } : {}), ...(img.minor_subject === true ? { minor_subject: true } : {}) });
  }
  return out;
}

/** {asset_id: label} for every taggable (stored) thread image. */
export function labelsMap(images) {
  const map = {};
  for (const img of images || []) if (img.asset_id && isLabel(img.label)) map[img.asset_id] = img.label;
  return map;
}

/** The label of an image card in this thread (by card id within its run, else by asset id). Card ids repeat across runs (`img_1`). */
export function labelForCard(images, card) {
  const sameCard = (i) => Boolean(card?.id) && i.cardId === card.id && (i.runId || null) === (card.run_id || null);
  const hit = (images || []).find((i) => sameCard(i) || (card?.data?.asset_id && i.asset_id === card.data.asset_id));
  return hit?.label || null;
}

/**
 * The composer's chips + new uploads → the run body's `attachments`.
 * Chips whose `@label` was deleted from the text are dropped; uploads are
 * always sent (the user attached them on purpose).
 *
 * @param {object} p
 * @param {string} p.text
 * @param {Array<{asset_id:string, label:string}>} p.chips images tagged from the thread / library
 * @param {Array<{asset_id?:string, data_url?:string, label?:string}>} p.uploads images attached in this message
 */
export function attachmentsFor({ text, chips = [], uploads = [] }) {
  const mentioned = new Set(mentionedLabels(text));
  const out = [];
  const seen = new Set();
  for (const u of uploads) {
    if (u.asset_id) {
      if (seen.has(u.asset_id)) continue;
      seen.add(u.asset_id);
      out.push({ asset_id: u.asset_id, ...(isLabel(u.label) ? { label: u.label } : {}), ...(u.unsaved === true ? { unsaved: true } : {}) });
    } else if (u.data_url) {
      out.push({ data_url: u.data_url, ...(isLabel(u.label) ? { label: u.label } : {}), ...(u.unsaved === true ? { unsaved: true } : {}) });
    }
  }
  for (const c of chips) {
    if (!c.asset_id || seen.has(c.asset_id) || !mentioned.has(c.label)) continue;
    seen.add(c.asset_id);
    out.push({ asset_id: c.asset_id, ...(isLabel(c.label) ? { label: c.label } : {}), ...(c.unsaved === true ? { unsaved: true } : {}) });
  }
  return out;
}
