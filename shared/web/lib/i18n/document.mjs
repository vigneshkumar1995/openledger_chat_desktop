/**
 * Long documents (the privacy policy, the terms, the campaign terms) are
 * kept as plain data in their own modules, where the company's wording is
 * easy to read and edit. They are not written as hundreds of t() calls.
 *
 * scripts/i18n-documents.mjs flattens each registered document into a
 * namespace file (every string, keyed by its path in the data), so the same
 * translate / check / review machinery covers them. The page swaps each
 * string for its translation with localizeDocument(); a string with no
 * translation stays English.
 *
 * IMPORT-FREE: read by the Node scripts and by components.
 */

/** Fields that are not reader-facing text. */
const NOT_TEXT = new Set(["id", "href", "src", "slug", "path"]);

/**
 * The path segment for one entry. A list of records with string ids is
 * keyed by id ("templates.birthday_invite.title"), so inserting a record
 * does not shift — and invalidate — every translation after it. Records
 * without an id fall back to their slug (tools: "catalog.ai-image-generator")
 * or their path (pages: "/blog/x" → "blog~x"). Anything else is keyed by
 * position.
 */
const KEY_SAFE = /^[\w~-]+$/;
/** A record's own stable key (id, slug, or path), or null. */
export const recordKey = (value) => {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  if (typeof value.id === "string") return value.id;
  if (typeof value.slug === "string") return value.slug;
  if (typeof value.path === "string") return value.path.replace(/^\/+/, "").replace(/\//g, "~") || "~";
  return null;
};
const segment = (value, index) => {
  const key = recordKey(value);
  return key && KEY_SAFE.test(key) ? key : String(index);
};

/** A list of bare ids (["web", "images"]) is data, not text. */
const isIdList = (doc) => Array.isArray(doc) && doc.length > 0 && doc.every((v) => typeof v === "string" && /^[a-z0-9_-]+$/.test(v));

/* A skip entry "$name" skips the field only when it holds a string: in the
   model content "image" / "video" are media paths on a model but whole
   templates (objects of text) under "templates". */
const skipped = (k, v, skip) => NOT_TEXT.has(k) || skip.includes(k) || (typeof v === "string" && skip.includes("$" + k));

const join = (prefix, k) => (prefix ? `${prefix}.${k}` : String(k));

/**
 * Every reader-facing string in `doc`, as { "a.0.b": text }.
 * `skip`: extra field names that hold values, not text (filter values,
 * prompts sent to a model…).
 */
export function flattenDocument(doc, prefix = "", out = {}, skip = []) {
  if (typeof doc === "string") {
    if (doc.trim()) out[prefix] = doc;
    return out;
  }
  if (!doc || typeof doc !== "object" || isIdList(doc)) return out;
  const entries = Array.isArray(doc) ? doc.map((v, i) => [segment(v, i), v]) : Object.entries(doc);
  for (const [k, v] of entries) {
    if (!Array.isArray(doc) && skipped(k, v, skip)) continue;
    flattenDocument(v, join(prefix, k), out, skip);
  }
  return out;
}

/**
 * The same document with each string replaced by translate(path, english).
 * Shape, order, booleans and ids are untouched, so the renderer cannot tell
 * the difference.
 */
export function localizeDocument(doc, translate, prefix = "", skip = []) {
  if (typeof doc === "string") return doc.trim() ? translate(prefix, doc) : doc;
  if (isIdList(doc)) return doc;
  if (Array.isArray(doc)) return doc.map((v, i) => localizeDocument(v, translate, join(prefix, segment(v, i)), skip));
  if (!doc || typeof doc !== "object") return doc;
  const out = {};
  for (const [k, v] of Object.entries(doc)) {
    out[k] = skipped(k, v, skip) ? v : localizeDocument(v, translate, join(prefix, k), skip);
  }
  return out;
}

/** Nested JSON from a flat { "a.0.b": text } map (key separator "."). */
export function nestFlat(flat) {
  const root = {};
  for (const [path, text] of Object.entries(flat)) {
    const parts = path.split(".");
    let node = root;
    for (const part of parts.slice(0, -1)) node = node[part] ||= {};
    node[parts[parts.length - 1]] = text;
  }
  return root;
}
