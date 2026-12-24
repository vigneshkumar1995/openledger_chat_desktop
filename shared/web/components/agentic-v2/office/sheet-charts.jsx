"use client";

/**
 * Charts of one tab (R2 O6): each drawn with the chat's ECharts chart
 * widget from a cell range (labels in the first column, series names in
 * the first row), from Studio's computed values. "Add chart" takes a type,
 * a range (the selection by default) and a title.
 */

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { BarChart3, Plus, Trash2 } from "lucide-react";
import { ChartWidget } from "@/components/chat/widgets/chart-widget";
import { CHART_TYPE_LABELS, CHART_TYPES, LIMITS, chartData, parseRange } from "@/lib/agentic-v2/sheets";
import { BUTTON } from "../cards/card-shell";
import { input as INPUT } from "../modal";

export function SheetCharts({ spec, computed, sheetName, selectionText, onAdd, onRemove }) {
  const { t } = useTranslation("agents");
  const [open, setOpen] = useState(false);
  const [type, setType] = useState("bar");
  const [range, setRange] = useState("");
  const [title, setTitle] = useState("");
  const [problem, setProblem] = useState(null);
  const charts = (spec.charts || []).filter((c) => c.sheet === sheetName);
  const full = (spec.charts || []).length >= LIMITS.charts;

  function start() {
    setRange(selectionText || "");
    setTitle("");
    setProblem(null);
    setOpen(true);
  }

  function add(e) {
    e.preventDefault();
    const r = parseRange(range.toUpperCase());
    if (!r) return setProblem(t("office.charts.badRange", "Type a range like A1:C10."));
    const chart = { sheet: sheetName, type, range: range.trim().toUpperCase(), title: title.trim() };
    if (!chartData(chart, spec, computed)) {
      const scatterNeedsX = type === "scatter" && chartData({ ...chart, type: "bar" }, spec, computed);
      return setProblem(scatterNeedsX ? t("office.charts.scatterNeedsX", "A scatter chart needs numbers in the first column too. Try a bar or line chart.") : t("office.charts.noNumbersInRange", "That range has no numbers to draw yet."));
    }
    onAdd(chart);
    setOpen(false);
  }

  return (
    <section className="mt-4" aria-label={t("office.charts.title", "Charts")} data-testid="sheet-charts">
      <div className="flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-1.5 text-sm font-medium text-ink">
          <BarChart3 className="h-4 w-4 text-accent" aria-hidden /> {t("office.charts.title", "Charts")}
        </h2>
        {!open ? (
          <button type="button" className={BUTTON.secondary} onClick={start} disabled={full} title={full ? t("office.charts.limit", { count: LIMITS.charts, defaultValue_one: "Up to {{count}} chart", defaultValue_other: "Up to {{count}} charts" }) : undefined}>
            <Plus className="h-3.5 w-3.5" aria-hidden /> {t("office.charts.addChart", "Add chart")}
          </button>
        ) : null}
      </div>
      {open ? (
        <form onSubmit={add} className="mt-2 flex flex-wrap items-end gap-2 rounded-xl border border-line bg-raised p-3" data-testid="add-chart-form">
          <label className="flex flex-col gap-1 text-xs text-muted">
            {t("office.charts.type", "Type")}
            <select className={INPUT} value={type} onChange={(e) => setType(e.target.value)} data-testid="chart-type">
              {CHART_TYPES.map((ct) => (
                <option key={ct} value={ct}>
                  {CHART_TYPE_LABELS[ct]}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-xs text-muted">
            {t("office.charts.cells", "Cells")}
            <input className={`${INPUT} w-32`} value={range} onChange={(e) => setRange(e.target.value)} placeholder="A1:C10" data-testid="chart-range" />
          </label>
          <label className="flex min-w-[10rem] flex-1 flex-col gap-1 text-xs text-muted">
            {t("office.charts.titleOptional", "Title (optional)")}
            <input className={INPUT} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} data-testid="chart-title" />
          </label>
          <button type="submit" className={BUTTON.primary}>
            {t("office.charts.add", "Add")}
          </button>
          <button type="button" className={BUTTON.ghost} onClick={() => setOpen(false)}>
            {t("office.common.cancel", "Cancel")}
          </button>
          {problem ? (
            <p role="alert" className="w-full text-xs text-danger">
              {problem}
            </p>
          ) : null}
        </form>
      ) : null}
      {!charts.length && !open ? <p className="mt-1 text-xs text-faint">{t("office.charts.empty", "Select some cells with numbers, then add a chart.")}</p> : null}
      <div className="mt-2 grid gap-3 md:grid-cols-2">
        {charts.map((c) => {
          const data = chartData(c, spec, computed);
          return (
            <div key={c.id} className="min-w-0 rounded-xl border border-line bg-raised" data-chart-id={c.id}>
              <div className="flex items-center justify-between gap-2 px-3 pt-2 text-xs text-muted">
                <span className="truncate">
                  {c.title || CHART_TYPE_LABELS[c.type] || t("office.charts.chart", "Chart")} · {c.range}
                </span>
                <button type="button" className={BUTTON.ghost} onClick={() => onRemove(c.id)} aria-label={t("office.charts.remove", "Remove chart {{name}}", { name: c.title || c.range })}>
                  <Trash2 className="h-3.5 w-3.5" aria-hidden />
                </button>
              </div>
              {data ? <ChartWidget data={data} /> : <p className="px-3 py-6 text-center text-xs text-faint">{t("office.charts.noNumbersIn", "No numbers in {{range}} yet.", { range: c.range })}</p>}
            </div>
          );
        })}
      </div>
    </section>
  );
}
