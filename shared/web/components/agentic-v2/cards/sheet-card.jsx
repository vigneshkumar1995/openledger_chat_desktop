"use client";

/**
 * A spreadsheet the agent made (R2 O5, plan §3.3 `sheet`, the
 * `create_sheet` / `get_sheet` tools): title, version, the tab names, the
 * first rows (from Studio's computed values, never worked out here), the
 * first chart drawn from its range, a download per file (XLSX / PDF / DOCX / CSV) and
 * "Open in Sheets".
 *
 * Card data (agent service tools/office.py sheet_card_data):
 *   {document_id, version, title, kind: "sheet", sheets: [{name, cells}],
 *    preview: {sheet, rows: [[value]]} (first 10×8 cells of the first tab, from computed),
 *    charts: [{id, sheet, type, range?, categories?, series?, title?}], error_cells: [{sheet, cell, error}],
 *    chart_warnings?: ["chart 'X' was left out: why"],
 *    files: [{format: xlsx|pdf|docx|csv, url, asset_id, bytes}]}
 * A card that carries `spec` + `computed` instead (older or Studio-shaped) still works.
 * The first chart is drawn from the preview's values when its range lies inside it.
 */

import { useState } from "react";
import { Download, ExternalLink, Loader2, Sheet } from "lucide-react";
import { useTranslation } from "react-i18next";
import { ChartWidget } from "@/components/chat/widgets/chart-widget";
import { downloadName, formatBytes, isDocumentId, safeHttpUrl, startDownload } from "@/lib/agentic-v2/documents";
import { assetSrc } from "@/lib/agentic-v2/library";
import { isAssetId } from "@/lib/agentic-v2/media";
import { addr, chartData, displayValue, isFormat, normalizeSpec, previewRows } from "@/lib/agentic-v2/sheets";
import { useCardActions } from "./card-actions";
import { CARD_BUTTON, CardShell } from "./card-shell";
import { VersionBadge } from "./document-card";

export const SHEET_FORMAT_LABEL = { xlsx: "XLSX", pdf: "PDF", docx: "DOCX", csv: "CSV" };
const SHEET_FORMAT_ORDER = Object.keys(SHEET_FORMAT_LABEL);
export const sheetHref = (id) => (isDocumentId(id) ? `/agentic-chat/sheets/${id}` : null);

/**
 * The card's files, one per format, in SHEET_FORMAT_LABEL's order. A saved card keeps only each
 * file's `asset_id` (signed URLs expire, so Studio drops them on save); such a
 * file still counts and is fetched through the asset route.
 */
export function sheetFiles(data) {
  const seen = new Set();
  return (Array.isArray(data?.files) ? data.files : [])
    .map((f) => ({ ...f, format: String(f?.format || "").toLowerCase() }))
    .filter((f) => SHEET_FORMAT_LABEL[f.format] && (safeHttpUrl(f.url) || isAssetId(f.asset_id)) && !seen.has(f.format) && seen.add(f.format))
    .sort((a, b) => SHEET_FORMAT_ORDER.indexOf(a.format) - SHEET_FORMAT_ORDER.indexOf(b.format));
}

export function sheetNames(data) {
  const fromData = (Array.isArray(data?.sheets) ? data.sheets : []).map((s) => (typeof s === "string" ? s : s?.name)).filter((s) => typeof s === "string" && s);
  if (fromData.length) return fromData.slice(0, 20);
  return (Array.isArray(data?.spec?.sheets) ? data.spec.sheets : []).map((s) => s?.name).filter(Boolean).slice(0, 20);
}

export function cardPreviewRows(data) {
  if (Array.isArray(data?.preview?.rows)) {
    const fmts = Array.isArray(data.preview.fmts) ? data.preview.fmts : [];
    const fmtAt = (i, j) => {
      const f = Array.isArray(fmts[i]) ? fmts[i][j] : null;
      return isFormat(f) ? f : "general";
    };
    // Index before filtering, so each row keeps its own formats.
    return data.preview.rows
      .map((r, i) => [r, i])
      .filter(([r]) => Array.isArray(r))
      .slice(0, 10)
      .map(([r, i]) => r.slice(0, 8).map((v, j) => (v === null || v === undefined ? "" : typeof v === "object" ? String(v.error || "") : displayValue(v, fmtAt(i, j)))));
  }
  return data?.spec ? previewRows(normalizeSpec(data.spec), data.computed || {}, { rows: 10, cols: 8 }) : [];
}

/** The preview rows as a one-tab spec (values only), so a chart inside it can be drawn. */
function previewSpec(data) {
  const rows = Array.isArray(data?.preview?.rows) ? data.preview.rows : [];
  const name = typeof data?.preview?.sheet === "string" ? data.preview.sheet : sheetNames(data)[0] || "Sheet1";
  const cells = {};
  rows.forEach((r, i) => (Array.isArray(r) ? r : []).forEach((v, j) => {
    if (v !== null && v !== undefined && v !== "") cells[addr(i, j)] = { v };
  }));
  return { title: "", sheets: [{ name, cells }] };
}

/** The first chart's data: from spec + computed when the card has them, else from the preview. */
export function firstChartData(data) {
  const charts = Array.isArray(data?.charts) ? data.charts : Array.isArray(data?.spec?.charts) ? data.spec.charts : [];
  if (!charts.length) return null;
  if (data.spec) return chartData(charts[0], normalizeSpec(data.spec), data.computed || {});
  return chartData(charts[0], previewSpec(data), {});
}

/** Download one file: a fresh signed URL when the chat can get one, else the card's own, else the asset route. */
async function resolveUrl(data, format, getDocument) {
  if (typeof getDocument === "function" && isDocumentId(data?.document_id)) {
    try {
      const fresh = sheetFiles(await getDocument(data.document_id)).find((f) => f.format === format);
      const url = safeHttpUrl(fresh?.url);
      if (url) return url;
    } catch {
      /* fall back to the card's URL */
    }
  }
  const own = sheetFiles(data).find((f) => f.format === format);
  return safeHttpUrl(own?.url) || (isAssetId(own?.asset_id) ? assetSrc(own.asset_id) : null);
}

export function SheetCard({ card, download = startDownload }) {
  const { t } = useTranslation("agents");
  const { getDocument, surface } = useCardActions();
  const d = card.data || {};
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);
  const names = sheetNames(d);
  const rows = cardPreviewRows(d);
  const files = sheetFiles(d);
  const href = sheetHref(d.document_id);
  const firstChart = firstChartData(d);
  const errorCells = (Array.isArray(d.error_cells) ? d.error_cells : []).filter((e) => e && typeof e.cell === "string");
  const droppedCharts = (Array.isArray(d.chart_warnings) ? d.chart_warnings : []).filter((w) => typeof w === "string").map((w) => w.split(" was left out")[0].replace(/^chart /, ""));

  async function get(format) {
    setBusy(format);
    setError(null);
    try {
      const url = await resolveUrl(d, format, getDocument);
      if (!url || !download(url, downloadName(d.title || "sheet", format))) setError(t("cards.sheet.unavailable", "This file isn't available right now. Try again in a moment."));
    } finally {
      setBusy(null);
    }
  }

  return (
    <CardShell
      kind="sheet"
      data-document-id={d.document_id || undefined}
      className="w-full max-w-xl"
      icon={Sheet}
      title={
        <span className="block truncate" data-testid="sheet-title">
          {d.title || t("cards.sheet.untitled", "Spreadsheet")}
        </span>
      }
      subtitle={
        names.length ? (
          <span data-testid="sheet-names">
            {names.length === 1 ? names[0] : `${t("cards.sheet.tabs", { count: names.length, names: names.slice(0, 4).join(", "), defaultValue_one: "{{count}} tab: {{names}}", defaultValue_other: "{{count}} tabs: {{names}}" })}${names.length > 4 ? "…" : ""}`}
          </span>
        ) : null
      }
      badge={<VersionBadge version={d.version} />}
    >
      {rows.length ? (
        <div className="max-w-full overflow-x-auto rounded-xl border border-line" data-testid="sheet-preview">
          <table className="w-full text-xs">
            <tbody>
              {rows.map((r, i) => (
                <tr key={i} className={i === 0 ? "bg-canvas font-medium text-ink" : "border-t border-line text-muted"}>
                  {r.map((v, j) => (
                    <td key={j} className="max-w-[10rem] truncate px-2 py-1 tabular-nums">
                      {v}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      {firstChart ? (
        <div className="mt-2" data-testid="sheet-chart">
          <ChartWidget data={firstChart} />
        </div>
      ) : null}
      {errorCells.length ? (
        <p className="mt-3 text-sm text-muted" data-testid="sheet-error-cells">
          {t("cards.sheet.errorCells", {
            count: errorCells.length,
            cells: errorCells.slice(0, 4).map((e) => `${e.cell} ${String(e.error || "")}`.trim()).join(", "),
            defaultValue_one: "{{count}} cell shows an error: {{cells}}",
            defaultValue_other: "{{count}} cells show an error: {{cells}}",
          })}
          {errorCells.length > 4 ? "…" : ""}
        </p>
      ) : null}
      {droppedCharts.length ? (
        <p className="mt-2 text-sm text-muted" data-testid="sheet-dropped-charts">
          {t("cards.sheet.droppedCharts", {
            count: droppedCharts.length,
            charts: droppedCharts.slice(0, 3).join(", "),
            defaultValue_one: "A chart couldn't be drawn from its cells and was left out: {{charts}}",
            defaultValue_other: "{{count}} charts couldn't be drawn from their cells and were left out: {{charts}}",
          })}
          {droppedCharts.length > 3 ? "…" : ""}
        </p>
      ) : null}
      <div className="mt-5 flex flex-wrap items-center gap-2 sm:gap-3">
        {href ? (
          <a href={href} className={CARD_BUTTON.primary} data-testid="open-in-sheets" {...(surface === "extension" ? { target: "_blank", rel: "noopener" } : {})}>
            <ExternalLink className="h-3.5 w-3.5" aria-hidden /> {t("cards.sheet.openInSheets", "Open in Sheets")}
          </a>
        ) : null}
        {files.map((f) => (
          <button key={f.format} type="button" data-format={f.format} onClick={() => get(f.format)} disabled={busy !== null} title={formatBytes(f.bytes) || undefined} className={CARD_BUTTON.secondary}>
            {busy === f.format ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <Download className="h-3.5 w-3.5" aria-hidden />}
            {t("cards.sheet.download", "Download {{format}}", { format: SHEET_FORMAT_LABEL[f.format] })}
          </button>
        ))}
      </div>
      {error ? (
        <p role="alert" className="mt-2 text-sm text-danger">
          {error}
        </p>
      ) : null}
    </CardShell>
  );
}
