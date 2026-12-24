"use client";

/**
 * A document or spreadsheet the agent made (G1, plan §3.3 `document`):
 * title, version badge, page or sheet/row count, outline and the first
 * lines, plus one Download button per rendered file (DOCX / PDF / MD,
 * Excel / one CSV per sheet). Files are Studio assets. A synced chat saves
 * through the BFF download route (right type and name), else asks for a
 * fresh signed URL, else uses the card's own.
 */

import { useState } from "react";
import { Download, Eye, FileSpreadsheet, FileText, Loader2, PencilLine, Table } from "lucide-react";
import {
  documentDownloadPath,
  documentFiles,
  fileDownloadName,
  fileLabel,
  formatBytes,
  isDocumentId,
  isSpreadsheet,
  previewLines,
  resolveDownloadUrl,
  saveBlob,
  spreadsheetMeta,
  startDownload,
  versionLabel,
} from "@/lib/agentic-v2/documents";
import { useCardActions } from "./card-actions";
import { CARD_BUTTON, CardShell, StatusBadge } from "./card-shell";
import { useTranslation } from "react-i18next";
import { OPEN_LABEL, officeEditorHref } from "../office/office-links";
import { officeEditingEnabled } from "@/lib/agentic-v2/office-mode";

/** "Open in Docs" / "Open in Slides" (R2 §3.4): only for a saved document (it has an id). */
export function OpenInEditor({ kind, documentId }) {
  const href = officeEditorHref(kind, documentId);
  if (!href) return null;
  return (
    <a href={href} className={CARD_BUTTON.secondary} data-testid="open-in-editor">
      {officeEditingEnabled() ? <PencilLine className="h-3.5 w-3.5" aria-hidden /> : <Eye className="h-3.5 w-3.5" aria-hidden />} {OPEN_LABEL[kind]}
    </a>
  );
}

export function VersionBadge({ version }) {
  const label = versionLabel(version);
  if (!label) return null;
  return (
    <StatusBadge data-testid="version-badge">{label}</StatusBadge>
  );
}

const FILE_ICON = { xlsx: FileSpreadsheet, csv: Table };
const sameOriginFetch = (url) => fetch(url, { credentials: "same-origin", cache: "no-store" });

/** One button per file. `download`, `save` and `fetchFile` are injectable for tests. */
export function DownloadButtons({ data, download = startDownload, save = saveBlob, fetchFile = sameOriginFetch }) {
  const { t } = useTranslation("agents");
  const { getDocument, mode } = useCardActions();
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);
  const files = documentFiles(data);
  if (!files.length) return null;
  const spreadsheet = isSpreadsheet(data);

  async function viaRoute(file) {
    if (mode !== "synced" || !isDocumentId(data?.document_id)) return false;
    try {
      const res = await fetchFile(documentDownloadPath(data.document_id, file));
      return res.ok && save(await res.blob(), fileDownloadName(data, file));
    } catch {
      return false;
    }
  }

  async function get(file) {
    setBusy(file.key);
    setError(null);
    try {
      if (await viaRoute(file)) return;
      const url = await resolveDownloadUrl(data, file.key, getDocument);
      if (!url || !download(url, fileDownloadName(data, file))) setError(t("cards.document.unavailable", "This file isn't available right now. Try again in a moment."));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2 sm:gap-3" data-testid="download-buttons">
        {files.map((f, i) => {
          const label = fileLabel(f, files);
          const downloadLabel = t("cards.document.download", "Download {{format}}", { format: label });
          const Icon = busy === f.key ? Loader2 : (spreadsheet && FILE_ICON[f.format]) || Download;
          return (
            <button
              key={f.key}
              type="button"
              data-format={f.format}
              data-sheet={f.sheet || undefined}
              onClick={() => get(f)}
              disabled={busy !== null}
              title={formatBytes(f.bytes) || undefined}
              aria-label={downloadLabel}
              className={i === 0 ? CARD_BUTTON.primary : CARD_BUTTON.secondary}
            >
              <Icon className={`h-3.5 w-3.5${busy === f.key ? " animate-spin" : ""}`} aria-hidden />
              {spreadsheet ? label : downloadLabel}
            </button>
          );
        })}
      </div>
      {error ? (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/** A spreadsheet the agent made: title, "N sheets · M rows", version, preview, Excel and CSV downloads. */
export function SpreadsheetCard({ card, download }) {
  const { t } = useTranslation("agents");
  const d = card.data || {};
  const meta = spreadsheetMeta(d);
  const lines = previewLines(d.preview_text, 4);
  return (
    <CardShell
      kind="spreadsheet"
      data-document-id={d.document_id || undefined}
      className="w-full max-w-xl"
      icon={FileSpreadsheet}
      title={
        <span className="block truncate" data-testid="document-title">
          {d.title || t("cards.document.spreadsheetTitle", "Spreadsheet")}
        </span>
      }
      subtitle={
        meta ? (
          <span data-testid="spreadsheet-meta">
            {meta}
          </span>
        ) : null
      }
      badge={<VersionBadge version={d.version} />}
    >
      {lines.length ? (
        <div className="rounded-xl bg-canvas px-4 py-3 font-mono text-xs leading-relaxed text-muted" data-testid="document-preview">
          {lines.map((l, i) => (
            <p key={i} className="truncate">
              {l}
            </p>
          ))}
        </div>
      ) : null}
      <div className={lines.length ? "mt-5" : ""}>
        <DownloadButtons data={d} download={download} />
      </div>
    </CardShell>
  );
}

export function DocumentCard({ card, download }) {
  const { t } = useTranslation("agents");
  const d = card.data || {};
  if (isSpreadsheet(d)) return <SpreadsheetCard card={card} download={download} />;
  const outline = (Array.isArray(d.outline) ? d.outline : []).filter((o) => o?.text).slice(0, 12);
  const lines = previewLines(d.preview_text, 4);
  const pages = Number(d.pages);
  return (
    <CardShell
      kind="document"
      data-document-id={d.document_id || undefined}
      className="w-full max-w-xl"
      icon={FileText}
      title={
        <span className="block truncate" data-testid="document-title">
          {d.title || t("cards.document.title", "Document")}
        </span>
      }
      subtitle={
        Number.isInteger(pages) && pages > 0 ? (
          <span data-testid="document-pages">
            {t("cards.document.pages", { count: pages, defaultValue_one: "{{count}} page", defaultValue_other: "{{count}} pages" })}
          </span>
        ) : null
      }
      badge={<VersionBadge version={d.version} />}
    >
      {outline.length ? (
        <ol className="flex flex-col gap-1.5 border-l border-line pl-4" data-testid="document-outline" aria-label={t("cards.document.outline", "Outline")}>
          {outline.map((o, i) => (
            <li key={`${i}:${o.text}`} className={`truncate ${Number(o.level) > 1 ? "pl-4 text-sm text-muted" : "text-sm text-ink"}`}>
              {o.text}
            </li>
          ))}
        </ol>
      ) : null}
      {lines.length ? (
        <div className="mt-4 rounded-xl bg-canvas px-4 py-3 text-sm leading-relaxed text-muted" data-testid="document-preview">
          {lines.map((l, i) => (
            <p key={i} className="line-clamp-2">
              {l}
            </p>
          ))}
        </div>
      ) : null}
      <div className="mt-5 flex flex-wrap items-start gap-2 sm:gap-3">
        <DownloadButtons data={d} download={download} />
        <OpenInEditor kind="document" documentId={d.document_id} />
      </div>
    </CardShell>
  );
}
