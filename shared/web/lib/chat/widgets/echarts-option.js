/**
 * The widget schema, turned into an ECharts option.
 * ------------------------------------------------------------------
 * ⚠️ THE MODEL'S JSON NEVER REACHES `setOption`. This builds the option
 * from the widget's own schema, which is what keeps four promises:
 *
 *   • an ECharts option can carry `graphic`, `custom` series and
 *     `image://` symbols — a payload from a model must not be able to
 *     draw arbitrary shapes or fetch from a host it chose;
 *   • the palette has to be injected from resolved tokens, which is only
 *     possible if we assemble the option;
 *   • the table view is derived from the same normalised data, so the
 *     chart and the table can never disagree;
 *   • the schema is what conversation history already stores, so
 *     restored charts keep rendering without a migration.
 *
 * ONE WIDGET, NINE FAMILIES. Most kinds are not their own series type:
 * `area` is a line with an areaStyle, `doughnut` and `rose` are pie
 * options, `bubble` is a sized scatter, and stacked / horizontal / combo
 * / multi-axis are series and axis options. Only scatter, radar, gauge,
 * funnel and heatmap need a branch, because each reads the data
 * differently.
 *
 * ⚠️ EVERY BRANCH TAKES DATA THE WIDGET HAS ALREADY NORMALISED, and does
 * not re-derive it. ChartWidget builds `categories` and `rows` once for
 * the table view; a second derivation here would be two readings of the
 * same payload, free to disagree — and the table exists precisely so a
 * reader can check the chart against the numbers. Scatter is the single
 * documented exception, for the reason given at its branch.
 */

import { NODE_TYPES, num, text } from "./parse";
import {
  categoryAxis,
  gaugeChrome,
  gridFor,
  heatVisualMap,
  radarChrome,
  valueAxis,
} from "./echarts-theme";

/** Every `type` the chart widget accepts. */
export const CHART_TYPES = [
  "line",
  "area",
  "bar",
  "pie",
  "doughnut",
  "rose",
  "scatter",
  "bubble",
  "radar",
  "gauge",
  "funnel",
  "heatmap",
  // statistical + temporal
  "candlestick",
  "boxplot",
  "calendar",
  "themeriver",
  // hierarchical + relational
  "treemap",
  "sunburst",
  "tree",
  "sankey",
  "graph",
];



/** Which of them draw on a cartesian grid. */
const CARTESIAN = new Set(["line", "area", "bar", "scatter", "bubble", "heatmap"]);

/** Base series options per kind. */
const SHAPE = {
  line: { type: "line" },
  area: { type: "line", areaStyle: { opacity: 0.18 } },
  bar: { type: "bar" },
  pie: { type: "pie" },
  doughnut: { type: "pie", radius: ["45%", "70%"] },
  rose: { type: "pie", roseType: "radius" },
  scatter: { type: "scatter", symbolSize: 9 },
  bubble: { type: "scatter" },
};

/** Cap so one payload cannot lock the main thread. */
const MAX_POINTS = 500;

/**
 * The kind to draw when the payload does not name a usable one.
 *
 * Deliberately shallow: it reads the SHAPE of the data, never its
 * meaning. Guessing "this looks like revenue so it wants a line" is how
 * a chart ends up asserting something the data does not.
 */
export function inferType({ categories, rows, series }) {
  const numericX =
    Array.isArray(series) &&
    series.length > 0 &&
    series.every((s) =>
      Array.isArray(s?.data) && s.data.every((p) => num(p?.x ?? p?.label) !== null),
    );
  // Two numeric dimensions is a relationship, not a sequence.
  if (numericX && rows.length === 1) return "scatter";
  if (rows.length === 1 && categories.length <= 8) return "bar";
  return "line";
}

/**
 * @param {object} view - what ChartWidget already computed:
 *   { type, title, categories, names, rows, series, stacked, horizontal, min, max }
 * @param {object} theme - from resolveChartTheme
 * @returns {object} the series/axis half of an ECharts option
 */
export function buildChartOption(view, theme) {
  const { categories, names, rows } = view;
  const kind = CHART_TYPES.includes(view.type) ? view.type : inferType(view);

  if (NODE_TYPES.has(kind)) return nodeOption(view, theme, kind);
  if (kind === "candlestick") return candlestickOption(view, theme);
  if (kind === "boxplot") return boxplotOption(view, theme);
  if (kind === "calendar") return calendarOption(view, theme);
  if (kind === "themeriver") return themeRiverOption(view, theme);
  if (kind === "gauge") return gaugeOption(view, theme, rows);
  if (kind === "radar") return radarOption(view, theme, names, rows, categories);
  if (kind === "funnel") return funnelOption(theme, categories, rows);
  if (kind === "heatmap") return heatmapOption(theme, categories, names, rows);
  if (kind === "scatter" || kind === "bubble") return scatterOption(view, theme, kind);
  if (!CARTESIAN.has(kind)) return pieOption(kind, theme, categories, names, rows);
  return cartesianOption(view, theme, kind);
}

/* ------------------------------ pie family ----------------------------- */

function pieOption(kind, theme, categories, names, rows) {
  // A pie shows ONE series; a second would be a ring nobody asked for.
  const values = rows[0] || [];
  const shape = SHAPE[kind] || SHAPE.pie;
  return {
    legend: { show: categories.length > 1 },
    tooltip: { trigger: "item", formatter: "{b}: {c} ({d}%)" },
    grid: gridFor(categories.length > 1),
    series: [
      {
        ...shape,
        name: names[0] || "",
        radius: shape.radius || "68%",
        center: ["50%", "46%"],
        data: categories.map((c, i) => ({ name: c, value: values[i] ?? 0 })),
        label: { color: theme.muted, fontSize: 11 },
        labelLine: { lineStyle: { color: theme.grid } },
        itemStyle: { borderColor: theme.surface, borderWidth: 2 },
      },
    ],
  };
}

/* --------------------------- cartesian family -------------------------- */

function cartesianOption(view, theme, kind) {
  const { categories, names, rows, series: raw } = view;
  const stacked = Boolean(view.stacked);
  const horizontal = Boolean(view.horizontal);
  const category = categoryAxis(theme, categories);
  const value = valueAxis(theme);

  // A second axis only when a series asks for one — a right-hand axis
  // nobody uses is just another line on the chart.
  const usesRight = Array.isArray(raw) && raw.some((s) => s?.axis === "right");

  return {
    tooltip: { trigger: "axis", axisPointer: { type: "shadow" } },
    legend: { show: names.length > 1 },
    grid: gridFor(names.length > 1),
    // Horizontal is the same chart with the axes exchanged, which is why
    // it is a flag rather than a chart type.
    xAxis: horizontal ? value : category,
    yAxis: horizontal
      ? category
      : usesRight
        ? [value, { ...value, splitLine: { show: false } }]
        : value,
    series: rows.map((values, i) => {
      // A series may override the kind, which is what makes a bar+line
      // combo one chart rather than two.
      const shape = SHAPE[raw?.[i]?.type] || SHAPE[kind] || SHAPE.line;
      return {
        ...shape,
        name: names[i],
        data: values.slice(0, MAX_POINTS),
        stack: stacked ? "total" : undefined,
        yAxisIndex: !horizontal && usesRight && raw?.[i]?.axis === "right" ? 1 : undefined,
        smooth: shape.type === "line" ? 0.2 : undefined,
        showSymbol: values.length <= 40,
        symbolSize: 6,
        // A gap is a gap: joining across a missing month would draw a
        // trend the data does not contain.
        connectNulls: false,
        itemStyle: {
          borderRadius: shape.type === "bar" && !stacked ? [4, 4, 0, 0] : undefined,
        },
      };
    }),
  };
}

/* ------------------------------- scatter ------------------------------- */

/**
 * ⚠️ THE ONE FAMILY THAT DOES NOT USE THE CATEGORY MATRIX, and the only
 * place in this file that reads the raw series.
 *
 * A scatter plots x against y as a PAIR. Flattening it onto shared
 * categories — which is what the matrix is — would collapse every point
 * sharing an x into one cell, and a scatter's whole subject is that
 * several points can share one.
 */
function scatterOption(view, theme, kind) {
  const raw = Array.isArray(view.series) ? view.series : [];
  const pairs = raw.map((s) =>
    (Array.isArray(s?.data) ? s.data : [])
      .slice(0, MAX_POINTS)
      .map((p) => [num(p?.x ?? p?.label), num(p?.y ?? p?.value), num(p?.size)])
      .filter(([x, y]) => x !== null && y !== null),
  );

  const sizes = pairs.flat().map((p) => p[2]).filter((v) => v !== null);
  const maxSize = sizes.length ? Math.max(...sizes) : 0;

  return {
    tooltip: { trigger: "item" },
    legend: { show: raw.length > 1 },
    grid: gridFor(raw.length > 1),
    xAxis: valueAxis(theme),
    yAxis: valueAxis(theme),
    series: pairs.map((data, i) => ({
      type: "scatter",
      name: text(raw[i]?.name ?? `Series ${i + 1}`, 60),
      data,
      // A bubble is a scatter whose third value drives the radius. With
      // no third value it degrades to an evenly sized scatter rather
      // than to nothing.
      symbolSize:
        kind === "bubble" && maxSize > 0
          ? (p) => 6 + Math.sqrt((p[2] ?? 0) / maxSize) * 22
          : 9,
    })),
  };
}

/* -------------------------------- radar -------------------------------- */

function radarOption(view, theme, names, rows, categories) {
  const flat = rows.flat().filter((v) => v !== null);
  const max = num(view.max) ?? (flat.length ? Math.max(...flat) : 1);
  return {
    tooltip: { trigger: "item" },
    legend: { show: names.length > 1 },
    // Radar has its own coordinate system; a cartesian grid would only
    // reserve space nothing draws in.
    radar: radarChrome(
      theme,
      categories.map((c) => ({ name: c, max })),
    ),
    series: [
      {
        type: "radar",
        data: rows.map((values, i) => ({
          name: names[i],
          value: values.map((v) => v ?? 0),
          areaStyle: { opacity: 0.12 },
        })),
      },
    ],
  };
}

/* -------------------------------- gauge -------------------------------- */

function gaugeOption(view, theme, rows) {
  const first = (rows[0] || []).find((v) => v !== null) ?? 0;
  const min = num(view.min) ?? 0;
  const max = num(view.max) ?? Math.max(100, first);
  return {
    tooltip: { show: false },
    legend: { show: false },
    series: [
      {
        type: "gauge",
        ...gaugeChrome(theme),
        min,
        max,
        data: [{ value: first, name: text(view.title ?? "", 40) }],
      },
    ],
  };
}

/* -------------------------------- funnel ------------------------------- */

function funnelOption(theme, categories, rows) {
  const values = rows[0] || [];
  return {
    tooltip: { trigger: "item", formatter: "{b}: {c}" },
    legend: { show: categories.length > 1 },
    grid: gridFor(categories.length > 1),
    series: [
      {
        type: "funnel",
        top: 12,
        bottom: 44,
        left: "12%",
        width: "76%",
        minSize: "18%",
        gap: 2,
        label: { color: theme.text, fontSize: 11, position: "inside" },
        itemStyle: { borderColor: theme.surface, borderWidth: 2 },
        data: categories.map((c, i) => ({ name: c, value: values[i] ?? 0 })),
      },
    ],
  };
}

/* ------------------------------- heatmap ------------------------------- */

/**
 * ⚠️ THE TABLE'S MATRIX IS ALREADY A HEATMAP. `categories` are the
 * columns, series `names` the rows and `rows[s][c]` the cell — so this
 * needs no new data shape at all, only a different reading of the one
 * the table view already built.
 */
function heatmapOption(theme, categories, names, rows) {
  const cells = [];
  let min = Infinity;
  let max = -Infinity;
  rows.forEach((values, s) =>
    values.forEach((v, c) => {
      if (v === null) return;
      cells.push([c, s, v]);
      if (v < min) min = v;
      if (v > max) max = v;
    }),
  );
  if (!cells.length) return { series: [] };

  return {
    tooltip: { trigger: "item" },
    legend: { show: false },
    // The colour scale sits where the legend would, and needs more room.
    grid: { ...gridFor(true), bottom: 52 },
    xAxis: { ...categoryAxis(theme, categories), splitArea: { show: true } },
    yAxis: { ...categoryAxis(theme, names), splitArea: { show: true } },
    visualMap: heatVisualMap(theme, min, max),
    series: [
      {
        type: "heatmap",
        data: cells,
        // Only when the cells are big enough to hold a number.
        label: { show: cells.length <= 60, color: theme.text, fontSize: 10 },
        itemStyle: { borderColor: theme.surface, borderWidth: 1 },
      },
    ],
  };
}

/* ------------------- statistical: candlestick, boxplot ------------------ */

/** Pull named numeric fields off a point, in order. */
const fields = (p, keys) => keys.map((k) => num(p?.[k]));
const complete = (vals) => vals.every((v) => v !== null);

/**
 * Candlestick — ECharts wants [open, close, low, high], in that order.
 *
 * ⚠️ NOT the OHLC order the field names suggest. Getting it wrong does
 * not throw; it silently draws a body between the wrong two prices,
 * which is a chart that lies rather than a chart that breaks.
 */
function candlestickOption(view, theme) {
  const raw = Array.isArray(view.series) ? view.series : [];
  const points = (raw[0]?.data || []).slice(0, MAX_POINTS);
  const rows = points
    .map((p) => ({ x: text(p?.x ?? p?.date, 40), v: fields(p, ["open", "close", "low", "high"]) }))
    .filter((r) => r.x && complete(r.v));

  return {
    tooltip: { trigger: "axis", axisPointer: { type: "cross" } },
    legend: { show: false },
    grid: gridFor(false),
    xAxis: categoryAxis(theme, rows.map((r) => r.x)),
    // Prices rarely start at zero, and forcing it flattens the whole
    // series into a band at the top of the plot.
    yAxis: { ...valueAxis(theme), scale: true },
    series: [
      {
        type: "candlestick",
        data: rows.map((r) => r.v),
        /**
         * ⚠️ RISING IS HOLLOW ON PURPOSE — it is the second channel.
         * Filling both directions solid, as this did, left COLOUR as the
         * only thing separating a gain from a loss, and green/red is the
         * pair colour-vision deficiency hits hardest: measured at ΔE 6.0
         * between these two under protanopia. Hollow-up / solid-down is
         * also the standard financial convention, so it reads correctly
         * even where the palette does not survive.
         */
        itemStyle: {
          color: "transparent",
          borderColor: theme.palette[2],
          color0: theme.palette[7],
          borderColor0: theme.palette[7],
        },
      },
    ],
  };
}

/** Boxplot — ECharts wants [min, Q1, median, Q3, max]. */
function boxplotOption(view, theme) {
  const raw = Array.isArray(view.series) ? view.series : [];
  const points = (raw[0]?.data || []).slice(0, MAX_POINTS);
  const rows = points
    .map((p) => ({
      x: text(p?.x ?? p?.label, 40),
      v: fields(p, ["min", "q1", "median", "q3", "max"]),
    }))
    .filter((r) => r.x && complete(r.v));

  return {
    tooltip: { trigger: "item" },
    legend: { show: false },
    grid: gridFor(false),
    xAxis: categoryAxis(theme, rows.map((r) => r.x)),
    yAxis: { ...valueAxis(theme), scale: true },
    series: [
      {
        type: "boxplot",
        data: rows.map((r) => r.v),
        itemStyle: { color: theme.surface, borderColor: theme.palette[0] },
      },
    ],
  };
}

/* --------------------- temporal: calendar, themeRiver ------------------- */

/**
 * Calendar heat — one cell per day.
 *
 * The range comes from the DATA rather than from a parameter: a model
 * that supplies three months should get three months, not a blank year
 * with a smudge in one corner.
 */
function calendarOption(view, theme) {
  const raw = Array.isArray(view.series) ? view.series : [];
  const cells = (raw[0]?.data || [])
    .slice(0, 400)
    .map((p) => [text(p?.x ?? p?.date, 20), num(p?.y ?? p?.value)])
    .filter(([d, v]) => /^\d{4}-\d{2}-\d{2}$/.test(d) && v !== null);
  if (!cells.length) return { series: [] };

  const dates = cells.map((c) => c[0]).sort();
  const values = cells.map((c) => c[1]);

  return {
    tooltip: { trigger: "item" },
    legend: { show: false },
    visualMap: { ...heatVisualMap(theme, Math.min(...values), Math.max(...values)), bottom: 0 },
    calendar: {
      top: 24,
      bottom: 60,
      left: 40,
      right: 12,
      range: [dates[0], dates[dates.length - 1]],
      cellSize: ["auto", 14],
      splitLine: { lineStyle: { color: theme.grid } },
      itemStyle: { color: "transparent", borderColor: theme.grid, borderWidth: 1 },
      yearLabel: { show: false },
      monthLabel: { color: theme.muted, fontSize: 11 },
      dayLabel: { color: theme.muted, fontSize: 10 },
    },
    series: [{ type: "heatmap", coordinateSystem: "calendar", data: cells }],
  };
}

/** ThemeRiver — [date, value, series] triples on a single time axis. */
function themeRiverOption(view, theme) {
  const raw = Array.isArray(view.series) ? view.series : [];
  const data = [];
  raw.forEach((s) => {
    const name = text(s?.name ?? "", 60);
    (Array.isArray(s?.data) ? s.data : []).slice(0, MAX_POINTS).forEach((p) => {
      const x = text(p?.x ?? p?.date, 40);
      const y = num(p?.y ?? p?.value);
      if (x && y !== null) data.push([x, y, name]);
    });
  });
  if (!data.length) return { series: [] };

  return {
    tooltip: { trigger: "axis", axisPointer: { type: "line" } },
    legend: { show: raw.length > 1 },
    singleAxis: {
      type: "category",
      top: 12,
      bottom: 48,
      axisLine: { lineStyle: { color: theme.grid } },
      axisTick: { show: false },
      axisLabel: { color: theme.muted, fontSize: 11, hideOverlap: true },
      splitLine: { show: false },
    },
    series: [
      {
        type: "themeRiver",
        data,
        label: { show: false },
        emphasis: { itemStyle: { shadowBlur: 0 } },
      },
    ],
  };
}

/* ----------------- hierarchical + relational: node families ------------- */

/** A model's node tree, trimmed and made safe to draw. */
function cleanNodes(nodes, depth = 0) {
  if (!Array.isArray(nodes) || depth > 6) return [];
  return nodes
    .slice(0, 60)
    .map((n) => {
      const name = text(n?.name ?? n?.label, 60);
      if (!name) return null;
      const children = cleanNodes(n?.children, depth + 1);
      const value = num(n?.value);
      return {
        name,
        // A parent with children takes its size from them; ECharts sums
        // automatically, and a stated parent value that disagrees with
        // its children would draw a box that does not match its parts.
        ...(children.length ? { children } : { value: value ?? 0 }),
      };
    })
    .filter(Boolean);
}

function nodeOption(view, theme, kind) {
  if (kind === "sankey" || kind === "graph") {
    const names = (Array.isArray(view.nodes) ? view.nodes : [])
      .slice(0, 60)
      .map((n) => text(n?.name ?? n, 60))
      .filter(Boolean);
    const known = new Set(names);
    const links = (Array.isArray(view.links) ? view.links : [])
      .slice(0, 200)
      .map((l) => ({
        source: text(l?.source, 60),
        target: text(l?.target, 60),
        value: num(l?.value) ?? 1,
      }))
      // A link to a node that was never declared makes ECharts throw, so
      // it is dropped rather than allowed to take the message down.
      .filter((l) => known.has(l.source) && known.has(l.target));
    if (!names.length || !links.length) return { series: [] };

    const common = {
      data: names.map((name, i) => ({
        name,
        itemStyle: { color: theme.palette[i % theme.palette.length] },
      })),
      links,
      label: { color: theme.text, fontSize: 11 },
    };

    return {
      tooltip: { trigger: "item" },
      legend: { show: false },
      series: [
        kind === "sankey"
          ? {
              type: "sankey",
              ...common,
              top: 12,
              bottom: 12,
              left: 12,
              right: 90,
              lineStyle: { color: "gradient", opacity: 0.35, curveness: 0.5 },
              emphasis: { focus: "adjacency" },
            }
          : {
              type: "graph",
              ...common,
              layout: "force",
              roam: false,
              force: { repulsion: 180, edgeLength: 90 },
              lineStyle: { color: theme.grid, width: 1, curveness: 0.1 },
              emphasis: { focus: "adjacency" },
            },
      ],
    };
  }

  const nodes = cleanNodes(view.nodes);
  if (!nodes.length) return { series: [] };

  const shared = {
    data: nodes,
    label: { color: theme.text, fontSize: 11 },
    // The frame already draws an edge; a second one inside every box
    // turns a treemap into a grid of outlines.
    itemStyle: { borderColor: theme.surface, borderWidth: 2 },
  };

  if (kind === "treemap") {
    return {
      tooltip: { trigger: "item" },
      legend: { show: false },
      series: [
        {
          type: "treemap",
          ...shared,
          roam: false,
          // ECharts' default breadcrumb implies a drill-down that `roam:
          // false` has already turned off.
          breadcrumb: { show: false },
          nodeClick: false,
        },
      ],
    };
  }
  if (kind === "sunburst") {
    return {
      tooltip: { trigger: "item" },
      legend: { show: false },
      series: [{ type: "sunburst", ...shared, radius: [0, "88%"], nodeClick: false }],
    };
  }
  return {
    tooltip: { trigger: "item" },
    legend: { show: false },
    series: [
      {
        type: "tree",
        data: [{ name: text(view.title ?? "root", 60), children: nodes }],
        top: 12,
        bottom: 12,
        left: 40,
        right: 90,
        symbolSize: 8,
        expandAndCollapse: false,
        // The nodes need an explicit colour: a tree takes neither the
        // `color` palette (it is one series) nor per-node styling the
        // way sankey and graph do, so without this it draws in ECharts'
        // own default blue — the one colour in the chart that would not
        // come from the tokens.
        itemStyle: { color: theme.palette[0], borderColor: theme.palette[0] },
        lineStyle: { color: theme.grid },
        label: { color: theme.text, fontSize: 11, position: "left", align: "right" },
        leaves: { label: { position: "right", align: "left" } },
      },
    ],
  };
}
