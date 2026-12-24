/**
 * The Docs editor's model (R2 O1–O3, plan §3.1) — pure, client + server safe.
 * ------------------------------------------------------------------
 * The editor reads and writes the block spec only (no HTML anywhere):
 *   {kind:"document", template, title, subtitle?, author?, blocks:[
 *     {id, type:"heading", level:1|2|3, text}
 *     {id, type:"paragraph"|"quote", text}            inline markdown
 *     {id, type:"bullets"|"numbers", items:[text]}
 *     {id, type:"table", header?:[text], rows:[[text]]}
 *     {id, type:"image", asset_id, caption?}
 *     {id, type:"callout", style:"note"|"tip"|"warning"|"key", title?, text}
 *     {id, type:"chart", chart:{type, title?, categories, series, …}, caption?}   shown, not edited
 *     {id, type:"page_break"}]}
 * Inline markdown is what Studio renders today: **bold**, *italic* and
 * [text](https://…). Every block carries a stable id (8–24 url-safe
 * characters) so comments and rewrites can point at it; a spec from before
 * ids gets them here on open.
 *
 * Every operation returns a new spec (the input is never changed), so the
 * editor can keep the opened version to compare with.
 */

import { msg } from "@/lib/i18n/msg";
import { tx } from "@/lib/i18n/translate";
import { lazyText } from "@/lib/agentic-v2/lazy-text";

export const BLOCK_ID_RE = /^[A-Za-z0-9_-]{8,24}$/;

export const LIMITS = Object.freeze({
  blocks: 400,
  tableCols: 12,
  tableRows: 200,
  listItems: 200,
  title: 200,
  text: 20_000,
  item: 2_000,
  cell: 1_000,
  caption: 500,
  comment: 4_000,
  instruction: 500,
  rewriteBlocks: 40,
});

/** Block-type names; each label is read in the reader's language (read it while rendering). */
const BLOCK_TYPE_TEXT = {
  paragraph: msg("agents:office.docBlock.type.paragraph", "Text"),
  heading: msg("agents:office.docBlock.type.heading", "Heading"),
  bullets: msg("agents:office.docBlock.type.bullets", "Bulleted list"),
  numbers: msg("agents:office.docBlock.type.numbers", "Numbered list"),
  quote: msg("agents:office.docBlock.type.quote", "Quote"),
  table: msg("agents:office.docBlock.type.table", "Table"),
  image: msg("agents:office.docBlock.type.image", "Picture"),
  page_break: msg("agents:office.docBlock.type.pageBreak", "Page break"),
};
/** The block types a person can add, in menu order. */
export const BLOCK_KINDS = Object.freeze(Object.entries(BLOCK_TYPE_TEXT).map(([type, label]) => lazyText({ type, label })));
export const BLOCK_LABEL = lazyText(BLOCK_TYPE_TEXT);
const TEXT_TYPES = new Set(["paragraph", "heading", "quote"]);
/** Studio's callout styles (agenticDocumentSpec.js CALLOUT_STYLES). */
const CALLOUT_STYLES = ["note", "tip", "warning", "key"];
const LIST_TYPES = new Set(["bullets", "numbers"]);
/** Which types a block can turn into without losing its words. */
export function convertibleTypes(type) {
  if (TEXT_TYPES.has(type) || LIST_TYPES.has(type)) return ["paragraph", "heading", "quote", "bullets", "numbers"].filter((t) => t !== type);
  return [];
}

// ── ids ─────────────────────────────────────────────────────────────────────

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-";
export function newBlockId(len = 12) {
  const bytes = new Uint8Array(len);
  if (globalThis.crypto?.getRandomValues) globalThis.crypto.getRandomValues(bytes);
  else for (let i = 0; i < len; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  let out = "";
  for (const b of bytes) out += ALPHABET[b & 63];
  return out;
}

/** Every item gets a valid id, unique within the list (a missing or repeated one is replaced). */
export function withIds(list) {
  const seen = new Set();
  return list.map((item) => {
    let id = typeof item?.id === "string" && BLOCK_ID_RE.test(item.id) && !seen.has(item.id) ? item.id : null;
    while (!id || seen.has(id)) id = newBlockId();
    seen.add(id);
    return item?.id === id ? item : { ...item, id };
  });
}

// ── normalising a spec on open ──────────────────────────────────────────────

const str = (v) => (typeof v === "string" ? v : v == null ? "" : String(v));
const strList = (v) => (Array.isArray(v) ? v.map(str) : []);

function cleanBlock(b) {
  if (!b || typeof b !== "object") return null;
  switch (b.type) {
    case "heading":
      return { id: b.id, type: "heading", level: [1, 2, 3].includes(b.level) ? b.level : 1, text: str(b.text) };
    case "paragraph":
    case "quote":
      return { id: b.id, type: b.type, text: str(b.text) };
    case "bullets":
    case "numbers": {
      const items = strList(b.items);
      return { id: b.id, type: b.type, items: items.length ? items : [""] };
    }
    case "table": {
      const rows = Array.isArray(b.rows) ? b.rows.map(strList) : [];
      const header = Array.isArray(b.header) ? strList(b.header) : null;
      const cols = Math.max(1, header?.length || 0, ...rows.map((r) => r.length));
      const pad = (r) => [...r, ...Array(Math.max(0, cols - r.length)).fill("")];
      return { id: b.id, type: "table", ...(header ? { header: pad(header) } : {}), rows: rows.length ? rows.map(pad) : [pad([])], ...(b.caption ? { caption: str(b.caption) } : {}) };
    }
    case "callout":
      return { id: b.id, type: "callout", style: CALLOUT_STYLES.includes(b.style) ? b.style : "note", ...(b.title ? { title: str(b.title) } : {}), text: str(b.text) };
    case "chart": {
      const c = b.chart;
      if (!c || !Array.isArray(c.categories) || !Array.isArray(c.series)) return null;
      return { ...b, id: b.id, type: "chart" };
    }
    case "image":
      return { id: b.id, type: "image", asset_id: str(b.asset_id), ...(b.caption ? { caption: str(b.caption) } : {}) };
    case "page_break":
      return { id: b.id, type: "page_break" };
    default:
      return null;
  }
}

/** A stored document spec → the editor's spec (known fields only, ids filled, tables square). */
export function normalizeDocSpec(spec) {
  const s = spec && typeof spec === "object" ? spec : {};
  const blocks = withIds((Array.isArray(s.blocks) ? s.blocks : []).map(cleanBlock).filter(Boolean));
  return {
    kind: "document",
    template: typeof s.template === "string" ? s.template : "general",
    title: str(s.title),
    ...(s.subtitle ? { subtitle: str(s.subtitle) } : {}),
    ...(s.author ? { author: str(s.author) } : {}),
    blocks,
  };
}

// ── block operations ────────────────────────────────────────────────────────

export function emptyBlock(type, extra = {}) {
  const id = newBlockId();
  switch (type) {
    case "heading":
      return { id, type, level: 2, text: "", ...extra };
    case "bullets":
    case "numbers":
      return { id, type, items: [""], ...extra };
    case "table":
      return { id, type, header: ["", ""], rows: [["", ""]], ...extra };
    case "image":
      return { id, type, asset_id: "", ...extra };
    case "page_break":
      return { id, type };
    default:
      return { id, type: type === "quote" ? "quote" : "paragraph", text: "", ...extra };
  }
}

const indexOf = (spec, id) => spec.blocks.findIndex((b) => b.id === id);

/** Insert `block` at `index` (clamped); past the limit the spec comes back unchanged. */
export function insertBlock(spec, index, block) {
  if (spec.blocks.length >= LIMITS.blocks) return spec;
  const at = Math.max(0, Math.min(spec.blocks.length, Number.isInteger(index) ? index : spec.blocks.length));
  const blocks = [...spec.blocks];
  blocks.splice(at, 0, block);
  return { ...spec, blocks };
}

export function removeBlock(spec, id) {
  const i = indexOf(spec, id);
  if (i < 0) return spec;
  return { ...spec, blocks: spec.blocks.filter((b) => b.id !== id) };
}

/** Move a block by `delta` places (−1 up, +1 down). */
export function moveBlock(spec, id, delta) {
  const i = indexOf(spec, id);
  const j = i + delta;
  if (i < 0 || j < 0 || j >= spec.blocks.length) return spec;
  const blocks = [...spec.blocks];
  const [b] = blocks.splice(i, 1);
  blocks.splice(j, 0, b);
  return { ...spec, blocks };
}

/** Copy of `spec` with block `id` patched (its id and type never change here). */
export function updateBlock(spec, id, patch) {
  const i = indexOf(spec, id);
  if (i < 0) return spec;
  const blocks = [...spec.blocks];
  blocks[i] = { ...blocks[i], ...patch, id: blocks[i].id, type: blocks[i].type };
  return { ...spec, blocks };
}

const splitLines = (text) =>
  str(text)
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

/** Change a text or list block's type, keeping its words (lines ↔ items). */
export function changeBlockType(spec, id, type) {
  const i = indexOf(spec, id);
  if (i < 0) return spec;
  const b = spec.blocks[i];
  if (!convertibleTypes(b.type).includes(type)) return spec;
  let next;
  if (LIST_TYPES.has(type)) {
    const items = LIST_TYPES.has(b.type) ? b.items : splitLines(b.text);
    next = { id: b.id, type, items: items.length ? items.slice(0, LIMITS.listItems) : [""] };
  } else {
    const text = LIST_TYPES.has(b.type) ? b.items.filter((x) => x.trim()).join(type === "heading" ? " " : "\n") : b.text;
    next = type === "heading" ? { id: b.id, type, level: b.level || 2, text } : { id: b.id, type, text };
  }
  const blocks = [...spec.blocks];
  blocks[i] = next;
  return { ...spec, blocks };
}

// ── tables ──────────────────────────────────────────────────────────────────

function withTable(spec, id, fn) {
  const i = indexOf(spec, id);
  if (i < 0 || spec.blocks[i].type !== "table") return spec;
  const t = spec.blocks[i];
  const next = fn({ header: t.header ? [...t.header] : null, rows: t.rows.map((r) => [...r]) });
  if (!next) return spec;
  const blocks = [...spec.blocks];
  const { header, rows } = next;
  blocks[i] = { id: t.id, type: "table", ...(header ? { header } : {}), rows };
  return { ...spec, blocks };
}

export const tableCols = (t) => Math.max(t.header?.length || 0, ...t.rows.map((r) => r.length), 1);

/** Add a row after `at` (default: at the end). */
export function addTableRow(spec, id, at) {
  return withTable(spec, id, ({ header, rows }) => {
    if (rows.length >= LIMITS.tableRows) return null;
    const cols = tableCols({ header, rows });
    const where = Number.isInteger(at) ? Math.max(0, Math.min(rows.length, at + 1)) : rows.length;
    rows.splice(where, 0, Array(cols).fill(""));
    return { header, rows };
  });
}

/** Remove a row (a table keeps at least one). */
export function removeTableRow(spec, id, row) {
  return withTable(spec, id, ({ header, rows }) => {
    if (rows.length <= 1 || row < 0 || row >= rows.length) return null;
    rows.splice(row, 1);
    return { header, rows };
  });
}

/** Add a column after `at` (default: at the end). */
export function addTableCol(spec, id, at) {
  return withTable(spec, id, ({ header, rows }) => {
    const cols = tableCols({ header, rows });
    if (cols >= LIMITS.tableCols) return null;
    const where = Number.isInteger(at) ? Math.max(0, Math.min(cols, at + 1)) : cols;
    const ins = (r) => {
      const x = [...r, ...Array(Math.max(0, cols - r.length)).fill("")];
      x.splice(where, 0, "");
      return x;
    };
    return { header: header ? ins(header) : null, rows: rows.map(ins) };
  });
}

/** Remove a column (a table keeps at least one). */
export function removeTableCol(spec, id, col) {
  return withTable(spec, id, ({ header, rows }) => {
    const cols = tableCols({ header, rows });
    if (cols <= 1 || col < 0 || col >= cols) return null;
    const del = (r) => r.filter((_, i) => i !== col);
    return { header: header ? del(header) : null, rows: rows.map(del) };
  });
}

/** Set one cell; `row` −1 is the header row. */
export function setTableCell(spec, id, row, col, value) {
  return withTable(spec, id, ({ header, rows }) => {
    const v = str(value).slice(0, LIMITS.cell);
    if (row === -1) {
      if (!header) return null;
      header[col] = v;
    } else {
      if (!rows[row]) return null;
      rows[row][col] = v;
    }
    return { header, rows };
  });
}

/** Turn the header row on or off (off keeps its words as the first row). */
export function toggleTableHeader(spec, id) {
  return withTable(spec, id, ({ header, rows }) => {
    if (header) return { header: null, rows: [header, ...rows].slice(0, LIMITS.tableRows) };
    const [first, ...rest] = rows;
    return { header: first, rows: rest.length ? rest : [Array(first.length).fill("")] };
  });
}

// ── saving ──────────────────────────────────────────────────────────────────

/**
 * What Studio will accept: empty text blocks and blank list items go, an
 * empty list or a picture without one goes, a table with no words at all
 * goes. Returns {spec, dropped} so the editor can say what it left out.
 */
export function prepareDocForSave(spec) {
  let dropped = 0;
  const blocks = [];
  for (const b of spec.blocks) {
    if (TEXT_TYPES.has(b.type)) {
      const text = b.text.trim();
      if (!text) dropped += 1;
      else blocks.push({ ...b, text });
    } else if (LIST_TYPES.has(b.type)) {
      const items = b.items.map((x) => x.trim()).filter(Boolean);
      if (!items.length) dropped += 1;
      else blocks.push({ ...b, items });
    } else if (b.type === "image") {
      if (!b.asset_id) dropped += 1;
      else blocks.push({ id: b.id, type: "image", asset_id: b.asset_id, ...(b.caption?.trim() ? { caption: b.caption.trim() } : {}) });
    } else if (b.type === "table") {
      const hasWords = [...(b.header || []), ...b.rows.flat()].some((c) => c.trim());
      if (!hasWords) dropped += 1;
      else blocks.push(b);
    } else blocks.push(b);
  }
  return { spec: { ...spec, title: spec.title.trim(), blocks }, dropped };
}

/** Problems Studio would refuse, in plain words, each with the block it is about. */
export function docProblems(spec) {
  const out = [];
  if (!spec.title.trim()) out.push({ id: null, message: tx("agents:office.docModel.problem.noTitle", "Give the document a title.") });
  else if (spec.title.length > LIMITS.title) out.push({ id: null, message: tx("agents:office.docModel.problem.titleTooLong", "The title is too long.") });
  if (spec.blocks.length > LIMITS.blocks) out.push({ id: null, message: tx("agents:office.docModel.problem.tooManyBlocks", "A document can have at most {{n}} blocks.", { n: LIMITS.blocks }) });
  for (const b of spec.blocks) {
    if (TEXT_TYPES.has(b.type) && b.text.length > LIMITS.text) out.push({ id: b.id, message: tx("agents:office.docModel.problem.blockTooLong", "This block is too long.") });
    if (LIST_TYPES.has(b.type) && b.items.some((x) => x.length > LIMITS.item)) out.push({ id: b.id, message: "A list item is too long." });
    if (b.type === "table" && b.rows.length > LIMITS.tableRows) out.push({ id: b.id, message: tx("agents:office.docModel.problem.tooManyRows", "A table can have at most {{n}} rows.", { n: LIMITS.tableRows }) });
  }
  return out;
}

/** The block a Studio error path (`blocks[3].text`) points at, if any. */
export function blockIdFromPath(spec, path, list = "blocks") {
  const m = new RegExp(`^${list}\\[(\\d+)\\]`).exec(String(path || ""));
  if (!m) return null;
  return (spec?.[list] || [])[Number(m[1])]?.id || null;
}

export const sameJson = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ── local draft (survives a reload) ─────────────────────────────────────────

const DRAFT_PREFIX = "agentic-office:draft:";
export const draftKey = (id) => `${DRAFT_PREFIX}${id}`;
const storage = () => {
  try {
    return globalThis.localStorage || null;
  } catch {
    return null;
  }
};

/**
 * A8: drafts are ~100 KB each and localStorage holds ~5 MB for the whole
 * site, so they are capped: the newest MAX_DRAFTS, at most MAX_DRAFT_CHARS in
 * all. An index (`agentic-office:drafts`, id → {saved_at, size}) keeps the
 * order without parsing every draft. Drafts saved before the index existed
 * are picked up the first time it is built.
 * ⚠️ Not per account: this module has no signed-in user id. A draft is only
 * offered back for a document the signed-in user opened (Studio checks
 * access on load), and its base_version must still match.
 */
export const MAX_DRAFTS = 20;
export const MAX_DRAFT_CHARS = 2 * 1024 * 1024;
export const DRAFT_INDEX_KEY = "agentic-office:drafts";

function readIndex(s) {
  try {
    const raw = s.getItem(DRAFT_INDEX_KEY);
    if (raw) {
      const idx = JSON.parse(raw);
      if (idx && typeof idx === "object" && !Array.isArray(idx)) return idx;
    }
  } catch {
    /* rebuilt below */
  }
  // No (or a broken) index: build it from the drafts already kept.
  const idx = {};
  try {
    for (let i = 0; i < s.length; i += 1) {
      const key = s.key(i);
      if (!key || !key.startsWith(DRAFT_PREFIX)) continue;
      const raw = s.getItem(key) || "";
      let savedAt = 0;
      try {
        savedAt = Number(JSON.parse(raw)?.saved_at) || 0;
      } catch {
        /* oldest */
      }
      idx[key.slice(DRAFT_PREFIX.length)] = { saved_at: savedAt, size: raw.length };
    }
  } catch {
    /* blocked */
  }
  return idx;
}

function writeIndex(s, idx) {
  try {
    s.setItem(DRAFT_INDEX_KEY, JSON.stringify(idx));
  } catch {
    /* full: the drafts themselves are still right; the index is rebuilt next time */
  }
}

/** Drop the oldest drafts (never `keep`) until the cap holds; returns the ids dropped. */
function pruneDrafts(s, idx, keep) {
  const ids = Object.keys(idx).sort((a, b) => (idx[b].saved_at || 0) - (idx[a].saved_at || 0));
  let count = 0;
  let total = 0;
  const dropped = [];
  for (const id of ids) {
    const size = Number(idx[id].size) || 0;
    if (id === keep || (count < MAX_DRAFTS && total + size <= MAX_DRAFT_CHARS)) {
      count += 1;
      total += size;
      continue;
    }
    dropped.push(id);
  }
  for (const id of dropped) {
    delete idx[id];
    try {
      s.removeItem(draftKey(id));
    } catch {
      /* blocked */
    }
  }
  return dropped;
}

/** The oldest draft other than `keep`, or null. */
const oldestDraft = (idx, keep) => Object.keys(idx).filter((id) => id !== keep).sort((a, b) => (idx[a].saved_at || 0) - (idx[b].saved_at || 0))[0] || null;

/** Keep `{spec, base_version}` for document `id`. False when storage is blocked or full. */
export function saveDraft(id, { spec, base_version }, now = Date.now()) {
  const s = storage();
  if (!s || !id) return false;
  let value;
  try {
    value = JSON.stringify({ spec, base_version, saved_at: now });
  } catch {
    return false;
  }
  if (value.length > MAX_DRAFT_CHARS) return false;
  const idx = readIndex(s);
  idx[id] = { saved_at: now, size: value.length };
  pruneDrafts(s, idx, id);
  // Storage full (other features use it too): make room from the oldest drafts, then give up.
  for (;;) {
    try {
      s.setItem(draftKey(id), value);
      writeIndex(s, idx);
      return true;
    } catch {
      const victim = oldestDraft(idx, id);
      if (!victim) {
        delete idx[id];
        writeIndex(s, idx);
        return false;
      }
      delete idx[victim];
      try {
        s.removeItem(draftKey(victim));
      } catch {
        return false;
      }
    }
  }
}

/** The kept draft for `id`, or null (an unreadable one is removed). */
export function loadDraft(id, kind) {
  const s = storage();
  if (!s || !id) return null;
  let raw = null;
  try {
    raw = s.getItem(draftKey(id));
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    const d = JSON.parse(raw);
    if (!d || typeof d !== "object" || !d.spec || d.spec.kind !== kind || !Number.isInteger(d.base_version)) throw new Error("bad draft");
    return d;
  } catch {
    clearDraft(id);
    return null;
  }
}

export function clearDraft(id) {
  const s = storage();
  try {
    s?.removeItem(draftKey(id));
    if (s && id) {
      const idx = readIndex(s);
      if (id in idx) {
        delete idx[id];
        writeIndex(s, idx);
      }
    }
  } catch {
    /* blocked */
  }
}

// ── inline markdown (same rules as Studio's renderer) ───────────────────────

const INLINE_RE = /\*\*([^*\n]+?)\*\*|\*([^*\s][^*\n]*?)\*|\[([^\]\n]+)\]\(([^)\s]+)\)/g;
const SAFE_LINK_RE = /^https?:\/\/[^\s<>"']+$/i;

/** Text → runs [{text, bold?, italic?, link?}]; only http(s) links are links. */
export function parseInline(text) {
  const t = str(text);
  const runs = [];
  let last = 0;
  for (const m of t.matchAll(INLINE_RE)) {
    if (m.index > last) runs.push({ text: t.slice(last, m.index) });
    if (m[1] !== undefined) runs.push({ text: m[1], bold: true });
    else if (m[2] !== undefined) runs.push({ text: m[2], italic: true });
    else if (SAFE_LINK_RE.test(m[4])) runs.push({ text: m[3], link: m[4] });
    else runs.push({ text: m[3] });
    last = m.index + m[0].length;
  }
  if (last < t.length) runs.push({ text: t.slice(last) });
  return runs.filter((r) => r.text);
}

export const plainInline = (text) =>
  parseInline(text)
    .map((r) => r.text)
    .join("");

/**
 * Wrap the selection [start, end) in `before`/`after` (bold `**`, italic
 * `*`, link `[`…`](url)`). → {text, start, end} with the new selection.
 */
export function wrapSelection(text, start, end, before, after = before) {
  const t = str(text);
  const a = Math.max(0, Math.min(t.length, start));
  const b = Math.max(a, Math.min(t.length, end));
  const inner = t.slice(a, b) || "text";
  return { text: `${t.slice(0, a)}${before}${inner}${after}${t.slice(b)}`, start: a + before.length, end: a + before.length + inner.length };
}

/** A block's words as plain text (for before/after, comments and the outline). */
export function blockText(b) {
  if (!b) return "";
  if (TEXT_TYPES.has(b.type)) return plainInline(b.text);
  if (LIST_TYPES.has(b.type)) return b.items.map(plainInline).join("\n");
  if (b.type === "table") return [b.header, ...b.rows].filter(Boolean).map((r) => r.join(" | ")).join("\n");
  if (b.type === "image") return b.caption || "Picture";
  if (b.type === "callout") return [b.title, b.text].filter(Boolean).map(plainInline).join("\n");
  if (b.type === "chart") return b.chart?.title || "Chart";
  return "";
}

// ── AI rewrite (O2) ─────────────────────────────────────────────────────────

export const REWRITE_PRESETS = Object.freeze([
  { id: "shorter", label: "Shorter", instruction: "Make it shorter." },
  { id: "longer", label: "Longer", instruction: "Make it longer, with more detail." },
  { id: "simpler", label: "Simpler", instruction: "Use simpler words." },
  { id: "formal", label: "More formal", instruction: "Make it more formal." },
  { id: "grammar", label: "Fix grammar", instruction: "Fix grammar and spelling only." },
]);

/** Which blocks can be rewritten: saved ones with words. */
export const rewritable = (b) => Boolean(b) && (TEXT_TYPES.has(b.type) || LIST_TYPES.has(b.type) || b.type === "table" || (b.type === "image" && b.caption));

/**
 * The request body for a rewrite. `choice` is {preset} | {instruction} |
 * {translate: language}. → {body} | {error}.
 */
export function rewriteRequest({ blockIds, baseVersion, choice }) {
  const ids = [...new Set(blockIds || [])].filter((id) => BLOCK_ID_RE.test(id));
  if (!ids.length) return { error: tx("agents:office.docModel.rewrite.pickBlocks", "Pick what to rewrite.") };
  if (ids.length > LIMITS.rewriteBlocks) return { error: tx("agents:office.docModel.rewrite.tooMany", "Pick at most {{n}} parts at a time.", { n: LIMITS.rewriteBlocks }) };
  if (choice?.preset) {
    if (!REWRITE_PRESETS.some((p) => p.id === choice.preset)) return { error: tx("agents:office.docModel.rewrite.pickPreset", "Pick one way to rewrite it.") };
    return { body: { block_ids: ids, preset: choice.preset, base_version: baseVersion } };
  }
  let instruction = "";
  if (typeof choice?.translate === "string") {
    const lang = choice.translate.trim();
    if (!lang) return { error: tx("agents:office.docModel.rewrite.whichLanguage", "Which language?") };
    if (lang.length > 40) return { error: tx("agents:office.docModel.rewrite.languageTooLong", "Name just the language.") };
    instruction = `Translate into ${lang}. Keep the meaning and the formatting.`;
  } else instruction = typeof choice?.instruction === "string" ? choice.instruction.trim() : "";
  if (!instruction) return { error: tx("agents:office.docModel.rewrite.noInstruction", "Say how to rewrite it.") };
  if (instruction.length > LIMITS.instruction) return { error: tx("agents:office.docModel.rewrite.instructionTooLong", "Keep the instruction under {{n}} characters.", { n: LIMITS.instruction }) };
  return { body: { block_ids: ids, instruction, base_version: baseVersion } };
}

/**
 * Proposed blocks → only the usable ones: same id as a selected block,
 * same type, cleaned like a stored block. [{before, after}].
 */
export function rewritePairs(spec, proposed, selectedIds) {
  const want = new Set(selectedIds);
  const out = [];
  for (const p of Array.isArray(proposed) ? proposed : []) {
    if (!p || !want.has(p.id)) continue;
    const before = spec.blocks.find((b) => b.id === p.id);
    if (!before || before.type !== p.type) continue;
    const after = cleanBlock({ ...p, id: before.id });
    if (!after) continue;
    // A heading keeps its level unless the proposal gives a valid one.
    if (after.type === "heading" && ![1, 2, 3].includes(p.level)) after.level = before.level;
    // A picture keeps its own picture: only the caption may change.
    if (after.type === "image") after.asset_id = before.asset_id;
    out.push({ before, after });
    want.delete(p.id);
  }
  return out;
}

/** Keep: the proposed blocks replace theirs in the draft (by id). */
export function applyRewrite(spec, pairs) {
  const byId = new Map(pairs.map((p) => [p.after.id, p.after]));
  return { ...spec, blocks: spec.blocks.map((b) => byId.get(b.id) || b) };
}

// ── comments (O3) ───────────────────────────────────────────────────────────

const byTime = (a, b) => String(a.created_at || "").localeCompare(String(b.created_at || ""));

/**
 * Flat comments → threads [{...comment, replies:[...]}], oldest first.
 * A reply whose parent is gone becomes a thread of its own.
 */
export function commentThreads(comments) {
  const list = (Array.isArray(comments) ? comments : []).filter((c) => c && c.id);
  const ids = new Set(list.map((c) => c.id));
  const top = list.filter((c) => !c.parent_comment_id || !ids.has(c.parent_comment_id)).sort(byTime);
  return top.map((t) => ({ ...t, replies: list.filter((c) => c.parent_comment_id === t.id).sort(byTime) }));
}

/** Open (unresolved) thread count per block id. */
export function openCountByBlock(threads) {
  const out = {};
  for (const t of threads) if (!t.resolved_at && t.block_id) out[t.block_id] = (out[t.block_id] || 0) + 1;
  return out;
}

/**
 * "Ask the agent to address comments": the message for Agentic Chat. It
 * names the document by title and version, and lists each open comment
 * with the words it is about — the agent then loads the document by id.
 */
export function addressCommentsMessage({ kind = "document", title, documentId, version, threads, partText }) {
  const open = threads.filter((t) => !t.resolved_at);
  const what = kind === "slides" ? "presentation" : "document";
  const lines = [`Please update my ${what} "${title || "Untitled"}" (version ${version}, id ${documentId}) to address these open comments, and make a new version:`];
  open.slice(0, 30).forEach((t, i) => {
    const about = str(partText?.(t.block_id)).replace(/\s+/g, " ").trim().slice(0, 120);
    const replies = t.replies.map((r) => ` / reply: ${r.body}`).join("");
    lines.push(`${i + 1}. ${about ? `On "${about}": ` : ""}${t.body}${replies}`);
  });
  if (open.length > 30) lines.push(`…and ${open.length - 30} more.`);
  return lines.join("\n").slice(0, 8000);
}
