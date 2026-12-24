/**
 * Text files read in the browser and sent with the run itself as
 * `documents: [{kind: "file", name, mime, text}]`: how a chat that uploads
 * nothing (on-device, temporary, a guest's) can still attach a document.
 * The run route enforces the same limits again.
 */

import { FILE_DOCUMENT_MIMES, MAX_FILE_DOCUMENT_CHARS, MAX_FILE_DOCUMENTS, MAX_FILE_DOCUMENTS_CHARS } from "./embed";

export const TEXT_DOCUMENT_LIMITS = Object.freeze({ files: MAX_FILE_DOCUMENTS, chars: MAX_FILE_DOCUMENT_CHARS, totalChars: MAX_FILE_DOCUMENTS_CHARS });

const MIME_BY_EXT = Object.freeze({
  txt: "text/plain",
  md: "text/markdown",
  markdown: "text/markdown",
  csv: "text/csv",
  json: "application/json",
  html: "text/html",
  htm: "text/html",
});
const TEXT_MIMES = new Set(FILE_DOCUMENT_MIMES);
const MIME_ALIASES = Object.freeze({ "text/x-markdown": "text/markdown", "application/csv": "text/csv" });
const GENERIC_MIMES = new Set(["", "application/octet-stream", "binary/octet-stream"]);
const MAX_NAME = 200;

export const TEXT_DOCUMENT_ACCEPT = [...Object.keys(MIME_BY_EXT).map((e) => `.${e}`), ...TEXT_MIMES].join(",");

const extOf = (name) => /\.([A-Za-z0-9]{1,10})$/.exec(String(name || "").slice(-12))?.[1]?.toLowerCase() || "";

/** The document's mime when it is a text type sent inline, else null (PDFs, office files, media). */
export function textDocumentMime(file) {
  const type = String(file?.type || "").split(";")[0].trim().toLowerCase();
  const known = MIME_ALIASES[type] || type;
  if (TEXT_MIMES.has(known)) return known;
  const fromExt = MIME_BY_EXT[extOf(file?.name)] || null;
  // Windows calls a .csv "vnd.ms-excel"; any other specific type the browser is sure of wins over the name.
  if (type === "application/vnd.ms-excel") return fromExt === "text/csv" ? fromExt : null;
  return GENERIC_MIMES.has(type) ? fromExt : null;
}

const cleanName = (name) => String(name || "file").replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, MAX_NAME) || "file";

/**
 * Read one text file: `{doc}` or `{problem}` ("unsupported" | "empty" |
 * "too_long" | "unreadable").
 */
export async function readTextDocument(file) {
  const mime = textDocumentMime(file);
  if (!mime) return { problem: "unsupported" };
  let text;
  try {
    text = await file.text();
  } catch {
    return { problem: "unreadable" };
  }
  if (!text.trim()) return { problem: "empty" };
  if (text.length > TEXT_DOCUMENT_LIMITS.chars) return { problem: "too_long" };
  return { doc: { kind: "file", name: cleanName(file.name), mime, text } };
}

/** Whether `docs` plus one more of `chars` still fits a message. */
export function fitsTextDocuments(docs, chars) {
  const total = docs.reduce((n, d) => n + d.text.length, 0);
  return docs.length < TEXT_DOCUMENT_LIMITS.files && total + chars <= TEXT_DOCUMENT_LIMITS.totalChars;
}

/** The well-formed file documents of a send, within the limits (in order; anything past a limit is left out). */
export function cleanTextDocuments(raw) {
  const valid = (Array.isArray(raw) ? raw : []).filter(
    (d) => d?.kind === "file" && TEXT_MIMES.has(d.mime) && typeof d.text === "string" && d.text.trim() && d.text.length <= TEXT_DOCUMENT_LIMITS.chars,
  );
  const docs = [];
  let total = 0;
  for (const d of valid.slice(0, TEXT_DOCUMENT_LIMITS.files)) {
    if (total + d.text.length > TEXT_DOCUMENT_LIMITS.totalChars) continue;
    total += d.text.length;
    docs.push({ kind: "file", name: cleanName(d.name), mime: d.mime, text: d.text });
  }
  return docs;
}
