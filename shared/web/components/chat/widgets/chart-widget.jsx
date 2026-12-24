/**
 * Chart widget — ```chart
 *
 *   { "type": "line" | "bar" | "area" | "pie",
 *     "title": "…", "xLabel": "…",
 *     "series": [{ "name": "Revenue", "data": [{ "x": "Jan", "y": 42 }, …] }] }
 *
 * Drawn by Apache ECharts (via echarts-for-react), which is now the one
 * charting engine in the app — a new chart type reuses this renderer and
 * its theme rather than growing another hand-drawn implementation.
 *
 * ⚠️ THE PALETTE STILL COMES FROM THE TOKENS. ECharts cannot read CSS
 * variables, so lib/chat/widgets/echarts-theme.js resolves them and
 * hands over concrete colours. ECharts' own `dark` theme is deliberately
 * NOT used: it would be a second palette outside the token system.
 *
 * The table view is not decoration: every value a mark or a tooltip
 * shows is also reachable as text, which is what makes a chart usable
 * to a reader who cannot separate two colours. (It was once load-bearing
 * for contrast too — four light-mode colours sat below 3:1 — but the
 * palette itself now clears 3:1 on all eight in both themes.)
 *
 * Colours are assigned in fixed slot order and NEVER cycled — a ninth
 * series folds into nothing, it is dropped, because a generated hue has
 * no separation guarantee.
 */

"use client";

import dynamic from "next/dynamic";

import { useCallback, useMemo, useRef, useState } from "react";
import { Check, Download, Table2 } from "lucide-react";
import { num, text } from "@/lib/chat/widgets/parse";
import { useTheme } from "@/lib/theme";
import { WidgetFrame, WidgetToggle } from "./widget-frame";
import { useTranslation } from "react-i18next";
import { buildChartOption } from "@/lib/chat/widgets/echarts-option";
import { downloadChartImage } from "@/lib/chat/widgets/chart-export";
import { axisLabelsFor } from "@/lib/chat/widgets/axis-labels";
import { baseOption, resolveChartTheme } from "@/lib/chat/widgets/echarts-theme";

/**
 * ⚠️ DYNAMIC, ssr:false. ECharts touches `window` on import, and at ~199
 * KB gzipped it has no business in the bundle of a reader who never sees
 * a chart. (Measured: the same registration through a namespace import
 * instead of named ones cost 782 KB — see echart.jsx.)
 */
const EChart = dynamic(() => import("./echart").then((m) => m.EChart), {
  ssr: false,
  loading: () => <div className="h-[280px]" />,
});

/** Fixed order. Slot 9 does not exist by design. */
const MAX_SERIES = 8;
const fmt = (n) =>
  Math.abs(n) >= 1000 ? n.toLocaleString(undefined, { maximumFractionDigits: 1 }) : String(n);

/** The x categories, in first-seen order across every series. */
function categoriesOf(series) {
  const seen = [];
  for (const s of series) {
    for (const p of s.data) {
      const label = text(p?.x ?? p?.label ?? "", 40);
      if (!seen.includes(label)) seen.push(label);
    }
  }
  return seen;
}

function valueAt(serie, category) {
  const point = serie.data.find((p) => text(p?.x ?? p?.label ?? "", 40) === category);
  return point ? num(point.y ?? point.value) : null;
}

/**
 * A node payload flattened for the table view.
 *
 * ⚠️ THE TABLE IS NOT OPTIONAL FOR THESE EITHER. It is the relief that
 * keeps the light palette compliant (see globals.css), and a treemap or
 * a sankey has no rows and columns to fall back on — so the hierarchy is
 * flattened to a PATH and the links to source → target. That is the
 * honest text form: every value the diagram encodes, readable in order.
 */
function flattenNodes(nodes, prefix = "", depth = 0, out = []) {
  if (!Array.isArray(nodes) || depth > 6) return out;
  for (const n of nodes.slice(0, 60)) {
    const name = text(n?.name ?? n?.label, 60);
    if (!name) continue;
    const path = prefix ? `${prefix} › ${name}` : name;
    if (Array.isArray(n?.children) && n.children.length) {
      flattenNodes(n.children, path, depth + 1, out);
    } else {
      out.push([path, num(n?.value)]);
    }
  }
  return out;
}

export function ChartWidget({ data }) {
  const { t } = useTranslation("chat");
  const [asTable, setAsTable] = useState(false);

  // Node families carry `nodes`/`links` instead of point series, so the
  // category/matrix maths below has nothing to work on.
  const nodeRows = useMemo(() => {
    if (Array.isArray(data.links) && Array.isArray(data.nodes)) {
      return data.links
        .slice(0, 200)
        .map((l) => [`${text(l?.source, 40)} → ${text(l?.target, 40)}`, num(l?.value)])
        .filter(([label]) => label.trim() !== "→");
    }
    if (Array.isArray(data.nodes)) return flattenNodes(data.nodes);
    return null;
  }, [data.nodes, data.links]);

  /**
   * `?? []` is load-bearing: a node family (treemap, sankey, …) has
   * `nodes`/`links` and NO `series` at all, so every derivation below
   * has to survive its absence rather than throw on `.slice`.
   */
  /**
   * ⚠️ CANDLESTICK AND BOXPLOT CARRY NAMED FIELDS, NOT A `y`.
   *
   * The ordinary table reads `point.y`, so for these it printed a column
   * of dashes — a relief that exposes nothing, which is worse than no
   * relief at all because it still LOOKS compliant. They get their own
   * columns, one per field the chart actually draws.
   */
  const fieldRows = useMemo(() => {
    const spec =
      data.type === "candlestick"
        ? ["open", "high", "low", "close"]
        : data.type === "boxplot"
          ? ["min", "q1", "median", "q3", "max"]
          : null;
    if (!spec) return null;
    const points = (Array.isArray(data.series) ? data.series[0]?.data : null) || [];
    return {
      head: ["", ...spec.map((k) => k.toUpperCase())],
      rows: points
        .slice(0, 200)
        .map((p) => [text(p?.x ?? p?.date ?? p?.label, 40), ...spec.map((k) => num(p?.[k]))])
        .filter((r) => r[0]),
    };
  }, [data.type, data.series]);

  const series = useMemo(
    () =>
      (Array.isArray(data.series) ? data.series : [])
        .slice(0, MAX_SERIES)
        .map((s, i) => ({
          name: text(s?.name || `Series ${i + 1}`, 60),
          data: Array.isArray(s?.data) ? s.data.filter(Boolean) : [],
        })),
    [data.series],
  );
  const dropped = Math.max(0, (data.series?.length ?? 0) - series.length);

  const categories = useMemo(() => categoriesOf(series), [series]);
  const matrix = useMemo(
    () => series.map((s) => categories.map((c) => valueAt(s, c))),
    [series, categories],
  );

  /**
   * Rebuilt only when the data changes — NOT per render. EChart re-runs
   * this itself when the theme flips, so a streaming answer does not
   * rebuild the option on every unrelated re-render.
   */
  const buildOption = useCallback(
    (theme) =>
      buildChartOption(
        {
          type: data.type,
          title: data.title,
          categories,
          names: series.map((s) => s.name),
          rows: matrix,
          // The raw series carry what the matrix cannot: a scatter's
          // x/y pairs, and the per-series `type` and `axis` that make a
          // combo or atwo-axis chart one chart.
          series,
          // Node families carry these instead of point series; without
          // them the builder receives an empty payload and draws
          // nothing at all.
          nodes: data.nodes,
          links: data.links,
          stacked: data.stacked,
          horizontal: data.horizontal,
          min: data.min,
          max: data.max,
        },
        theme,
      ),
    [data, categories, series, matrix],
  );

  /**
   * What the axes measure. Null on a chart that has no axes, and null
   * per-axis when neither the payload nor the data says — see
   * axis-labels.js on why a blank caption beats a made-up one.
   */
  const axes = useMemo(() => axisLabelsFor(data), [data]);

  /** One height for the screen and the export, so they cannot diverge. */
  const chartHeight = data.type === "pie" || data.type === "doughnut" ? 300 : 280;

  /**
   * Downloading the chart as a picture.
   *
   * The export is handed the SAME `buildOption` the screen draws from,
   * so the file cannot drift from the chart it claims to be. Width comes
   * from the rendered container (the helper widens it for phones); in
   * the table view there is no container, and the helper's minimum
   * applies instead.
   */
  const chartRef = useRef(null);
  const [, , , resolvedTheme] = useTheme();
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const download = useCallback(async () => {
    if (saving) return;
    setSaving(true);
    try {
      const theme = resolveChartTheme(resolvedTheme === "dark");
      await downloadChartImage({
        build: buildOption,
        theme,
        baseOption: baseOption(theme),
        title: data.title ? text(data.title, 120) : t("chat:widgets.titles.chart", "Chart"),
        width: chartRef.current?.offsetWidth,
        height: chartHeight,
        axes,
      });
      setSaved(true);
      window.setTimeout(() => setSaved(false), 1600);
    } catch (err) {
      // A failed export must not take the message down with it.
      console.error("chart download failed", err);
    } finally {
      setSaving(false);
    }
  }, [saving, buildOption, resolvedTheme, data.title, chartHeight, axes, t]);

  const copyText = [
    ["", ...series.map((s) => s.name)].join("\t"),
    ...categories.map((c, ci) => [c, ...matrix.map((row) => row[ci] ?? "")].join("\t")),
  ].join("\n");

  return (
    <WidgetFrame
      title={data.title ? text(data.title, 120) : t("chat:widgets.titles.chart", "Chart")}
      subtitle={
        dropped > 0
          ? t("chat:widgets.chart.droppedSeries", "{{count}} further series not shown", { count: dropped })
          : undefined
      }
      copyText={copyText}
      actions={
        <>
          <button
            type="button"
            onClick={download}
            disabled={saving}
            aria-label={saved ? t("chat:widgets.chart.downloaded.aria", "Chart downloaded") : t("chat:widgets.chart.download.aria", "Download chart as PNG")}
            title={saved ? t("chat:widgets.chart.downloaded.title", "Downloaded") : t("chat:widgets.chart.download.title", "Download chart")}
            className="grid h-8 w-8 place-items-center rounded-lg text-muted transition-colors hover:bg-selected hover:text-ink disabled:opacity-50"
          >
            {saved ? <Check className="h-4 w-4" /> : <Download className="h-4 w-4" />}
          </button>
          <WidgetToggle
            pressed={asTable}
            onClick={() => setAsTable((v) => !v)}
            label={asTable ? t("chat:widgets.chart.showChart", "Show chart") : t("chat:widgets.chart.showTable", "Show as table")}
          >
            <Table2 className="h-4 w-4" />
          </WidgetToggle>
        </>
      }
    >
      {asTable ? (
        fieldRows ? (
          <SimpleTable head={fieldRows.head} rows={fieldRows.rows} />
        ) : nodeRows ? (
          <SimpleTable head={[t("chat:widgets.chart.table.item", "Item"), t("chat:widgets.chart.table.value", "Value")]} rows={nodeRows} />
        ) : (
          <DataTable categories={categories} series={series} matrix={matrix} />
        )
      ) : (
        <div ref={chartRef}>
          <EChart
            height={chartHeight}
            label={
              data.title
                ? t("chat:widgets.chart.ariaWithTitle", "{{type}} chart: {{title}}", { type: data.type, title: text(data.title, 120) })
                : t("chat:widgets.chart.aria", "{{type}} chart", { type: data.type })
            }
            build={buildOption}
          />
          <AxisCaption axes={axes} />
        </div>
      )}
    </WidgetFrame>
  );
}

/**
 * What the axes measure, under the plot.
 *
 * ⚠️ BELOW THE CHART, NOT ON THE AXES. ECharts can print an axis `name`,
 * but it lands inside the plotting area competing with the tick labels
 * it sits beside, and on a small chart it either overlaps them or steals
 * the room the marks need. A caption under the whole thing is readable
 * at any width and costs the plot nothing.
 *
 * Renders nothing at all when neither axis is known — an empty row of
 * labels is worse than no row, because it looks like something failed.
 */
function AxisCaption({ axes }) {
  const { t } = useTranslation("chat");
  if (!axes || (!axes.x && !axes.y)) return null;
  return (
    <dl className="flex flex-wrap gap-x-5 gap-y-0.5 px-4 pb-3 pt-1 text-xs">
      {[
        [t("chat:widgets.chart.xAxis", "X-axis"), axes.x],
        [t("chat:widgets.chart.yAxis", "Y-axis"), axes.y],
      ]
        .filter(([, value]) => value)
        .map(([name, value]) => (
          <div key={name} className="flex gap-1.5">
            <dt className="text-muted">{name}</dt>
            <dd className="m-0 font-medium text-ink">{value}</dd>
          </div>
        ))}
    </dl>
  );
}

/** Part-to-whole at a glance. Capped at 6 — past that a bar reads better. */
/** The relief the light palette depends on: every value as text. */
function DataTable({ categories, series, matrix }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-max border-collapse text-sm">
        <thead>
          <tr className="border-b border-line text-left text-xs text-muted">
            <th className="px-4 py-2.5 font-semibold" />
            {series.map((s, i) => (
              <th key={i} className="px-4 py-2.5 text-right font-semibold">
                {s.name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {categories.map((c, ci) => (
            <tr key={c + ci} className="border-b border-subtle last:border-0">
              <td className="px-4 py-2.5 text-ink">{c}</td>
              {series.map((_, si) => (
                <td key={si} className="px-4 py-2.5 text-right tabular-nums text-ink">
                  {matrix[si][ci] === null ? "—" : fmt(matrix[si][ci])}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * The relief for every chart whose data is not a category matrix — node
 * paths and edges, and the named fields of a candlestick or boxplot.
 *
 * First column is the label, the rest are numbers: one shape covers all
 * of them rather than a table component per family.
 */
function SimpleTable({ head, rows }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-max border-collapse text-sm">
        <thead>
          <tr className="border-b border-line text-left text-xs text-muted">
            {head.map((h, i) => (
              <th
                key={`${h}-${i}`}
                className={`px-4 py-2.5 font-semibold ${i === 0 ? "" : "text-right"}`}
              >
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={`${row[0]}-${i}`} className="border-b border-subtle last:border-0">
              <td className="px-4 py-2.5 text-ink">{row[0]}</td>
              {row.slice(1).map((value, c) => (
                <td key={c} className="px-4 py-2.5 text-right tabular-nums text-ink">
                  {value === null || value === undefined ? "—" : fmt(value)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
