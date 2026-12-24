/**
 * Sheets (R2 O5/O6, plan §3.1): the sheet spec as the grid edits it.
 * ------------------------------------------------------------------
 *   SheetSpec = {title, sheets: [{name, cols?: [{width?, format?}],
 *                cells: {"A1": {v?, f?, fmt?}}, freeze?: {rows}}],
 *                charts?: [{id, sheet, type, range, title?, anchor?}]}
 *   computed  = {<sheet name>: {"A1": value | {error}}}
 *
 * The grid never works a formula out itself: formula cells show what
 * Studio's `/sheets/compute` returned. Everything here is pure (no DOM,
 * no network) and returns new objects, so a spec held in React state is
 * never changed in place.
 *
 * Client + server safe.
 */

import { tx } from "@/lib/i18n/translate";
import { msg } from "@/lib/i18n/msg";
import { lazyText } from "./lazy-text";

export const LIMITS = Object.freeze({ sheets: 20, cells: 50_000, cols: 200, rows: 5_000, cellChars: 2_000, charts: 10 });
export const FORMATS = ["general", "number", "integer", "percent", "currency:USD", "currency:EUR", "currency:GBP", "currency:INR", "date", "datetime", "text"];
export const FORMAT_LABELS = lazyText({
  general: msg("agents:lib.sheets.format.general", "Automatic"),
  number: msg("agents:lib.sheets.format.number", "Number (1,234.56)"),
  integer: msg("agents:lib.sheets.format.integer", "Whole number"),
  percent: msg("agents:lib.sheets.format.percent", "Percent"),
  date: msg("agents:lib.sheets.format.date", "Date"),
  datetime: msg("agents:lib.sheets.format.datetime", "Date and time"),
  text: msg("agents:lib.sheets.format.text", "Plain text"),
});
// Same types as Studio's sheet charts (agenticSheetSpec.js); "bar" is drawn upright like "column".
export const CHART_TYPES = ["bar", "column", "line", "area", "pie", "doughnut", "scatter", "stacked_column", "stacked_bar"];
export const CHART_TYPE_LABELS = lazyText({
  bar: msg("agents:lib.sheets.chartType.bar", "Bars"),
  column: msg("agents:lib.sheets.chartType.column", "Columns"),
  line: msg("agents:lib.sheets.chartType.line", "Line"),
  area: msg("agents:lib.sheets.chartType.area", "Area"),
  pie: msg("agents:lib.sheets.chartType.pie", "Pie"),
  doughnut: msg("agents:lib.sheets.chartType.doughnut", "Doughnut"),
  scatter: msg("agents:lib.sheets.chartType.scatter", "Scatter"),
  stacked_column: msg("agents:lib.sheets.chartType.stackedColumn", "Stacked columns"),
  stacked_bar: msg("agents:lib.sheets.chartType.stackedBar", "Stacked bars"),
});
const WIDGET_TYPE = { column: "bar", stacked_column: "bar", stacked_bar: "bar" };
export const DEFAULT_COL_WIDTH = 100;
export const MIN_COL_WIDTH = 40;
export const MAX_COL_WIDTH = 600;

const CURRENCY_RE = /^currency:([A-Z]{3})$/;
export const isFormat = (fmt) => typeof fmt === "string" && (FORMATS.includes(fmt) || CURRENCY_RE.test(fmt));
export function formatLabel(fmt) {
  const m = CURRENCY_RE.exec(fmt || "");
  return m ? tx("agents:lib.sheets.format.currency", "Currency ({{code}})", { code: m[1] }) : FORMAT_LABELS[fmt] || FORMAT_LABELS.general;
}

// ---------------------------------------------------------------- addresses

/** 0 → "A", 25 → "Z", 26 → "AA". */
export function colName(index) {
  let n = index + 1;
  let s = "";
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

/** "AA" → 26; -1 when not letters. */
export function colIndex(name) {
  if (!/^[A-Z]{1,3}$/.test(name || "")) return -1;
  let n = 0;
  for (const ch of name) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

export const addr = (row, col) => `${colName(col)}${row + 1}`;

/** "B3" → {row: 2, col: 1}; null when it isn't one cell. */
export function parseAddr(a) {
  const m = /^\$?([A-Z]{1,3})\$?([1-9][0-9]{0,6})$/.exec(String(a || "").trim().toUpperCase());
  if (!m) return null;
  const col = colIndex(m[1]);
  return col < 0 ? null : { row: Number(m[2]) - 1, col };
}

/** "A1:C5" (or one cell) → {r0, c0, r1, c1}, ordered; null when invalid. */
export function parseRange(range) {
  const [a, b = a] = String(range || "").split(":");
  const p = parseAddr(a);
  const q = parseAddr(b);
  if (!p || !q) return null;
  return { r0: Math.min(p.row, q.row), c0: Math.min(p.col, q.col), r1: Math.max(p.row, q.row), c1: Math.max(p.col, q.col) };
}

export const rangeText = ({ r0, c0, r1, c1 }) => (r0 === r1 && c0 === c1 ? addr(r0, c0) : `${addr(r0, c0)}:${addr(r1, c1)}`);

/** The rows and columns that hold anything (at least 1×1). */
export function usedSize(sheet) {
  let rows = 0;
  let cols = 0;
  for (const a of Object.keys(sheet?.cells || {})) {
    const p = parseAddr(a);
    if (!p) continue;
    if (p.row + 1 > rows) rows = p.row + 1;
    if (p.col + 1 > cols) cols = p.col + 1;
  }
  return { rows: Math.max(rows, 1), cols: Math.max(cols, 1, (sheet?.cols || []).length) };
}

export const filledCells = (spec) => (spec?.sheets || []).reduce((n, s) => n + Object.keys(s?.cells || {}).length, 0);

// ---------------------------------------------------------------- spec

/** A spec the grid can work on: always at least one sheet, every sheet with cells. */
export function normalizeSpec(spec) {
  const s = spec && typeof spec === "object" ? spec : {};
  const sheets = (Array.isArray(s.sheets) ? s.sheets : [])
    .filter((sh) => sh && typeof sh === "object")
    .slice(0, LIMITS.sheets)
    .map((sh, i) => ({
      ...sh,
      name: typeof sh.name === "string" && sh.name.trim() ? sh.name.slice(0, 31) : `Sheet${i + 1}`,
      cells: sh.cells && typeof sh.cells === "object" && !Array.isArray(sh.cells) ? sh.cells : {},
    }));
  return {
    ...s,
    title: typeof s.title === "string" && s.title.trim() ? s.title : "Untitled sheet",
    sheets: sheets.length ? sheets : [{ name: "Sheet1", cells: {} }],
    charts: Array.isArray(s.charts) ? s.charts.filter((c) => c && typeof c === "object").slice(0, LIMITS.charts) : [],
  };
}

const NUMBER_RE = /^[-+]?(\d{1,3}(,\d{3})+|\d+)?(\.\d+)?([eE][-+]?\d+)?$/;

/**
 * What the user typed → a cell (or null to clear it). "=SUM(A1:A3)" is a
 * formula (stored without "="); "12", "1,200.5" numbers; TRUE/FALSE
 * booleans; anything else text. A leading apostrophe keeps text as text.
 * The cell's number format is kept.
 */
export function parseInput(raw, prev) {
  const text = String(raw ?? "");
  const fmt = prev?.fmt;
  const keep = fmt ? { fmt } : {};
  if (text.trim() === "") return fmt ? { ...keep } : null;
  if (text.startsWith("=") && text.length > 1) return { f: text.slice(1).trim(), ...keep };
  if (text.startsWith("'")) return { v: text.slice(1), ...keep };
  const t = text.trim();
  if (fmt !== "text" && NUMBER_RE.test(t) && /\d/.test(t)) return { v: Number(t.replace(/,/g, "")), ...keep };
  if (fmt !== "text" && /^-?\d+(\.\d+)?%$/.test(t)) return { v: Number(t.slice(0, -1)) / 100, fmt: fmt || "percent" };
  if (/^(true|false)$/i.test(t)) return { v: t.toLowerCase() === "true", ...keep };
  return { v: text, ...keep };
}

/** What the formula bar (and the cell editor) shows for a cell. */
export function cellInput(cell) {
  if (!cell) return "";
  if (typeof cell.f === "string" && cell.f) return `=${cell.f}`;
  if (cell.v === undefined || cell.v === null) return "";
  if (typeof cell.v === "boolean") return cell.v ? "TRUE" : "FALSE";
  return String(cell.v);
}

/** One cell changed on one sheet → a new spec. `cell` null clears it. */
export function setCell(spec, sheetIndex, a, cell) {
  const sheets = spec.sheets.map((sh, i) => {
    if (i !== sheetIndex) return sh;
    const cells = { ...sh.cells };
    if (cell && (cell.f !== undefined || cell.v !== undefined || cell.fmt)) cells[a] = cell;
    else delete cells[a];
    return { ...sh, cells };
  });
  return { ...spec, sheets };
}

/** Clear the values and formulas of a range (number formats stay). */
export function clearRange(spec, sheetIndex, range) {
  const sheets = spec.sheets.map((sh, i) => {
    if (i !== sheetIndex) return sh;
    const cells = {};
    for (const [a, cell] of Object.entries(sh.cells)) {
      const p = parseAddr(a);
      const inside = p && p.row >= range.r0 && p.row <= range.r1 && p.col >= range.c0 && p.col <= range.c1;
      if (!inside) cells[a] = cell;
      else if (cell?.fmt) cells[a] = { fmt: cell.fmt };
    }
    return { ...sh, cells };
  });
  return { ...spec, sheets };
}

/** A number format on every cell of a range (empty cells too, so typing into them keeps it). */
export function setFormat(spec, sheetIndex, range, fmt) {
  const sheets = spec.sheets.map((sh, i) => {
    if (i !== sheetIndex) return sh;
    const cells = { ...sh.cells };
    for (let r = range.r0; r <= range.r1; r += 1) {
      for (let c = range.c0; c <= range.c1; c += 1) {
        const a = addr(r, c);
        const { fmt: _old, ...rest } = cells[a] || {};
        if (fmt && fmt !== "general") cells[a] = { ...rest, fmt };
        else if (rest.v !== undefined || rest.f !== undefined) cells[a] = rest;
        else delete cells[a];
      }
    }
    return { ...sh, cells };
  });
  return { ...spec, sheets };
}

/*
 * Column widths in the spec are Excel's: characters (1–255), as Studio
 * checks them, the agent writes them and XLSX stores them. The grid works
 * in pixels; these convert at the edges (Excel's rule of thumb: 7 px a
 * character plus 5 px of padding).
 */
const PX_PER_CHAR = 7;
const PAD_PX = 5;
export const charsToPx = (chars) => Math.round(chars * PX_PER_CHAR + PAD_PX);
export const pxToChars = (px) => Math.min(255, Math.max(1, Math.round(((px - PAD_PX) / PX_PER_CHAR) * 10) / 10));

/** Sets a column's width from pixels (what the grid drags); stored as characters. */
export function setColWidth(spec, sheetIndex, col, width) {
  const px = Math.round(Math.min(MAX_COL_WIDTH, Math.max(MIN_COL_WIDTH, Number(width) || DEFAULT_COL_WIDTH)));
  const w = pxToChars(px);
  const sheets = spec.sheets.map((sh, i) => {
    if (i !== sheetIndex) return sh;
    const cols = [...(sh.cols || [])];
    while (cols.length <= col) cols.push({});
    cols[col] = { ...(cols[col] || {}), width: w };
    return { ...sh, cols };
  });
  return { ...spec, sheets };
}

/** A column's width in pixels, for the grid (the spec holds characters). */
export function colWidth(sheet, col) {
  const chars = Number(sheet?.cols?.[col]?.width);
  if (!(chars > 0)) return DEFAULT_COL_WIDTH;
  return Math.min(MAX_COL_WIDTH, Math.max(MIN_COL_WIDTH, charsToPx(chars)));
}

export function setFreeze(spec, sheetIndex, on) {
  const sheets = spec.sheets.map((sh, i) => {
    if (i !== sheetIndex) return sh;
    const { freeze: _f, ...rest } = sh;
    return on ? { ...rest, freeze: { rows: 1 } } : rest;
  });
  return { ...spec, sheets };
}

export const isFrozen = (sheet) => Number(sheet?.freeze?.rows) >= 1;

/** A new empty sheet with a name not yet used ("Sheet2", "Sheet3"…). */
export function addSheet(spec) {
  if (spec.sheets.length >= LIMITS.sheets) return spec;
  const names = new Set(spec.sheets.map((s) => s.name));
  let n = spec.sheets.length + 1;
  while (names.has(`Sheet${n}`)) n += 1;
  return { ...spec, sheets: [...spec.sheets, { name: `Sheet${n}`, cells: {} }] };
}

/** The value a cell shows: Studio's computed result for a formula, the stored value otherwise. */
export function cellValue(cell, computed, sheetName, a) {
  if (!cell) return null;
  if (typeof cell.f === "string" && cell.f) {
    const sheetComputed = computed?.[sheetName];
    if (!sheetComputed || !(a in sheetComputed)) return { pending: true };
    return sheetComputed[a];
  }
  return cell.v ?? null;
}

const isErr = (v) => v && typeof v === "object" && typeof v.error === "string";

/** A computed value or stored value as text, in the cell's number format. */
export function displayValue(value, fmt = "general") {
  if (value === null || value === undefined) return "";
  if (value && typeof value === "object") {
    if (value.pending) return "…";
    if (isErr(value)) return value.error;
    return "";
  }
  if (typeof value === "boolean") return value ? "TRUE" : "FALSE";
  if (fmt === "text") return String(value);
  if (typeof value === "number" && Number.isFinite(value)) {
    const cur = CURRENCY_RE.exec(fmt);
    try {
      if (cur) return new Intl.NumberFormat("en-US", { style: "currency", currency: cur[1] }).format(value);
    } catch {
      /* unknown currency code: fall through to a plain number */
    }
    if (fmt === "number") return value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    if (fmt === "integer") return Math.round(value).toLocaleString("en-US");
    // One decimal, as the downloaded file shows it (Studio writes 0.0%).
    if (fmt === "percent") return `${(value * 100).toLocaleString("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
    if (fmt === "date" || fmt === "datetime") return dateText(excelDate(value), fmt);
    return Number.isInteger(value) ? String(value) : String(Number(value.toPrecision(12)));
  }
  if (typeof value === "string" && (fmt === "date" || fmt === "datetime") && /^\d{4}-\d{2}-\d{2}/.test(value)) return dateText(new Date(value), fmt);
  return String(value);
}

/** A spreadsheet serial day number → a Date (1900 date system, UTC). */
const excelDate = (n) => new Date(Math.round((n - 25569) * 86_400_000));
function dateText(d, fmt) {
  if (!(d instanceof Date) || Number.isNaN(d.getTime())) return "";
  const day = d.toISOString().slice(0, 10);
  return fmt === "datetime" ? `${day} ${d.toISOString().slice(11, 16)}` : day;
}

export const isNumericValue = (v) => typeof v === "number" && Number.isFinite(v);

// A cell reference in a formula: optional sheet prefix, then $A$1 style.
// Not part of a longer name (LOG10( is a function, not column LOG row 10).
const REF_RE = /(^|[^A-Za-z0-9_.$!'])((?:(?:'(?:[^']|'')+'|[A-Za-z_][A-Za-z0-9_.]*)!)?)(\$?)([A-Za-z]{1,3})(\$?)([0-9]{1,7})(?![A-Za-z0-9_(])/g;
const MAX_ROWS_REF = 1_048_576;

function sheetOfPrefix(prefix) {
  if (!prefix) return null;
  const name = prefix.slice(0, -1);
  return name.startsWith("'") ? name.slice(1, -1).replace(/''/g, "'") : name;
}

/**
 * A formula copied `delta` rows down (up when negative): relative row
 * references on this sheet move with it, `$`-fixed rows and references to
 * other sheets stay. A reference pushed above row 1 becomes #REF!. Text in
 * double quotes is left alone.
 */
export function shiftFormulaRows(formula, delta, sheetName) {
  if (!delta || typeof formula !== "string") return formula;
  return formula
    .split(/("(?:[^"]|"")*")/)
    .map((part, i) =>
      i % 2
        ? part
        : part.replace(REF_RE, (m, lead, prefix, cAbs, col, rAbs, row) => {
            const target = sheetOfPrefix(prefix);
            if (target !== null && target.toLowerCase() !== String(sheetName || "").toLowerCase()) return m;
            if (colIndex(col.toUpperCase()) < 0 || rAbs) return m;
            const next = Number(row) + delta;
            if (next < 1 || next > MAX_ROWS_REF) return `${lead}#REF!`;
            return `${lead}${prefix}${cAbs}${col}${rAbs}${next}`;
          }),
    )
    .join("");
}

/**
 * Sort the rows of a sheet by one column (by the values shown), keeping
 * row 1 in place when it is frozen as a header. Whole rows move, and their
 * formulas are adjusted as a spreadsheet does on sort: a row's relative
 * references move with it ("=B3*C3" on row 3 → "=B5*C5" on row 5), while
 * $-fixed ones stay. Total rows at the bottom (any cell with a range
 * formula such as SUM(B2:B6)) stay at the bottom.
 */
/**
 * Row 1 reads as a header (kept in place on sort even when not frozen) when
 * every filled cell in it is plain text, and row 2 has a number or formula
 * under at least one of those labels: "Item | Qty | Price" over data rows.
 */
function looksLikeHeaderRow(sheet, cols) {
  let labels = 0;
  let underLabel = false;
  for (let c = 0; c < cols; c += 1) {
    const head = sheet.cells[addr(0, c)];
    if (!head || (head.v === undefined && !head.f) || head.v === "") continue;
    if (head.f || typeof head.v !== "string") return false;
    labels += 1;
    const below = sheet.cells[addr(1, c)];
    if (below && ((typeof below.f === "string" && below.f) || isNumericValue(below.v))) underLabel = true;
  }
  return labels > 0 && underLabel;
}

/** Sorts and returns only the new spec (see sortSheet). */
export function sortByColumn(spec, sheetIndex, col, dir, computed) {
  return sortSheet(spec, sheetIndex, col, dir, computed).spec;
}

/**
 * Sorts the rows of one tab by a column, and moves each row's computed
 * results with it, so the grid shows the right numbers before Studio
 * recomputes. Returns {spec, computed}; both are the same objects as given
 * when nothing moved.
 */
export function sortSheet(spec, sheetIndex, col, dir, computed) {
  const sheet = spec.sheets[sheetIndex];
  let { rows, cols } = usedSize(sheet);
  const start = isFrozen(sheet) || looksLikeHeaderRow(sheet, cols) ? 1 : 0;
  const RANGE_RE = /[A-Za-z]{1,3}\$?[0-9]+\s*:\s*\$?[A-Za-z]{1,3}\$?[0-9]+/;
  const isTotal = (r) => {
    for (let c = 0; c < cols; c += 1) {
      const f = sheet.cells[addr(r, c)]?.f;
      if (typeof f === "string" && RANGE_RE.test(f)) return true;
    }
    return false;
  };
  while (rows - 1 > start && isTotal(rows - 1)) rows -= 1;
  const same = { spec, computed };
  if (rows - start < 2) return same;
  const byRow = [];
  for (let r = start; r < rows; r += 1) byRow.push(r);
  const keyOf = (r) => {
    const a = addr(r, col);
    const v = cellValue(sheet.cells[a], computed, sheet.name, a);
    return v && typeof v === "object" ? null : v;
  };
  const keys = new Map(byRow.map((r) => [r, keyOf(r)]));
  const sign = dir === "desc" ? -1 : 1;
  const order = [...byRow].sort((x, y) => {
    const a = keys.get(x);
    const b = keys.get(y);
    // Empty cells always last, whichever way.
    if (a === null || a === undefined || a === "") return b === null || b === undefined || b === "" ? x - y : 1;
    if (b === null || b === undefined || b === "") return -1;
    if (isNumericValue(a) && isNumericValue(b)) return sign * (a - b) || x - y;
    if (isNumericValue(a) !== isNumericValue(b)) return isNumericValue(a) ? -1 : 1;
    return sign * String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: "base" }) || x - y;
  });
  if (order.every((r, i) => r === byRow[i])) return same;
  const cells = {};
  const rowCells = new Map(); // row -> [[col, cell]]
  for (const [a, cell] of Object.entries(sheet.cells)) {
    const p = parseAddr(a);
    if (!p) continue;
    if (p.row < start || p.row >= rows) cells[a] = cell;
    else {
      if (!rowCells.has(p.row)) rowCells.set(p.row, []);
      rowCells.get(p.row).push([p.col, cell]);
    }
  }
  const oldValues = computed?.[sheet.name];
  const values = {};
  if (oldValues && typeof oldValues === "object") {
    for (const [a, v] of Object.entries(oldValues)) {
      const p = parseAddr(a);
      if (!p || p.row < start || p.row >= rows) values[a] = v;
    }
  }
  order.forEach((fromRow, i) => {
    const delta = start + i - fromRow;
    for (const [c, cell] of rowCells.get(fromRow) || []) {
      const to = addr(start + i, c);
      cells[to] = delta && typeof cell?.f === "string" ? { ...cell, f: shiftFormulaRows(cell.f, delta, sheet.name) } : cell;
      const from = addr(fromRow, c);
      if (oldValues && from in oldValues) values[to] = oldValues[from];
    }
  });
  return {
    spec: { ...spec, sheets: spec.sheets.map((sh, i) => (i === sheetIndex ? { ...sh, cells } : sh)) },
    computed: oldValues ? { ...computed, [sheet.name]: values } : computed,
  };
}

// ---------------------------------------------------------------- charts

let chartSeq = 0;
export function addChart(spec, { sheet, type, range, title }) {
  if ((spec.charts || []).length >= LIMITS.charts) return spec;
  chartSeq += 1;
  const id = `ch_${Date.now().toString(36)}${chartSeq}`;
  const chart = { id, sheet, type: CHART_TYPES.includes(type) ? type : "bar", range, ...(title ? { title: String(title).slice(0, 120) } : {}) };
  return { ...spec, charts: [...(spec.charts || []), chart] };
}

export const removeChart = (spec, id) => ({ ...spec, charts: (spec.charts || []).filter((c) => c.id !== id) });

/**
 * A chart → the chart widget's data ({type, title, series:[{name, data:[{x,
 * y}]}], stacked?, horizontal?}), read the way Studio reads it for the XLSX
 * (agenticSheetCharts.js): `categories` + `series` (each a row or column
 * range), or one `range` whose first column holds the labels and first row
 * the series names; a range wider than tall has the series in its rows.
 * Values come from Studio's computed results, never worked out here.
 */
export function chartData(chart, spec, computed) {
  const sheet = (spec?.sheets || []).find((s) => s.name === chart?.sheet);
  if (!sheet) return null;
  const val = (r, c) => {
    const a = addr(r, c);
    const v = cellValue(sheet.cells[a], computed, sheet.name, a);
    return v && typeof v === "object" ? null : v;
  };
  const textAt = (r, c) => {
    const v = val(r, c);
    return v === null || v === undefined ? "" : String(v);
  };
  const series = Array.isArray(chart?.series) && chart.series.length ? fromSeries(chart, val, textAt) : fromRange(chart, val, textAt);
  if (!series || !series.some((s) => s.data.length)) return null;
  const type = chart.type || "bar";
  return {
    type: WIDGET_TYPE[type] || type,
    ...(chart.title ? { title: chart.title } : {}),
    series,
    ...(type.startsWith("stacked") ? { stacked: true } : {}),
    ...(type === "stacked_bar" ? { horizontal: true } : {}),
  };
}

/** The cells of a straight range in order (a row left→right, a column top→bottom), or null. */
function lineCells(text) {
  const r = parseRange(text);
  if (!r || (r.r0 !== r.r1 && r.c0 !== r.c1)) return null;
  const out = [];
  for (let row = r.r0; row <= r.r1; row += 1) for (let col = r.c0; col <= r.c1 && out.length < 500; col += 1) out.push([row, col]);
  return out;
}

function fromSeries(chart, val, textAt) {
  const cats = chart.categories ? lineCells(chart.categories) : null;
  return chart.series.map((ser, i) => {
    const cells = lineCells(ser?.values) || [];
    const data = [];
    cells.forEach(([r, c], k) => {
      const y = val(r, c);
      if (!isNumericValue(y)) return;
      const label = cats?.[k] ? textAt(...cats[k]) : String(k + 1);
      if (chart.type === "scatter") {
        const x = cats?.[k] ? val(...cats[k]) : k + 1;
        if (isNumericValue(x)) data.push({ x, y });
        return;
      }
      data.push({ x: label, y });
    });
    return { name: ser?.name || labelBefore(ser?.values, val) || tx("agents:lib.sheets.seriesN", "Series {{number}}", { number: i + 1 }), data };
  });
}

/** The nearest text cell before a straight range (left of a row, above a column): the series name Studio's XLSX uses. */
function labelBefore(text, val) {
  const r = parseRange(text);
  if (!r) return "";
  const across = r.r0 === r.r1;
  for (let k = 1; k <= 3; k += 1) {
    const row = across ? r.r0 : r.r0 - k;
    const col = across ? r.c0 - k : r.c0;
    if (row < 0 || col < 0) break;
    const v = val(row, col);
    if (typeof v === "string" && v.trim()) return v.trim();
  }
  return "";
}

function fromRange(chart, val, textAt) {
  const range = parseRange(chart?.range);
  if (!range) return null;
  const width = range.c1 - range.c0 + 1;
  const height = range.r1 - range.r0 + 1;
  // Months across and line items down: each row is a series.
  const rows = width > height && height > 1;
  const at = (s, p) => (rows ? [range.r0 + s, range.c0 + p] : [range.r0 + p, range.c0 + s]);
  const nSeries = rows ? height : width;
  const nPoints = rows ? width : height;
  const labels = nSeries > 1;
  const header = nPoints > 1 && [...Array(nSeries).keys()].slice(labels ? 1 : 0).some((k) => typeof val(...at(k, 0)) === "string");
  const p0 = header ? 1 : 0;
  const series = [];
  for (let k = labels ? 1 : 0; k < nSeries && series.length < 8; k += 1) {
    const data = [];
    for (let p = p0; p < Math.min(nPoints, p0 + 500); p += 1) {
      const y = val(...at(k, p));
      if (!isNumericValue(y)) continue;
      if (chart.type === "scatter") {
        // A scatter places points by number on both axes: the label column
        // (or the position for one column). A text x can't be placed.
        const x = labels ? val(...at(0, p)) : p - p0 + 1;
        if (isNumericValue(x)) data.push({ x, y });
        continue;
      }
      data.push({ x: labels ? textAt(...at(0, p)) : String(p - p0 + 1), y });
    }
    const [hr, hc] = at(k, 0);
    series.push({ name: (header && textAt(hr, hc)) || (rows ? tx("agents:lib.sheets.rowN", "Row {{number}}", { number: hr + 1 }) : colName(hc)), data });
  }
  return series;
}

// ---------------------------------------------------------------- checks

/** A plain-words problem with a spec, or null when it is within the limits (§3.1). */
export function specProblem(spec) {
  if (!spec?.sheets?.length) return "A sheet needs at least one tab.";
  if (spec.sheets.length > LIMITS.sheets) return `A sheet can have up to ${LIMITS.sheets} tabs.`;
  if (filledCells(spec) > LIMITS.cells) return `A sheet can hold up to ${LIMITS.cells.toLocaleString("en-US")} filled cells.`;
  for (const sh of spec.sheets) {
    for (const [a, cell] of Object.entries(sh.cells)) {
      const p = parseAddr(a);
      if (!p) continue;
      if (p.row >= LIMITS.rows) return `A tab can have up to ${LIMITS.rows.toLocaleString("en-US")} rows.`;
      if (p.col >= LIMITS.cols) return `A tab can have up to ${LIMITS.cols} columns.`;
      if (cellInput(cell).length > LIMITS.cellChars) return `A cell can hold up to ${LIMITS.cellChars.toLocaleString("en-US")} characters.`;
    }
  }
  if ((spec.charts || []).length > LIMITS.charts) return `A sheet can have up to ${LIMITS.charts} charts.`;
  return null;
}

/** The first rows of the first sheet as text, for the chat card (from computed results). */
export function previewRows(spec, computed, { rows = 5, cols = 6 } = {}) {
  const sheet = spec?.sheets?.[0];
  if (!sheet?.cells) return [];
  const size = usedSize(sheet);
  const out = [];
  for (let r = 0; r < Math.min(rows, size.rows); r += 1) {
    const line = [];
    for (let c = 0; c < Math.min(cols, size.cols); c += 1) {
      const a = addr(r, c);
      const cell = sheet.cells[a];
      line.push(displayValue(cellValue(cell, computed, sheet.name, a), cell?.fmt));
    }
    out.push(line);
  }
  return out.filter((l) => l.some(Boolean));
}

// ---------------------------------------------------------------- drafts

const DRAFT_KEY = (id) => `agentic-v2:sheet-draft:${id}`;

/** The unsaved edits of one sheet on this browser: {base_version, spec, at} | null. */
export function readDraft(id, storage = globalThis.localStorage) {
  try {
    const raw = storage?.getItem(DRAFT_KEY(id));
    const d = raw ? JSON.parse(raw) : null;
    return d && d.spec && Number.isInteger(d.base_version) ? d : null;
  } catch {
    return null;
  }
}

export function writeDraft(id, draft, storage = globalThis.localStorage) {
  try {
    if (draft) storage?.setItem(DRAFT_KEY(id), JSON.stringify({ ...draft, at: Date.now() }));
    else storage?.removeItem(DRAFT_KEY(id));
    return true;
  } catch {
    return false; // storage full or blocked: the edits are still on screen
  }
}
