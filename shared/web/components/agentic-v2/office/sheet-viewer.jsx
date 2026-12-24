"use client";

/**
 * Sheets, view only (/agentic-chat/sheets/:id while the editor is behind
 * its flag). Always the saved version from the server, never this
 * browser's draft. Changes go through "Ask for changes".
 */

import { useCallback, useEffect, useMemo, useState } from "react";
import { Download, Loader2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { ChartWidget } from "@/components/chat/widgets/chart-widget";
import { sheetsApi as defaultSheetsApi } from "@/lib/agentic-v2/sheets-api";
import { downloadName, safeHttpUrl, startDownload } from "@/lib/agentic-v2/documents";
import { CHART_TYPE_LABELS, LIMITS, addr, cellInput, chartData, normalizeSpec, rangeText, usedSize } from "@/lib/agentic-v2/sheets";
import { BUTTON } from "../cards/card-shell";
import { SheetGrid } from "./sheet-grid";
import { AskChangesDialog, ViewerBar } from "./viewer-chrome";

const FILE_LABEL = { xlsx: "XLSX", csv: "CSV" };
const noop = () => {};
const one = (row, col) => ({ r0: row, r1: row, c0: col, c1: col });

function ReadOnlyCharts({ spec, computed, sheetName }) {
  const charts = (spec.charts || []).filter((c) => c.sheet === sheetName);
  const { t } = useTranslation("agents");
  if (!charts.length) return null;
  return (
    <section className="mt-4 grid gap-3 md:grid-cols-2" aria-label={t("office.charts.title", "Charts")} data-testid="sheet-viewer-charts">
      {charts.map((c) => {
        const data = chartData(c, spec, computed);
        return (
          <div key={c.id} className="min-w-0 rounded-xl border border-line bg-raised" data-chart-id={c.id}>
            <p className="truncate px-3 pt-2 text-xs text-muted">
              {c.title || CHART_TYPE_LABELS[c.type] || t("office.charts.chart", "Chart")} · {c.range}
            </p>
            {data ? <ChartWidget data={data} /> : <p className="px-3 py-6 text-center text-xs text-faint">{t("office.charts.noNumbersIn", "No numbers in {{range}} yet.", { range: c.range })}</p>}
          </div>
        );
      })}
    </section>
  );
}

/**
 * @param {object} p
 * @param {string} p.id                  the sheet's document id
 * @param {object} [p.api]               sheets-api (injected in tests)
 * @param {(url:string, name:string) => boolean} [p.download]
 * @param {(href:string) => void} [p.openTab]  opens the chat for "Ask for changes" (injected in tests)
 * @param {number} [p.viewHeight]
 */
export function SheetViewer({ id, api: injectedApi, download = startDownload, openTab, viewHeight }) {
  const { t } = useTranslation("agents");
  const api = useMemo(() => injectedApi || defaultSheetsApi(), [injectedApi]);
  const [doc, setDoc] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const [sheetIndex, setSheetIndex] = useState(0);
  const [active, setActive] = useState({ row: 0, col: 0 });
  const [sel, setSel] = useState(one(0, 0));
  const [asking, setAsking] = useState(false);
  const [downloading, setDownloading] = useState(null);
  const [notice, setNotice] = useState(null);

  useEffect(() => {
    let live = true;
    api.getSheet(id).then(
      (d) => {
        if (!live) return;
        setDoc(d);
        setSheetIndex(0);
      },
      (err) => live && setLoadError(err?.message || t("office.sheet.loadFailed", "Could not load this sheet. Try again.")),
    );
    return () => {
      live = false;
    };
  }, [id, api, attempt, t]);

  const spec = useMemo(() => (doc ? normalizeSpec(doc.spec) : null), [doc]);
  const computed = doc?.computed || {};
  const sheet = spec?.sheets[Math.min(sheetIndex, spec.sheets.length - 1)];
  const used = useMemo(() => (sheet ? usedSize(sheet) : { rows: 1, cols: 1 }), [sheet]);
  const rowCount = Math.min(LIMITS.rows, Math.max(used.rows + 5, 30));
  const colCount = Math.min(LIMITS.cols, Math.max(used.cols + 1, 8));

  const select = useCallback((nextActive, nextSel) => {
    setActive({ row: nextActive.row, col: nextActive.col });
    setSel(nextSel);
  }, []);
  const selectColumn = useCallback((col) => select({ row: 0, col }, { r0: 0, r1: Math.max(0, used.rows - 1), c0: col, c1: col }), [select, used.rows]);

  async function downloadFile(format) {
    setDownloading(format);
    setNotice(null);
    try {
      const fresh = await api.getSheet(id).catch(() => doc);
      const file = (fresh?.files || doc?.files || []).find((f) => f.format === format);
      const url = safeHttpUrl(file?.url);
      if (!url || !download(url, downloadName(spec?.title || doc?.title || "sheet", format))) setNotice(t("office.sheet.fileUnavailable", "This file isn't available right now. Try again in a moment."));
    } finally {
      setDownloading(null);
    }
  }

  if (loadError) {
    return (
      <div className="py-16 text-center" data-testid="sheet-viewer">
        <p className="text-sm text-muted" data-testid="sheet-load-error">
          {loadError}
        </p>
        <button type="button" className={`${BUTTON.secondary} mt-3`} onClick={() => {
            setLoadError(null);
            setAttempt((n) => n + 1);
          }}>
          {t("office.common.tryAgain", "Try again")}
        </button>
      </div>
    );
  }
  if (!spec || !sheet) {
    return (
      <p className="py-16 text-center text-sm text-faint" data-testid="sheet-viewer">
        {t("office.sheet.opening", "Opening the sheet…")}
      </p>
    );
  }

  const title = spec.title || doc.title;
  const files = (doc.files || []).filter((f) => FILE_LABEL[f.format]);
  const single = sel.r0 === sel.r1 && sel.c0 === sel.c1;

  return (
    <div className="flex flex-col gap-2" data-testid="sheet-viewer">
      <ViewerBar title={title} version={doc.version} onAsk={() => setAsking(true)}>
        {files.map((f) => (
          <button key={f.format} type="button" className={BUTTON.secondary} onClick={() => downloadFile(f.format)} disabled={downloading !== null} data-format={f.format}>
            {downloading === f.format ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <Download className="h-3.5 w-3.5" aria-hidden />} {FILE_LABEL[f.format]}
          </button>
        ))}
      </ViewerBar>

      {notice ? (
        <p role="status" className="text-xs text-muted" data-testid="sheet-notice">
          {notice}
        </p>
      ) : null}

      <div className="flex items-center gap-2 rounded-lg border border-line bg-raised px-2 py-1">
        <span className="w-14 shrink-0 text-center font-mono text-xs text-muted" data-testid="formula-address">
          {single ? addr(active.row, active.col) : rangeText(sel)}
        </span>
        <output aria-label={t("office.sheet.cellContents", "Cell contents")} data-testid="formula-bar" className="min-w-0 flex-1 truncate font-mono text-xs text-ink">
          {cellInput(sheet.cells[addr(active.row, active.col)])}
        </output>
      </div>

      <SheetGrid
        sheet={sheet}
        computed={computed}
        rowCount={rowCount}
        colCount={colCount}
        active={active}
        sel={sel}
        onSelect={select}
        editing={null}
        onEdit={noop}
        onCommit={noop}
        onCancel={noop}
        onClear={noop}
        onColWidth={noop}
        onSelectColumn={selectColumn}
        viewHeight={viewHeight}
      />

      <div className="flex flex-wrap items-center gap-1" role="tablist" aria-label={t("office.sheet.tabs", "Tabs")}>
          {spec.sheets.map((s, i) => (
            <button
              key={`${i}:${s.name}`}
              type="button"
              role="tab"
              aria-selected={i === sheetIndex}
              onClick={() => {
                setSheetIndex(i);
                select({ row: 0, col: 0 }, one(0, 0));
              }}
              className={`rounded-lg px-3 py-1 text-xs ${i === sheetIndex ? "bg-selected font-medium text-ink" : "text-muted hover:text-ink"}`}
            >
              {s.name}
            </button>
          ))}
        </div>

      <ReadOnlyCharts spec={spec} computed={computed} sheetName={sheet.name} />

      {asking ? <AskChangesDialog kind="sheet" doc={{ document_id: doc.document_id || id, title, version: doc.version, thread_id: doc.thread_id }} onClose={() => setAsking(false)} open={openTab} /> : null}
    </div>
  );
}
