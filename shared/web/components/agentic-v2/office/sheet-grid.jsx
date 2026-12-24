"use client";

/**
 * The Sheets grid (R2 O6): column letters, row numbers, cells.
 * ------------------------------------------------------------------
 * Rows are virtualised: only the rows in view (plus a few) are in the DOM,
 * so a 5,000-row tab scrolls like a 50-row one. Columns are all drawn (at
 * most 200). Row 1 stays on top while scrolling when the tab freezes it.
 *
 * It shows values; it works nothing out. A formula cell shows Studio's
 * computed result (or "…" until it arrives). Editing is lifted to the
 * editor: `editing` is {text} while a cell is being typed into, and the
 * same text shows in the formula bar.
 *
 * Keys: arrows move (Shift extends), Enter / F2 edit, typing replaces,
 * Enter / Tab commit and move, Escape cancels, Delete clears.
 */

import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { addr, cellValue, colName, colWidth, displayValue, isFrozen, isNumericValue } from "@/lib/agentic-v2/sheets";

export const ROW_H = 26;
export const HEADER_H = 26;
export const ROW_NUM_W = 48;
const OVERSCAN = 8;
const FALLBACK_VIEW_H = 560;

const Cell = memo(function Cell({ text, width, numeric, error, selected, active, onDown, onEnter, onDouble, row, col }) {
  return (
    <div
      role="gridcell"
      aria-selected={selected || undefined}
      data-cell={addr(row, col)}
      onMouseDown={(e) => onDown(e, row, col)}
      onMouseEnter={() => onEnter(row, col)}
      onDoubleClick={() => onDouble(row, col)}
      style={{ width, minWidth: width, height: ROW_H }}
      className={`shrink-0 truncate border-b border-r border-line px-1.5 text-xs leading-[25px] ${numeric ? "text-right tabular-nums" : ""} ${error ? "text-danger" : "text-ink"} ${
        active ? "outline outline-2 -outline-offset-2 outline-accent" : ""
      } ${selected ? "bg-accent/10" : ""}`}
    >
      {text}
    </div>
  );
});

/**
 * One row. Memoised on what concerns THIS row only (`activeCol` is -1 and
 * `sel` null for rows the selection doesn't touch, `editor` only on the
 * row being edited), so typing into a cell re-renders one row, not all.
 */
const GridRow = memo(function GridRow({ sheet, computed, row, widths, sel, activeCol, handlers, editor, sticky }) {
  const cells = [];
  const multi = sel && !(sel.r0 === sel.r1 && sel.c0 === sel.c1);
  for (let c = 0; c < widths.length; c += 1) {
    const a = addr(row, c);
    const isActive = activeCol === c;
    if (isActive && editor) {
      cells.push(
        <div key={c} style={{ width: widths[c], minWidth: widths[c], height: ROW_H }} className="shrink-0 border-b border-r border-line">
          {editor}
        </div>,
      );
      continue;
    }
    const cell = sheet.cells[a];
    const value = cellValue(cell, computed, sheet.name, a);
    const fmt = cell?.fmt || sheet.cols?.[c]?.format || "general";
    cells.push(
      <Cell
        key={c}
        row={row}
        col={c}
        text={displayValue(value, fmt)}
        width={widths[c]}
        numeric={isNumericValue(value)}
        error={Boolean(value && typeof value === "object" && value.error)}
        selected={Boolean(multi && c >= sel.c0 && c <= sel.c1)}
        active={isActive}
        onDown={handlers.down}
        onEnter={handlers.enter}
        onDouble={handlers.double}
      />,
    );
  }
  return (
    <div role="row" aria-rowindex={row + 1} data-row={row} className={`flex ${sticky ? "sticky z-10 bg-raised" : ""}`} style={sticky ? { top: HEADER_H } : undefined}>
      <div style={{ width: ROW_NUM_W, minWidth: ROW_NUM_W, height: ROW_H }} className="sticky left-0 z-[5] shrink-0 border-b border-r border-line bg-canvas text-center text-[11px] leading-[25px] text-faint">
        {row + 1}
      </div>
      {cells}
    </div>
  );
});

/**
 * @param {object} p
 * @param {object} p.sheet          the tab ({name, cells, cols, freeze})
 * @param {object} p.computed       Studio's computed values (all tabs)
 * @param {number} p.rowCount
 * @param {number} p.colCount
 * @param {{row:number,col:number}} p.active
 * @param {{r0,c0,r1,c1}} p.sel
 * @param {(active, sel) => void} p.onSelect
 * @param {{text:string}|null} p.editing
 * @param {(text:string|null) => void} p.onEdit        start (text) or change the edit
 * @param {(move:{dr:number,dc:number}) => void} p.onCommit
 * @param {() => void} p.onCancel
 * @param {() => void} p.onClear     clear the selected cells
 * @param {(col:number, width:number) => void} p.onColWidth
 * @param {(col:number) => void} p.onSelectColumn
 */
export function SheetGrid({ sheet, computed, rowCount, colCount, active, sel, onSelect, editing, onEdit, onCommit, onCancel, onClear, onColWidth, onSelectColumn, viewHeight }) {
  const scrollRef = useRef(null);
  const editorRef = useRef(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewH, setViewH] = useState(viewHeight || FALLBACK_VIEW_H);
  const [dragWidth, setDragWidth] = useState(null); // {col, width} while resizing
  const dragging = useRef(false);
  const frozen = isFrozen(sheet);

  const widths = useMemo(() => {
    const w = [];
    for (let c = 0; c < colCount; c += 1) w.push(dragWidth?.col === c ? dragWidth.width : colWidth(sheet, c));
    return w;
  }, [sheet, colCount, dragWidth]);
  const totalW = ROW_NUM_W + widths.reduce((a, b) => a + b, 0);

  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el || viewHeight) return undefined;
    const measure = () => setViewH(el.clientHeight || FALLBACK_VIEW_H);
    measure();
    if (typeof ResizeObserver === "undefined") return undefined;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [viewHeight]);

  // Virtual window: the frozen row is drawn on its own, above the rest.
  const firstBody = frozen ? 1 : 0;
  const start = Math.max(firstBody, Math.floor(scrollTop / ROW_H) - OVERSCAN);
  const end = Math.min(rowCount - 1, Math.ceil((scrollTop + viewH) / ROW_H) + OVERSCAN);

  // Keep the active cell in view after a keyboard move.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const top = active.row * ROW_H;
    const visibleTop = el.scrollTop + (frozen ? ROW_H : 0);
    const visibleBottom = el.scrollTop + (el.clientHeight || viewH) - HEADER_H - ROW_H;
    if (active.row >= firstBody && top < visibleTop) el.scrollTop = Math.max(0, top - (frozen ? ROW_H : 0));
    else if (top > visibleBottom) el.scrollTop = top - (el.clientHeight || viewH) + HEADER_H + 2 * ROW_H;
  }, [active.row, frozen, firstBody, viewH]);

  // Typing in a cell focuses its editor; when that edit ends, the grid
  // takes the keys again. An edit started in the formula bar stays there.
  const editFrom = editing ? editing.from || "cell" : null;
  const prevFrom = useRef(null);
  useEffect(() => {
    if (editFrom === "cell") editorRef.current?.focus();
    else if (!editFrom && prevFrom.current === "cell") scrollRef.current?.focus();
    prevFrom.current = editFrom;
  }, [editFrom]);

  useEffect(() => {
    const up = () => {
      dragging.current = false;
    };
    window.addEventListener("mouseup", up);
    return () => window.removeEventListener("mouseup", up);
  }, []);

  const move = useCallback(
    (dr, dc, extend) => {
      const row = Math.min(rowCount - 1, Math.max(0, (extend ? sel.focus?.row ?? active.row : active.row) + dr));
      const col = Math.min(colCount - 1, Math.max(0, (extend ? sel.focus?.col ?? active.col : active.col) + dc));
      if (extend) onSelect(active, { r0: Math.min(active.row, row), r1: Math.max(active.row, row), c0: Math.min(active.col, col), c1: Math.max(active.col, col), focus: { row, col } });
      else onSelect({ row, col }, { r0: row, r1: row, c0: col, c1: col });
    },
    [active, sel, rowCount, colCount, onSelect],
  );

  // Stable cell handlers (they read the latest selection from a ref), so
  // the memoised rows don't all re-render on every keystroke.
  const live = useRef({ active, editing, onCommit, onSelect, onEdit });
  useLayoutEffect(() => {
    live.current = { active, editing, onCommit, onSelect, onEdit };
  });
  const handlers = useMemo(
    () => ({
      down(e, row, col) {
        if (e.button !== 0) return;
        e.preventDefault();
        const { active: act, editing: ed, onCommit: commit, onSelect: select } = live.current;
        scrollRef.current?.focus();
        if (ed) commit({ dr: 0, dc: 0 });
        if (e.shiftKey) {
          select(act, { r0: Math.min(act.row, row), r1: Math.max(act.row, row), c0: Math.min(act.col, col), c1: Math.max(act.col, col), focus: { row, col } });
        } else {
          dragging.current = true;
          select({ row, col }, { r0: row, r1: row, c0: col, c1: col });
        }
      },
      enter(row, col) {
        if (!dragging.current) return;
        const { active: act, onSelect: select } = live.current;
        select(act, { r0: Math.min(act.row, row), r1: Math.max(act.row, row), c0: Math.min(act.col, col), c1: Math.max(act.col, col), focus: { row, col } });
      },
      double(row, col) {
        live.current.onEdit(null, { row, col });
      },
    }),
    [],
  );

  function onKeyDown(e) {
    if (editing) return; // the cell editor handles its own keys
    const k = e.key;
    if (k === "ArrowDown" || k === "ArrowUp" || k === "ArrowLeft" || k === "ArrowRight") {
      e.preventDefault();
      move(k === "ArrowDown" ? 1 : k === "ArrowUp" ? -1 : 0, k === "ArrowRight" ? 1 : k === "ArrowLeft" ? -1 : 0, e.shiftKey);
    } else if (k === "Enter" || k === "F2") {
      e.preventDefault();
      onEdit(null);
    } else if (k === "Tab") {
      e.preventDefault();
      move(0, e.shiftKey ? -1 : 1, false);
    } else if (k === "Delete" || k === "Backspace") {
      e.preventDefault();
      onClear();
    } else if (k.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      onEdit(k);
    }
  }

  function onEditorKey(e) {
    if (e.key === "Enter") {
      e.preventDefault();
      onCommit({ dr: e.shiftKey ? -1 : 1, dc: 0 });
    } else if (e.key === "Tab") {
      e.preventDefault();
      onCommit({ dr: 0, dc: e.shiftKey ? -1 : 1 });
    } else if (e.key === "Escape") {
      e.preventDefault();
      onCancel();
    }
  }

  function startResize(e, col) {
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const startW = colWidth(sheet, col);
    let width = startW;
    const onMove = (ev) => {
      width = Math.max(40, Math.min(600, startW + ev.clientX - startX));
      setDragWidth({ col, width });
    };
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      setDragWidth(null);
      if (width !== startW) onColWidth(col, width);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  }

  const editor = editing ? (
    <input
      ref={editorRef}
      aria-label={`Edit ${addr(active.row, active.col)}`}
      data-testid="cell-editor"
      value={editing.text}
      onChange={(e) => onEdit(e.target.value, undefined, true)}
      onKeyDown={onEditorKey}
      onBlur={(e) => {
        // Moving to the formula bar keeps the edit; anywhere else commits it.
        if (e.relatedTarget?.dataset?.formulaBar) return;
        onCommit({ dr: 0, dc: 0 });
      }}
      maxLength={2000}
      className="h-full w-full bg-raised px-1.5 text-xs text-ink outline outline-2 -outline-offset-2 outline-accent"
    />
  ) : null;

  const rowEl = (r, sticky = false) => {
    const touched = sel && r >= sel.r0 && r <= sel.r1;
    return (
      <GridRow
        key={r}
        row={r}
        sticky={sticky}
        sheet={sheet}
        computed={computed}
        widths={widths}
        handlers={handlers}
        sel={touched ? sel : null}
        activeCol={active.row === r ? active.col : -1}
        editor={active.row === r ? editor : null}
      />
    );
  };
  const bodyRows = [];
  for (let r = start; r <= end; r += 1) bodyRows.push(rowEl(r));

  return (
    <div
      ref={scrollRef}
      tabIndex={0}
      role="grid"
      aria-label={`${sheet.name} cells`}
      aria-rowcount={rowCount}
      aria-colcount={colCount}
      data-testid="sheet-grid"
      onKeyDown={onKeyDown}
      onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
      className="relative h-[60vh] min-h-[320px] overflow-auto rounded-xl border border-line bg-raised outline-none focus-visible:ring-2 focus-visible:ring-accent"
    >
      <div style={{ width: totalW, height: HEADER_H + rowCount * ROW_H, position: "relative" }}>
        <div role="row" className="sticky top-0 z-20 flex bg-canvas" style={{ height: HEADER_H }}>
          <div style={{ width: ROW_NUM_W, minWidth: ROW_NUM_W }} className="sticky left-0 z-[25] shrink-0 border-b border-r border-line bg-canvas" />
          {widths.map((w, c) => (
            <div key={c} role="columnheader" data-col={colName(c)} style={{ width: w, minWidth: w }} className={`relative shrink-0 select-none border-b border-r border-line text-center text-[11px] leading-[25px] ${active.col === c ? "bg-selected text-ink" : "text-faint"}`}>
              <button type="button" tabIndex={-1} className="h-full w-full" onClick={() => onSelectColumn(c)} aria-label={`Select column ${colName(c)}`}>
                {colName(c)}
              </button>
              <span
                role="separator"
                aria-orientation="vertical"
                aria-label={`Resize column ${colName(c)}`}
                data-resize={colName(c)}
                onMouseDown={(e) => startResize(e, c)}
                onDoubleClick={() => onColWidth(c, 100)}
                className="absolute right-0 top-0 h-full w-1.5 cursor-col-resize hover:bg-accent/40"
              />
            </div>
          ))}
        </div>
        {frozen ? rowEl(0, true) : null}
        <div style={{ position: "absolute", top: HEADER_H + start * ROW_H, left: 0 }}>{bodyRows}</div>
      </div>
    </div>
  );
}
