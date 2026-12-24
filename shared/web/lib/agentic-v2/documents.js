/**
 * Document and slides cards (plan §3.2/§3.3, G1/G2): helpers over the
 * Studio render response `{document_id, version, title, kind, pages?,
 * slides?, outline:[{level,text}], preview_text, files:[{format, asset_id,
 * url, bytes}]}`.
 *
 * Downloads always come from Studio signed URLs. A URL stored on the card
 * expires, so a synced chat asks the BFF (`GET /documents/:id` → Studio)
 * for fresh ones at click time and falls back to the card's own URL.
 *
 * Client + server safe.
 */

import { tx } from "@/lib/i18n/translate";
import { intlLocale } from "@/lib/i18n/format";
import { UUID_RE } from "./ids";

export const FORMAT_LABEL = { docx: "DOCX", pdf: "PDF", md: "MD", pptx: "PPTX", xlsx: "Excel (.xlsx)", csv: "CSV" };
const FORMAT_ORDER = ["docx", "pptx", "xlsx", "csv", "pdf", "md"];
export const FORMAT_MIME = {
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  csv: "text/csv; charset=utf-8",
  pdf: "application/pdf",
  md: "text/markdown; charset=utf-8",
};
const SPREADSHEET_FORMATS = new Set(["xlsx", "csv"]);
const MAX_SHEET_NAME = 100;

export const isDocumentId = (id) => typeof id === "string" && UUID_RE.test(id);

/** Only http(s) URLs are ever used as a download target. */
export function safeHttpUrl(url) {
  if (typeof url !== "string") return null;
  try {
    const u = new URL(url);
    return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : null;
  } catch {
    return null;
  }
}

const sheetName = (sheet) => (typeof sheet === "string" && sheet.trim() ? sheet.trim().slice(0, MAX_SHEET_NAME) : null);

/** One file's identity on a card: its format, plus the sheet for a per-sheet CSV. */
export function fileKey(format, sheet) {
  const f = String(format || "").toLowerCase();
  const s = f === "csv" ? sheetName(sheet) : null;
  return s ? `csv:${s}` : f;
}

/** The card's files, one per known format (one per sheet for CSV), in a stable order. */
export function documentFiles(data) {
  const seen = new Set();
  const files = (Array.isArray(data?.files) ? data.files : [])
    .map((f) => {
      const format = String(f?.format || "").toLowerCase();
      const sheet = format === "csv" ? sheetName(f?.sheet) : null;
      return { ...f, format, sheet, key: fileKey(format, sheet) };
    })
    .filter((f) => FORMAT_LABEL[f.format] && !seen.has(f.key) && seen.add(f.key));
  return files.sort((a, b) => FORMAT_ORDER.indexOf(a.format) - FORMAT_ORDER.indexOf(b.format));
}

/** "CSV · Sales" when a spreadsheet has several per-sheet CSVs, else the format's label. */
export function fileLabel(file, files = [file]) {
  const csvs = files.filter((f) => f.format === "csv").length;
  return file.format === "csv" && file.sheet && csvs > 1 ? tx("agents:lib.documents.csvSheet", "CSV · {{sheet}}", { sheet: file.sheet }) : FORMAT_LABEL[file.format];
}

export function isSpreadsheet(data) {
  if (data?.kind === "spreadsheet") return true;
  const files = documentFiles(data);
  return files.length > 0 && files.every((f) => SPREADSHEET_FORMATS.has(f.format));
}

const count = (n) => (Number.isInteger(Number(n)) && Number(n) > 0 ? Number(n) : null);

/** "3 sheets · 1,250 rows", from what the render response says; null when it says nothing. */
export function spreadsheetMeta(data) {
  const sheetList = Array.isArray(data?.sheets) ? data.sheets : null;
  const csvSheets = documentFiles(data).filter((f) => f.sheet).length;
  const sheets = sheetList ? sheetList.length || null : count(data?.sheets) ?? (csvSheets || null);
  const listedRows = sheetList ? sheetList.reduce((sum, s) => sum + (count(s?.rows) ?? count(s?.row_count) ?? 0), 0) : 0;
  const rows = count(data?.rows) ?? (listedRows || null);
  const parts = [];
  if (sheets) parts.push(tx("agents:lib.documents.sheets", { count: sheets, defaultValue_one: "{{count}} sheet", defaultValue_other: "{{count}} sheets" }));
  if (rows) {
    const n = rows.toLocaleString(intlLocale());
    parts.push(tx("agents:lib.documents.rows", { count: rows, n, defaultValue_one: "{{n}} row", defaultValue_other: "{{n}} rows" }));
  }
  return parts.length ? parts.join(" · ") : null;
}

export function formatBytes(n) {
  const b = Number(n);
  if (!Number.isFinite(b) || b <= 0) return "";
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${Math.round(b / 1024)} KB`;
  return `${(b / (1024 * 1024)).toFixed(1)} MB`;
}

const safeBase = (text, fallback) =>
  String(text || "")
    .replace(/[\\/:*?"<>|\u0000-\u001f\u007f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80) || fallback;

/** A filename for the download: the title (plus the sheet for a per-sheet CSV), made safe, plus the extension. */
export function downloadName(title, format, sheet) {
  const base = safeBase(title, "document");
  const s = format === "csv" ? sheetName(sheet) : null;
  return s ? `${base} - ${safeBase(s, "sheet")}.${format}` : `${base}.${format}`;
}

/** The name to save one file under: Studio's own name when it has the right extension, else built from the title. */
export function fileDownloadName(data, file) {
  const ext = `.${file.format}`;
  const name = typeof file.name === "string" ? file.name : "";
  const own = name.toLowerCase().endsWith(ext) ? safeBase(name.slice(0, -ext.length), "") : "";
  return own ? `${own}${ext}` : downloadName(data?.title, file.format, file.sheet);
}

/** "v2" from version 2; nothing for a first version that says nothing. */
export function versionLabel(version) {
  const v = Number(version);
  return Number.isInteger(v) && v >= 1 ? `v${v}` : null;
}

/** The first few lines of the preview text (no blank lines). */
export function previewLines(text, max = 4) {
  return String(text || "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, max);
}

/**
 * Slide tiles: the response's `slides` when it is a list of slides, else
 * one per outline entry when the outline fits the slide count, else the
 * outline's top-level entries with the deeper ones as points, else nothing.
 * @returns {{title:string, bullets:string[]}[]}
 */
export function slideTiles(data) {
  if (Array.isArray(data?.slides)) {
    return data.slides.slice(0, 40).map((s, i) => ({
      title: String(s?.title || tx("agents:lib.documents.slide", "Slide {{number}}", { number: i + 1 })),
      bullets: [...(Array.isArray(s?.bullets) ? s.bullets : []), ...(Array.isArray(s?.left) ? s.left : []), ...(Array.isArray(s?.right) ? s.right : [])].map(String).slice(0, 4),
    }));
  }
  const outline = Array.isArray(data?.outline) ? data.outline.filter((o) => o && typeof o === "object") : [];
  // Studio's slide outline is one entry per titled slide (level 1 for a
  // section slide, 2 for the rest), so when it has no more entries than the
  // deck has slides, every entry is its own tile. Nesting it by level used to
  // keep only the section slides: a deck ending in a "Questions" section
  // showed that one tile instead of all five.
  const count = Number(data?.slides);
  if (outline.length && Number.isInteger(count) && count > 0 && outline.length <= count) {
    return outline.slice(0, 40).map((o) => ({ title: String(o.text || ""), bullets: [] }));
  }
  const top = Math.min(...outline.map((o) => Number(o.level) || 1));
  const tiles = [];
  for (const o of outline) {
    const level = Number(o.level) || 1;
    const last = tiles[tiles.length - 1];
    // A deeper entry before any top-level one is still a slide, never dropped.
    if (level === top || !last) tiles.push({ title: String(o.text || ""), bullets: [] });
    else if (last.bullets.length < 4) last.bullets.push(String(o.text || ""));
  }
  return tiles.slice(0, 40);
}

export function slideCount(data) {
  if (Array.isArray(data?.slides)) return data.slides.length;
  const n = Number(data?.slides);
  return Number.isInteger(n) && n > 0 ? n : slideTiles(data).length || null;
}

/**
 * The URL to download one format from: fresh from Studio when we can,
 * else the card's own (it may have expired; Studio then says so).
 */
export async function resolveDownloadUrl(data, key, fetchDocument) {
  const own = documentFiles(data).find((f) => f.key === key);
  if (typeof fetchDocument === "function" && isDocumentId(data?.document_id)) {
    try {
      const fresh = await fetchDocument(data.document_id);
      const file = documentFiles(fresh).find((f) => f.key === key);
      const url = safeHttpUrl(file?.url);
      if (url) return url;
    } catch {
      /* fall back to the card's URL */
    }
  }
  if (safeHttpUrl(own?.url)) return safeHttpUrl(own.url);
  // A saved card keeps only the asset id (signed URLs expire): use the asset route.
  return typeof own?.asset_id === "string" && UUID_RE.test(own.asset_id) ? `/api/agentic/v2/assets/${encodeURIComponent(own.asset_id)}` : null;
}

/**
 * A Studio document row as the browser may see it (BFF `GET /documents/:id`):
 * no stored `spec` or owner id, only http(s) file URLs in known formats.
 */
export function publicDocument(doc) {
  if (!doc || typeof doc !== "object") return null;
  // The stored spec and the owner id stay server-side.
  const { spec: _spec, user_id: _owner, ...rest } = doc;
  const files = (Array.isArray(doc.files) ? doc.files : [])
    .filter((f) => f && FORMAT_LABEL[String(f.format || "").toLowerCase()] && safeHttpUrl(f.url))
    .map((f) => {
      const format = String(f.format).toLowerCase();
      const sheet = format === "csv" ? sheetName(f.sheet) : null;
      const name = typeof f.name === "string" && f.name.trim() ? f.name.trim().slice(0, 200) : null;
      return {
        format,
        asset_id: f.asset_id ?? null,
        url: safeHttpUrl(f.url),
        bytes: Number.isFinite(Number(f.bytes)) ? Number(f.bytes) : null,
        ...(name ? { name } : {}),
        ...(sheet ? { sheet } : {}),
      };
    });
  return { ...rest, document_id: doc.document_id || doc.id || null, files };
}

/** The same-origin BFF path that streams one file with its own type and name (synced chats). */
export function documentDownloadPath(documentId, file) {
  const params = new URLSearchParams({ format: file.format });
  if (file.format === "csv" && file.sheet) params.set("sheet", file.sheet);
  return `/api/agentic/v2/documents/${encodeURIComponent(documentId)}/download?${params}`;
}

/** Save a fetched file under `filename`; false outside a browser. */
export function saveBlob(blob, filename) {
  if (typeof document === "undefined" || typeof URL?.createObjectURL !== "function") return false;
  const url = URL.createObjectURL(blob);
  const ok = startDownload(url, filename);
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
  return ok;
}

/** Start a browser download of `url` (an <a download> click; Studio sends Content-Disposition: attachment). */
export function startDownload(url, filename) {
  if (typeof document === "undefined" || !url) return false;
  const a = document.createElement("a");
  a.href = url;
  a.download = filename || "";
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
  return true;
}
