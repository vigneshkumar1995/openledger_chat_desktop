/**
 * The app's ECharts palette and chrome, resolved from design tokens.
 * ------------------------------------------------------------------
 * ⚠️ ECHARTS CANNOT READ CSS VARIABLES. Its option object needs concrete
 * colour strings, so `var(--series-1)` — which the hand-drawn SVG chart
 * could hand straight to an SVG attribute — is meaningless here. Every
 * colour is therefore RESOLVED from the document at render time and the
 * option is rebuilt when the theme changes.
 *
 * ⚠️ AND NOT ECHARTS' OWN `dark` THEME. Registering that would put a
 * second palette in the app, outside the token system, drifting from
 * everything around it the first time a token moved. The tokens stay the
 * single source of truth; this file is only the adapter between them and
 * ECharts' option shape.
 *
 * Shared by every chart type, present and future: a new series type gets
 * its colours, axes, grid, tooltip and legend from here without deciding
 * anything of its own.
 */

/** Matches the palette in globals.css. Slot 9 does not exist by design. */
export const MAX_SERIES = 8;

/**
 * Read a custom property off the document, with a fallback for the
 * server and for the frame before styles resolve.
 */
function token(styles, name, fallback) {
  const value = styles?.getPropertyValue(name)?.trim();
  return value || fallback;
}

/**
 * Every colour a chart needs, resolved once per render.
 *
 * @param {boolean} dark - only used to pick sensible fallbacks; the real
 *   values always come from the resolved tokens.
 */
export function resolveChartTheme(dark = true) {
  const styles =
    typeof window === "undefined" ? null : getComputedStyle(document.documentElement);

  const palette = Array.from({ length: MAX_SERIES }, (_, i) =>
    token(styles, `--series-${i + 1}`, DEFAULT_PALETTE[i]),
  );

  return {
    palette,
    text: token(styles, "--text-primary", dark ? "#dcdcdc" : "#262626"),
    muted: token(styles, "--text-secondary", dark ? "#a1a1aa" : "#6d6c6a"),
    grid: token(styles, "--chart-grid", dark ? "#27272a" : "#d9d8d4"),
    surface: token(styles, "--bg-surface", dark ? "#18181b" : "#ffffff"),
    // The ground the chart actually sits on (WidgetFrame is `bg-sunken`),
    // as opposed to `surface` which the tooltip floats above. The export
    // paints this so a downloaded picture matches what was on screen.
    sunken: token(styles, "--bg-surface-sunken", dark ? "#09090b" : "#f1f1f1"),
    border: token(styles, "--border-default", dark ? "#27272a" : "#e9e8e4"),
  };
}

/**
 * Only ever used before the document can be read.
 *
 * ⚠️ MUST TRACK --series-1..8 IN THE LIGHT BLOCK OF globals.css. These
 * are the accessibility-validated values; letting them drift means a
 * chart painted before styles resolve uses colours that were measured
 * and rejected. Change one, change both.
 */
/**
 * Exported because mermaid needs the same swatches: its diagrams are
 * coloured by a scale of its own (cScale0…N), and leaving it to derive
 * one made mindmap nodes the page's surface colour — invisible in both
 * themes. One palette, so a diagram and a chart agree.
 */
export const DEFAULT_PALETTE = [
  "#2a78d6",
  "#be3b0e",
  "#5b956f",
  "#c47a14",
  "#ae5d8c",
  "#008300",
  "#2a33a2",
  "#f14c63",
];

/**
 * The chrome every chart shares — axes, grid, tooltip, legend, text.
 *
 * Kept deliberately quiet, matching the rest of the app: hairline grid
 * one step off the surface, no axis lines competing with the marks, and
 * a tooltip built from the same surface/border/text tokens as every
 * other floating panel rather than ECharts' default white card.
 */
export function baseOption(theme) {
  return {
    color: theme.palette,
    // The widget frame supplies the background; a chart painting its own
    // would show as a lighter rectangle inside the card.
    backgroundColor: "transparent",
    textStyle: { color: theme.text, fontSize: 12 },
    animationDuration: 300,
    // Grid comes from gridFor() — the bottom inset depends on whether a
    // legend is present, so it cannot be a constant here.
    grid: gridFor(false),
    tooltip: {
      trigger: "item",
      backgroundColor: theme.surface,
      borderColor: theme.border,
      borderWidth: 1,
      padding: [8, 10],
      textStyle: { color: theme.text, fontSize: 12 },
      // ECharts' default drop shadow is heavier than anything else in
      // the app; the border carries the edge instead.
      extraCssText: "box-shadow: 0 8px 24px rgba(0,0,0,0.18); border-radius: 10px;",
    },
    legend: {
      type: "scroll",
      bottom: 0,
      icon: "roundRect",
      itemWidth: 10,
      itemHeight: 10,
      itemGap: 14,
      textStyle: { color: theme.muted, fontSize: 12 },
      pageIconColor: theme.muted,
      pageIconInactiveColor: theme.grid,
      pageTextStyle: { color: theme.muted },
    },
  };
}

/**
 * The plot area.
 *
 * ⚠️ THE BOTTOM INSET IS NOT DECORATIVE. The legend is pinned to the
 * bottom of the canvas, so with a fixed inset it printed straight over
 * the x-axis labels — "Revenue / Cost" sitting on top of "Mar / Apr".
 * The grid has to give the legend its own band, and only when there is
 * one to give.
 *
 * `containLabel` lets ECharts measure the labels rather than us guessing
 * a left inset that a five-digit number then overflows.
 */
export function gridFor(hasLegend) {
  return {
    containLabel: true,
    top: 16,
    right: 12,
    // 44 is measured, not guessed: with `containLabel` this inset ends
    // at the BOTTOM of the axis labels, and the legend band occupies the
    // last 34px of the canvas. 34 left exactly a 1px collision; 44 gives
    // the labels a 10px gap above the legend.
    bottom: hasLegend ? 44 : 8,
    left: 4,
  };
}

/** A category (x) axis in the app's style. */
export function categoryAxis(theme, categories) {
  return {
    type: "category",
    data: categories,
    boundaryGap: true,
    axisLine: { lineStyle: { color: theme.grid } },
    axisTick: { show: false },
    axisLabel: { color: theme.muted, fontSize: 11, hideOverlap: true },
    splitLine: { show: false },
  };
}

/** A value (y) axis: no axis line, just the hairline grid it measures. */
export function valueAxis(theme) {
  return {
    type: "value",
    axisLine: { show: false },
    axisTick: { show: false },
    axisLabel: { color: theme.muted, fontSize: 11 },
    splitLine: { lineStyle: { color: theme.grid, width: 1 } },
  };
}

/** "#1c2b3a" | "#abc" -> [r,g,b], or null. */
function toRgb(hex) {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(hex).trim());
  if (!m) return null;
  const h = m[1].length === 3 ? m[1].replace(/./g, (c) => c + c) : m[1];
  const n = parseInt(h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/**
 * Blend two colours, `t` of the way from a to b.
 *
 * ⚠️ DONE IN JS, NOT WITH `color-mix()`. ECharts writes its colours
 * straight into SVG `fill` attributes, and an attribute is not CSS — a
 * `color-mix()` string there is not merely ignored, it makes the fill
 * INVALID, and the heatmap rendered with no cells at all. Anything
 * handed to ECharts has to be a colour it can parse and interpolate.
 */
function mix(a, b, t) {
  const [ar, ag, ab] = toRgb(a) || [0, 0, 0];
  const [br, bg, bb] = toRgb(b) || [0, 0, 0];
  const c = (x, y) => Math.round(x + (y - x) * t);
  return `rgb(${c(ar, br)}, ${c(ag, bg)}, ${c(ab, bb)})`;
}

/**
 * The colour scale for a heatmap.
 *
 * ⚠️ BUILT FROM ONE TOKEN BY BLENDING TOWARDS THE SURFACE, NOT FROM THE
 * CATEGORICAL PALETTE. The eight series colours are chosen to be
 * TELLABLE APART — the opposite of what a continuous scale needs, where
 * neighbouring values must read as neighbouring. Ramping one hue keeps
 * the scale ordered, keeps it inside the design system, and works in
 * both themes because the surface it blends towards flips with them.
 */
export function heatVisualMap(theme, min, max) {
  return {
    type: "continuous",
    min,
    max,
    calculable: false,
    orient: "horizontal",
    left: "center",
    bottom: 0,
    itemWidth: 120,
    itemHeight: 10,
    textStyle: { color: theme.muted, fontSize: 11 },
    inRange: {
      color: [
        mix(theme.palette[0], theme.surface, 0.86),
        mix(theme.palette[0], theme.surface, 0.4),
        theme.palette[0],
      ],
    },
  };
}

/**
 * The radar web.
 *
 * ECharts' default draws a filled, banded web that competes with the
 * data shapes on top of it. Reduced to the same hairline the cartesian
 * grid uses, so a radar reads as the same family of chart.
 */
export function radarChrome(theme, indicators) {
  return {
    indicator: indicators,
    shape: "polygon",
    splitNumber: 4,
    axisName: { color: theme.muted, fontSize: 11 },
    axisLine: { lineStyle: { color: theme.grid } },
    splitLine: { lineStyle: { color: theme.grid } },
    // No alternating bands: the fill would sit under every series and
    // change how the colours above it read.
    splitArea: { show: false },
  };
}

/**
 * A gauge, quietened.
 *
 * ECharts ships a thick multicolour arc and a heavy pointer, neither of
 * which belongs in a black-and-white system. The arc becomes the grid
 * colour with the value drawn in the first series colour.
 */
export function gaugeChrome(theme) {
  return {
    startAngle: 200,
    endAngle: -20,
    radius: "92%",
    center: ["50%", "62%"],
    axisLine: { lineStyle: { width: 14, color: [[1, theme.grid]] } },
    progress: { show: true, width: 14, itemStyle: { color: theme.palette[0] } },
    pointer: { show: false },
    axisTick: { show: false },
    splitLine: { show: false },
    axisLabel: { color: theme.muted, fontSize: 10, distance: 18 },
    // The number IS the chart here, so it carries the weight.
    detail: { color: theme.text, fontSize: 28, fontWeight: 600, offsetCenter: [0, "-8%"] },
    title: { color: theme.muted, fontSize: 12, offsetCenter: [0, "22%"] },
  };
}
