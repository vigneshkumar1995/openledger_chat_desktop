/**
 * Where an office file opens (R2 §3.4): documents in Docs, decks in Slides,
 * sheets in Sheets. Pure.
 */

import { isDocumentId } from "@/lib/agentic-v2/documents";

const PPTX_MIME = "application/vnd.openxmlformats-officedocument.presentationml.presentation";
const SHEET_MIMES = new Set(["application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "text/csv"]);

export const OPEN_LABEL = { document: "Open in Docs", slides: "Open in Slides", sheet: "Open in Sheets" };

/** `/agentic-chat/{docs|slides|sheets}/:id`, or null for anything else. */
export function officeEditorHref(kind, documentId) {
  if (!isDocumentId(documentId)) return null;
  const seg = kind === "slides" ? "slides" : kind === "sheet" ? "sheets" : kind === "document" ? "docs" : null;
  return seg ? `/agentic-chat/${seg}/${encodeURIComponent(documentId)}` : null;
}

/**
 * A library entry → {href, label} when it is an office file the editors
 * can open. Studio marks a rendered file with the document it belongs to
 * (`document_id`) and that document's kind (`document_kind`); without a
 * kind, the file type decides (a PPTX is a deck, an XLSX/CSV a sheet).
 * A sheet entry may also come as kind "sheet" with its own id.
 */
export function libraryOfficeLink(asset) {
  if (!asset || typeof asset !== "object") return null;
  if (asset.kind === "sheet") {
    const href = officeEditorHref("sheet", asset.document_id || asset.id);
    return href ? { href, label: OPEN_LABEL.sheet, kind: "sheet" } : null;
  }
  if (asset.kind !== "document" || !isDocumentId(asset.document_id)) return null;
  const mime = String(asset.mime || "").toLowerCase();
  const kind = ["document", "slides", "sheet"].includes(asset.document_kind) ? asset.document_kind : mime === PPTX_MIME ? "slides" : SHEET_MIMES.has(mime) ? "sheet" : "document";
  const href = officeEditorHref(kind, asset.document_id);
  return href ? { href, label: OPEN_LABEL[kind], kind } : null;
}
