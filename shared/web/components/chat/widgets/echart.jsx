/**
 * The one ECharts renderer every chart widget goes through.
 * ------------------------------------------------------------------
 * ⚠️ NAMED IMPORTS, NEVER `import * as charts`. The namespace form
 * defeats tree-shaking completely: measured on this app, registering the
 * same three series types cost 782 KB gzipped through a namespace import
 * and 199 KB through named ones. Adding a series type here means adding
 * a NAME to the import below, never widening it to the whole module.
 *
 * Loaded through next/dynamic by the widgets that use it, so a reader
 * who never sees a chart never downloads it — and because ECharts
 * touches `window` on import, `ssr: false` is required rather than
 * merely preferable.
 *
 * SVGRenderer rather than Canvas: chat charts are small and
 * model-generated, SVG is crisp on any display without devicePixelRatio
 * handling, and its text is real text — reachable by find-in-page, which
 * supports the same accessibility story the table view serves.
 */

"use client";

import { useMemo } from "react";
import ReactEChartsCore from "echarts-for-react/lib/core";
import * as echarts from "echarts/core";
import {
  BarChart,
  BoxplotChart,
  CandlestickChart,
  FunnelChart,
  GaugeChart,
  GraphChart,
  HeatmapChart,
  LineChart,
  PieChart,
  RadarChart,
  SankeyChart,
  ScatterChart,
  SunburstChart,
  ThemeRiverChart,
  TreeChart,
  TreemapChart,
} from "echarts/charts";
import {
  CalendarComponent,
  GridComponent,
  LegendComponent,
  RadarComponent,
  SingleAxisComponent,
  TitleComponent,
  TooltipComponent,
  VisualMapComponent,
} from "echarts/components";
import { SVGRenderer } from "echarts/renderers";
import { useTheme } from "@/lib/theme";
import { baseOption, resolveChartTheme } from "@/lib/chat/widgets/echarts-theme";

/**
 * Registered once at module scope. `use` is idempotent, but doing it per
 * render would re-run the registration on every streamed token.
 *
 * Several kinds need no registration of their own: `area` is a LineChart
 * with `areaStyle`, `doughnut` and `rose` are PieChart options, `bubble`
 * is a ScatterChart with a sized symbol, and stacked / horizontal /
 * combo / multi-axis are all series and axis options. Measured, these
 * eight registrations cost +23 KB gzipped over line/bar/pie alone.
 */
echarts.use([
  BarChart,
  BoxplotChart,
  CandlestickChart,
  FunnelChart,
  GaugeChart,
  GraphChart,
  HeatmapChart,
  LineChart,
  PieChart,
  RadarChart,
  SankeyChart,
  ScatterChart,
  SunburstChart,
  ThemeRiverChart,
  TreeChart,
  TreemapChart,
  // Coordinate systems and scales are NOT implied by the chart types
  // that need them: radar draws on its own axes, heatmap and treemap
  // need a colour scale, calendar lays out a year, and themeRiver runs
  // along a single time axis.
  CalendarComponent,
  GridComponent,
  LegendComponent,
  RadarComponent,
  SingleAxisComponent,
  TitleComponent,
  TooltipComponent,
  VisualMapComponent,
  SVGRenderer,
]);

/**
 * Renders a chart from an option FRAGMENT — series and axes only.
 *
 * The caller says what to draw; everything about how it looks comes from
 * baseOption, so a new chart type cannot invent its own palette, tooltip
 * or legend and drift from the rest of the app.
 *
 * @param {object} props
 * @param {(theme: object) => object} props.build - given the resolved
 *   theme, returns the series/axis half of the option. A function rather
 *   than a value because it must re-run when the theme changes.
 * @param {number} [props.height]
 * @param {string} [props.label] - describes the chart for screen readers.
 */
export function EChart({ build, height = 280, label }) {
  const [, , , resolvedTheme] = useTheme();

  const option = useMemo(() => {
    const theme = resolveChartTheme(resolvedTheme === "dark");
    return { ...baseOption(theme), ...build(theme) };
  }, [build, resolvedTheme]);

  return (
    <div
      className="px-2 pb-2 pt-3"
      role="img"
      aria-label={label}
      // The chart is drawn from the same numbers the table view lists,
      // so a reader using the table is not missing anything the SVG
      // announces — see ChartWidget for why that toggle is required.
    >
      <ReactEChartsCore
        echarts={echarts}
        option={option}
        style={{ height, width: "100%" }}
        // MERGE, not replace. During streaming the series only ever grow
        // (partial-json.js guarantees append-only), so merging lets
        // ECharts diff and animate the new points in. `notMerge` would
        // rebuild the chart on every token and restart the animation.
        notMerge={false}
        lazyUpdate
        // Re-created on a theme flip so the renderer picks up the new
        // palette rather than tweening between two colour systems.
        key={resolvedTheme}
        opts={{ renderer: "svg" }}
      />
    </div>
  );
}
