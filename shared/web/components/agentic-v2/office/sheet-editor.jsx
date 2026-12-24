"use client";

/**
 * Sheets (/agentic-chat/sheets/:id, R2 O6, plan §3.4).
 * ------------------------------------------------------------------
 * A grid with a formula bar: type values or formulas, set column widths
 * and number formats, sort by a column, freeze the first row, add tabs,
 * draw charts from a range, save a new version, download XLSX / CSV.
 *
 * - The grid never works a formula out: after each change the spec goes
 *   to `/sheets/compute` (debounced, the previous request cancelled) and
 *   the results are shown. A formula cell shows "…" until they arrive.
 * - Edits are kept as a local draft on this browser (it survives a
 *   reload) until Save makes a new version with `base_version`.
 * - A 409 means someone (or the agent) saved a newer version since this
 *   one was opened: "Open the newest version" drops the draft, or "Save
 *   mine as the newest version" saves it on top (theirs stays in the
 *   version history).
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { msg, tm } from "@/lib/i18n/msg";
import { tx } from "@/lib/i18n/translate";
import { ArrowDownAZ, ArrowUpZA, Download, Loader2, Plus, Save, Snowflake } from "lucide-react";
import { sheetsApi as defaultSheetsApi } from "@/lib/agentic-v2/sheets-api";
import { downloadName, safeHttpUrl, startDownload } from "@/lib/agentic-v2/documents";
import {
  FORMATS,
  LIMITS,
  addChart,
  addSheet,
  addr,
  cellInput,
  clearRange,
  filledCells,
  formatLabel,
  isFrozen,
  normalizeSpec,
  parseInput,
  rangeText,
  readDraft,
  removeChart,
  setCell,
  setColWidth,
  setFormat,
  setFreeze,
  sortSheet,
  specProblem,
  usedSize,
  writeDraft,
} from "@/lib/agentic-v2/sheets";
import { BUTTON, StatusBadge } from "../cards/card-shell";
import { input as INPUT } from "../modal";
import { SheetGrid } from "./sheet-grid";
import { SheetCharts } from "./sheet-charts";

export const COMPUTE_DELAY_MS = 600;
const DRAFT_DELAY_MS = 400;
const MAX_FORMAT_CELLS = 10_000;
const FILE_LABEL = { xlsx: "XLSX", csv: "CSV" };
/** Format menu names in the reader's language (sheets.js FORMAT_LABELS is the English). */
const FORMAT_NAME = {
  general: msg("agents:office.sheetEditor.format.general", "Automatic"),
  number: msg("agents:office.sheetEditor.format.number", "Number (1,234.56)"),
  integer: msg("agents:office.sheetEditor.format.integer", "Whole number"),
  percent: msg("agents:office.sheetEditor.format.percent", "Percent"),
  date: msg("agents:office.sheetEditor.format.date", "Date"),
  datetime: msg("agents:office.sheetEditor.format.datetime", "Date and time"),
  text: msg("agents:office.sheetEditor.format.text", "Plain text"),
};
function formatName(t, fmt) {
  const cur = /^currency:([A-Z]{3})$/.exec(fmt || "");
  if (cur) return t("agents:office.sheetEditor.format.currency", "Currency ({{code}})", { code: cur[1] });
  return FORMAT_NAME[fmt] ? tm(t, FORMAT_NAME[fmt]) : formatLabel(fmt);
}

const one = (row, col) => ({ r0: row, r1: row, c0: col, c1: col });

/**
 * @param {object} p
 * @param {string} p.id                  the sheet's document id
 * @param {object} [p.api]               sheets-api (injected in tests)
 * @param {Storage} [p.storage]          for the draft (injected in tests)
 * @param {(url:string, name:string) => boolean} [p.download]
 * @param {(id:string) => void} [p.onNavigate]  the page's URL follows a new version's id
 * @param {number} [p.computeDelayMs]
 */
export function SheetEditor({ id: initialId, api: injectedApi, storage, download = startDownload, onNavigate, computeDelayMs = COMPUTE_DELAY_MS, viewHeight }) {
  const { t } = useTranslation("agents");
  const api = useMemo(() => injectedApi || defaultSheetsApi(), [injectedApi]);
  const [id, setId] = useState(initialId);
  const [doc, setDoc] = useState(null); // {document_id, version, title, files}
  const [spec, setSpec] = useState(null);
  const [baseVersion, setBaseVersion] = useState(null);
  const [computed, setComputed] = useState({});
  const [dirty, setDirty] = useState(false);
  const [restored, setRestored] = useState(false);
  const [loadError, setLoadError] = useState(null);
  const [sheetIndex, setSheetIndex] = useState(0);
  const [active, setActive] = useState({ row: 0, col: 0 });
  const [sel, setSel] = useState(one(0, 0));
  const [editing, setEditing] = useState(null); // {text} while typing
  const [notice, setNotice] = useState(null);
  const [computeState, setComputeState] = useState("idle"); // idle | working | failed
  const [saving, setSaving] = useState(false);
  const [conflict, setConflict] = useState(null); // {latest}
  const [downloading, setDownloading] = useState(null);

  // ------------------------------------------------------------ load
  /** A loaded sheet (and this browser's draft of it, if any) → the screen. */
  const apply = useCallback(
    (d, loadId, useDraft) => {
      const draft = useDraft ? readDraft(loadId, storage) : null;
      setLoadError(null);
      setDoc(d);
      setId(d.document_id || loadId);
      setConflict(null);
      setEditing(null);
      setSpec(normalizeSpec(draft ? draft.spec : d.spec));
      setBaseVersion(draft ? draft.base_version : Number(d.version) || 1);
      setComputed(d.computed || {});
      setDirty(Boolean(draft));
      setRestored(Boolean(draft));
      setSheetIndex(0);
    },
    [storage],
  );
  const failLoad = (err) => setLoadError(err?.message || tx("agents:office.sheetEditor.loadFailed", "Could not load this sheet. Try again."));
  const load = (loadId, { useDraft = true } = {}) =>
    api.getSheet(loadId).then(
      (d) => apply(d, loadId, useDraft),
      (err) => failLoad(err),
    );
  useEffect(() => {
    let live = true;
    api.getSheet(initialId).then(
      (d) => live && apply(d, initialId, true),
      (err) => live && setLoadError(err?.message || tx("agents:office.sheetEditor.loadFailed", "Could not load this sheet. Try again.")),
    );
    return () => {
      live = false;
    };
  }, [initialId, api, apply]);

  // ------------------------------------------------------------ compute + draft (debounced)
  const computeSeq = useRef(0);
  const computeAbort = useRef(null);
  useEffect(() => {
    if (!spec || !dirty) return undefined;
    // A result still on its way is for an older spec: it must not land now.
    computeSeq.current += 1;
    const timer = setTimeout(async () => {
      if (specProblem(spec)) return;
      computeAbort.current?.abort();
      const ac = typeof AbortController !== "undefined" ? new AbortController() : null;
      computeAbort.current = ac;
      const seq = (computeSeq.current += 1);
      setComputeState("working");
      try {
        const next = await api.compute(spec, { signal: ac?.signal });
        if (seq !== computeSeq.current) return;
        setComputed(next || {});
        setComputeState("idle");
      } catch (err) {
        if (ac?.signal.aborted || seq !== computeSeq.current) return;
        setComputeState(err?.status === 429 ? "busy" : "failed");
      }
    }, computeDelayMs);
    return () => clearTimeout(timer);
  }, [spec, dirty, api, computeDelayMs]);
  useEffect(() => () => computeAbort.current?.abort(), []);

  useEffect(() => {
    if (!spec || !dirty || !id || baseVersion == null) return undefined;
    const timer = setTimeout(() => {
      if (!writeDraft(id, { base_version: baseVersion, spec }, storage)) setNotice(tx("agents:office.sheetEditor.draftNotKept", "Your changes are on screen but couldn't be kept on this browser. Save soon."));
    }, DRAFT_DELAY_MS);
    return () => clearTimeout(timer);
  }, [spec, dirty, id, baseVersion, storage]);

  // ------------------------------------------------------------ edits
  const sheet = spec?.sheets[Math.min(sheetIndex, (spec?.sheets.length || 1) - 1)];
  const used = useMemo(() => (sheet ? usedSize(sheet) : { rows: 1, cols: 1 }), [sheet]);
  const rowCount = Math.min(LIMITS.rows, Math.max(used.rows + 20, 100));
  const colCount = Math.min(LIMITS.cols, Math.max(used.cols + 3, 12));

  const change = useCallback((fn) => {
    setSpec((s) => (s ? fn(s) : s));
    setDirty(true);
    setNotice(null);
  }, []);

  // Sorting moves the rows' current results with them, so the numbers on
  // screen stay right until Studio recomputes.
  const sortBy = (dir) => {
    if (!spec) return;
    if (editing) {
      // The edit lands first; sort whatever the sheet is then (results catch up on recompute).
      commit();
      change((s) => sortSheet(s, sheetIndex, active.col, dir, computed).spec);
      return;
    }
    const sorted = sortSheet(spec, sheetIndex, active.col, dir, computed);
    if (sorted.spec === spec) return;
    change(() => sorted.spec);
    setComputed(sorted.computed);
  };

  const select = useCallback((nextActive, nextSel) => {
    setActive({ row: nextActive.row, col: nextActive.col });
    setSel(nextSel);
  }, []);

  const startEdit = useCallback(
    (text, at, typing) => {
      if (typing) return setEditing((e) => ({ ...(e || {}), text: text ?? "" }));
      const cellAt = at || active;
      if (at) select(at, one(at.row, at.col));
      setEditing({ from: "cell", text: text != null ? text : cellInput(sheet?.cells[addr(cellAt.row, cellAt.col)]) });
      return undefined;
    },
    [active, sheet, select],
  );

  const commit = useCallback(
    ({ dr = 0, dc = 0 } = {}) => {
      if (!editing || !sheet) return;
      const a = addr(active.row, active.col);
      const prev = sheet.cells[a];
      if (editing.text.length > LIMITS.cellChars) {
        setNotice(tx("agents:office.sheetEditor.cellTooLong", "A cell can hold up to {{max}} characters.", { max: LIMITS.cellChars.toLocaleString("en-US") }));
        return;
      }
      const next = parseInput(editing.text, prev);
      if (!prev && next && filledCells(spec) >= LIMITS.cells) {
        setNotice(tx("agents:office.sheetEditor.tooManyCells", "A sheet can hold up to {{max}} filled cells.", { max: LIMITS.cells.toLocaleString("en-US") }));
        return;
      }
      setEditing(null);
      if (cellInput(prev) !== cellInput(next) || prev?.fmt !== next?.fmt) change((s) => setCell(s, sheetIndex, a, next));
      if (dr || dc) {
        const row = Math.min(rowCount - 1, Math.max(0, active.row + dr));
        const col = Math.min(colCount - 1, Math.max(0, active.col + dc));
        select({ row, col }, one(row, col));
      }
    },
    [editing, sheet, active, spec, sheetIndex, change, rowCount, colCount, select],
  );

  const cancel = useCallback(() => setEditing(null), []);

  const clearSelection = useCallback(() => change((s) => clearRange(s, sheetIndex, sel)), [change, sheetIndex, sel]);

  const selectColumn = useCallback(
    (col) => {
      setEditing(null);
      setActive({ row: 0, col });
      setSel({ r0: 0, r1: Math.max(0, used.rows - 1), c0: col, c1: col });
    },
    [used.rows],
  );

  // ------------------------------------------------------------ save
  async function save({ base } = {}) {
    if (!spec || saving) return;
    if (editing) commit();
    const problem = specProblem(spec);
    if (problem) return setNotice(problem);
    setSaving(true);
    setNotice(null);
    try {
      const saved = await api.saveSheet(id, spec, base ?? baseVersion);
      writeDraft(id, null, storage);
      const newId = saved?.document_id || id;
      if (newId !== id) writeDraft(newId, null, storage);
      setDoc(saved);
      setId(newId);
      setBaseVersion(Number(saved?.version) || (base ?? baseVersion) + 1);
      if (saved?.computed && typeof saved.computed === "object") setComputed(saved.computed);
      setDirty(false);
      setRestored(false);
      setConflict(null);
      setNotice(Number.isInteger(Number(saved?.version)) ? tx("agents:office.sheetEditor.savedAsVersion", "Saved as version {{version}}.", { version: saved.version }) : tx("agents:office.sheetEditor.savedDot", "Saved."));
      if (newId !== initialId) onNavigate?.(newId);
    } catch (err) {
      if (err?.status === 409) setConflict({ latest: Number(err.body?.latest_version) || null });
      else setNotice(err?.message || tx("agents:office.sheetEditor.saveFailed", "The sheet didn't save. Try again."));
    } finally {
      setSaving(false);
    }
  }

  async function openNewest() {
    writeDraft(id, null, storage);
    let target = id;
    try {
      const versions = await api.versions(id);
      const newest = [...versions].sort((a, b) => b.version - a.version)[0];
      if (newest?.id) target = newest.id;
    } catch {
      /* reload this one */
    }
    await load(target, { useDraft: false });
    if (target !== initialId) onNavigate?.(target);
  }

  function discardDraft() {
    writeDraft(id, null, storage);
    load(id, { useDraft: false });
  }

  async function downloadFile(format) {
    setDownloading(format);
    setNotice(null);
    try {
      const fresh = await api.getSheet(id).catch(() => doc);
      const file = (fresh?.files || doc?.files || []).find((f) => f.format === format);
      const url = safeHttpUrl(file?.url);
      if (!url || !download(url, downloadName(spec?.title || doc?.title || "sheet", format))) setNotice(tx("agents:office.sheetEditor.fileUnavailable", "This file isn't available right now. Try again in a moment."));
    } finally {
      setDownloading(null);
    }
  }

  // ------------------------------------------------------------ render
  if (loadError) {
    return (
      <div className="py-16 text-center" data-testid="sheet-load-error">
        <p className="text-sm text-muted">{loadError}</p>
        <button type="button" className={`${BUTTON.secondary} mt-3`} onClick={() => load(id)}>
          {t("office.sheetEditor.tryAgain", "Try again")}
        </button>
      </div>
    );
  }
  if (!spec || !sheet) return <p className="py-16 text-center text-sm text-faint">{t("office.sheetEditor.opening", "Opening the sheet…")}</p>;

  const activeAddr = addr(active.row, active.col);
  const activeCell = sheet.cells[activeAddr];
  const selFmt = activeCell?.fmt || "general";
  const files = (doc?.files || []).filter((f) => FILE_LABEL[f.format]);
  const frozen = isFrozen(sheet);

  return (
    <div className="flex flex-col gap-2" data-testid="sheet-editor" data-dirty={dirty ? "1" : "0"}>
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="min-w-0 flex-1 truncate font-display text-xl font-medium text-ink" data-testid="sheet-editor-title">
          {spec.title}
        </h2>
        <StatusBadge data-testid="sheet-version">{`v${baseVersion}`}</StatusBadge>
        <span className="text-xs text-faint" role="status" data-testid="sheet-status">
          {saving ? t("office.sheetEditor.saving", "Saving…") : dirty ? (computeState === "working" ? t("office.sheetEditor.updatingResults", "Updating results…") : t("office.sheetEditor.unsaved", "Unsaved changes")) : t("office.sheetEditor.saved", "Saved")}
        </span>
        <button type="button" className={BUTTON.primary} onClick={() => save()} disabled={!dirty || saving} data-testid="sheet-save">
          {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <Save className="h-3.5 w-3.5" aria-hidden />} {t("office.sheetEditor.save", "Save")}
        </button>
        {files.map((f) => (
          <button key={f.format} type="button" className={BUTTON.secondary} onClick={() => downloadFile(f.format)} disabled={downloading !== null} data-format={f.format} title={dirty ? t("office.sheetEditor.downloadsSaved", "Downloads the last saved version") : undefined}>
            {downloading === f.format ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <Download className="h-3.5 w-3.5" aria-hidden />} {FILE_LABEL[f.format]}
          </button>
        ))}
      </div>

      {restored ? (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-line bg-raised px-3 py-2 text-xs text-muted" data-testid="sheet-draft-restored">
          {t("office.sheetEditor.draftRestored", "Your unsaved changes from before are back.")}
          <button type="button" className={BUTTON.ghost} onClick={discardDraft}>
            {t("office.sheetEditor.discardDraft", "Discard them")}
          </button>
        </div>
      ) : null}
      {conflict ? (
        <div role="alert" className="flex flex-wrap items-center gap-2 rounded-xl border border-danger px-3 py-2 text-xs text-ink" data-testid="sheet-conflict">
          <span className="flex-1">{conflict.latest ? t("office.sheetEditor.conflictVersion", "This sheet was changed since you opened it (it is now at version {{version}}).", { version: conflict.latest }) : t("office.sheetEditor.conflict", "This sheet was changed since you opened it.")}</span>
          <button type="button" className={BUTTON.secondary} onClick={openNewest} data-testid="sheet-open-newest">
            {t("office.sheetEditor.openNewest", "Open the newest version")}
          </button>
          {conflict.latest ? (
            <button type="button" className={BUTTON.secondary} onClick={() => save({ base: conflict.latest })} data-testid="sheet-save-anyway">
              {t("office.sheetEditor.saveAnyway", "Save mine as the newest version")}
            </button>
          ) : null}
        </div>
      ) : null}
      {notice ? (
        <p role="status" className="text-xs text-muted" data-testid="sheet-notice">
          {notice}
        </p>
      ) : null}
      {computeState === "failed" || computeState === "busy" ? (
        <p role="status" className="text-xs text-muted" data-testid="sheet-compute-failed">
          {computeState === "busy" ? t("office.sheetEditor.computeBusy", "Results will update in a moment.") : t("office.sheetEditor.computeFailed", "Results couldn't be updated. They will update when you save.")}
        </p>
      ) : null}

      <div className="flex flex-wrap items-center gap-1.5" role="toolbar" aria-label={t("office.sheetEditor.tools", "Sheet tools")}>
        <label className="flex items-center gap-1 text-xs text-muted">
          {t("office.sheetEditor.formatLabel", "Format")}
          <select
            className={`${INPUT} w-auto py-1 text-xs`}
            value={FORMATS.includes(selFmt) ? selFmt : "general"}
            onChange={(e) => {
              const fmt = e.target.value;
              if ((sel.r1 - sel.r0 + 1) * (sel.c1 - sel.c0 + 1) > MAX_FORMAT_CELLS) return setNotice(t("office.sheetEditor.tooManyToFormat", "Pick fewer cells to format at once."));
              change((s) => setFormat(s, sheetIndex, sel, fmt));
              return undefined;
            }}
            data-testid="sheet-format"
          >
            {FORMATS.map((f) => (
              <option key={f} value={f}>
                {formatName(t, f)}
              </option>
            ))}
          </select>
        </label>
        <button type="button" className={BUTTON.secondary} onClick={() => sortBy("asc")} data-testid="sheet-sort-asc" title={t("office.sheetEditor.sortAscTitle", "Sort by column {{col}}, smallest first", { col: addr(0, active.col).replace(/\d+$/, "") })}>
          <ArrowDownAZ className="h-3.5 w-3.5" aria-hidden /> {t("office.sheetEditor.sortAsc", "Sort A–Z")}
        </button>
        <button type="button" className={BUTTON.secondary} onClick={() => sortBy("desc")} data-testid="sheet-sort-desc" title={t("office.sheetEditor.sortDescTitle", "Largest first")}>
          <ArrowUpZA className="h-3.5 w-3.5" aria-hidden /> {t("office.sheetEditor.sortDesc", "Sort Z–A")}
        </button>
        <button type="button" className={BUTTON.secondary} aria-pressed={frozen} onClick={() => change((s) => setFreeze(s, sheetIndex, !frozen))} data-testid="sheet-freeze">
          <Snowflake className="h-3.5 w-3.5" aria-hidden /> {frozen ? t("office.sheetEditor.unfreeze", "Unfreeze first row") : t("office.sheetEditor.freeze", "Freeze first row")}
        </button>
      </div>

      <div className="flex items-center gap-2 rounded-lg border border-line bg-raised px-2 py-1">
        <span className="w-14 shrink-0 text-center font-mono text-xs text-muted" data-testid="formula-address">
          {sel.r0 === sel.r1 && sel.c0 === sel.c1 ? activeAddr : rangeText(sel)}
        </span>
        <input
          aria-label={t("office.sheetEditor.cellContents", "Cell contents")}
          data-formula-bar="1"
          data-testid="formula-bar"
          className="min-w-0 flex-1 bg-transparent font-mono text-xs text-ink outline-none"
          value={editing ? editing.text : cellInput(activeCell)}
          placeholder={t("office.sheetEditor.cellPlaceholder", "Type a value, or = for a formula")}
          maxLength={LIMITS.cellChars}
          onFocus={() => {
            if (!editing) setEditing({ from: "bar", text: cellInput(activeCell) });
          }}
          onChange={(e) => setEditing((prev) => ({ from: prev?.from || "bar", text: e.target.value }))}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              commit({ dr: 1 });
            } else if (e.key === "Escape") {
              e.preventDefault();
              cancel();
            }
          }}
          onBlur={() => editing && commit()}
        />
      </div>

      <SheetGrid
        sheet={sheet}
        computed={computed}
        rowCount={rowCount}
        colCount={colCount}
        active={active}
        sel={sel}
        onSelect={select}
        editing={editing}
        onEdit={startEdit}
        onCommit={commit}
        onCancel={cancel}
        onClear={clearSelection}
        onColWidth={(col, w) => change((s) => setColWidth(s, sheetIndex, col, w))}
        onSelectColumn={selectColumn}
        viewHeight={viewHeight}
      />

      <div className="flex flex-wrap items-center gap-1" role="tablist" aria-label={t("office.sheetEditor.tabs", "Tabs")}>
        {spec.sheets.map((s, i) => (
          <button
            key={`${i}:${s.name}`}
            type="button"
            role="tab"
            aria-selected={i === sheetIndex}
            onClick={() => {
              if (editing) commit();
              setSheetIndex(i);
              select({ row: 0, col: 0 }, one(0, 0));
            }}
            className={`rounded-lg px-3 py-1 text-xs ${i === sheetIndex ? "bg-selected font-medium text-ink" : "text-muted hover:text-ink"}`}
          >
            {s.name}
          </button>
        ))}
        <button
          type="button"
          className={BUTTON.ghost}
          disabled={spec.sheets.length >= LIMITS.sheets}
          onClick={() => {
            change(addSheet);
            setSheetIndex(spec.sheets.length);
            select({ row: 0, col: 0 }, one(0, 0));
          }}
          aria-label={t("office.sheetEditor.addATab", "Add a tab")}
          data-testid="sheet-add-tab"
        >
          <Plus className="h-3.5 w-3.5" aria-hidden /> {t("office.sheetEditor.addTab", "Add tab")}
        </button>
      </div>

      <SheetCharts
        spec={spec}
        computed={computed}
        sheetName={sheet.name}
        selectionText={rangeText(sel)}
        onAdd={(chart) => change((s) => addChart(s, chart))}
        onRemove={(chartId) => change((s) => removeChart(s, chartId))}
      />
    </div>
  );
}
