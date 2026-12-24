/**
 * What each axis of a chart actually represents.
 * ------------------------------------------------------------------
 * A value axis reading 0 · 25 · 50 · 75 tells a reader the shape of the
 * data and nothing about its subject. These are the captions that say
 * "Population" and "Years".
 *
 * TWO SOURCES, IN ORDER:
 *
 *   1. `xLabel` / `yLabel` on the payload. The shape guard in parse.js
 *      validates rather than strips, so these ride through untouched —
 *      they were documented in chart-widget's header for a long time
 *      while nothing read them.
 *
 *   2. Inference from the data, for charts stored before the model was
 *      asked for labels.
 *
 * ⚠️ INFERENCE IS DELIBERATELY CONSERVATIVE, AND OFTEN RETURNS NOTHING.
 * "Population" is a fact about the world that only the author of the
 * data knows; nothing here can recover it from an array of numbers. What
 * CAN be read is the KIND of a value — a date is recognisably a date —
 * and the name of a lone series. Everything else would have to fall back
 * on a word like "Value", which is noise wearing the costume of
 * information: it occupies the caption slot, teaches the reader nothing,
 * and trains them to ignore the row. A blank caption is honest.
 */

import { text } from "./parse";

/**
 * Only charts with two real axes.
 *
 * A pie has no x and no y; a treemap's rectangles are nested, not
 * plotted; a gauge is one number. Captioning those would not be merely
 * useless, it would assert something false about how to read them.
 */
const AXED = new Set([
  "line",
  "area",
  "bar",
  "scatter",
  "bubble",
  "heatmap",
  "candlestick",
  "boxplot",
  "themeriver",
]);

const MONTHS = new Set([
  "jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec",
  "january", "february", "march", "april", "june", "july", "august",
  "september", "october", "november", "december",
]);

const isYear = (v) => /^(1[89]|20)\d{2}$/.test(String(v).trim());
const isMonth = (v) => MONTHS.has(String(v).trim().toLowerCase().replace(/\.$/, ""));
/** ISO-ish only. `Date.parse` accepts "5" and "May" and would over-claim. */
const isDate = (v) => /^\d{4}-\d{2}(-\d{2})?([T ]|$)/.test(String(v).trim());

/** Every x value across every series, as strings. */
function xValues(view) {
  const out = [];
  for (const s of Array.isArray(view.series) ? view.series : []) {
    for (const p of Array.isArray(s?.data) ? s.data : []) {
      const x = p?.x ?? p?.label ?? p?.date;
      if (x !== undefined && x !== null && x !== "") out.push(x);
    }
  }
  return out;
}

/**
 * The kind of thing the category axis holds, when it is knowable.
 *
 * Checked most specific first: every year is also a plausible number, so
 * asking "are these numbers?" first would swallow the useful answer.
 */
function inferX(view) {
  const values = xValues(view);
  if (values.length === 0) return null;
  if (values.every(isYear)) return "Year";
  if (values.every(isMonth)) return "Month";
  if (values.every(isDate)) return "Date";
  return null;
}

/**
 * A lone series names its own axis: one line called "Revenue" IS the
 * revenue axis.
 *
 * ⚠️ NOT WITH SEVERAL SERIES. Their names are already on the legend, and
 * joining them ("Revenue, Cost, Margin") describes the lines rather than
 * the axis they share — the reader learns nothing the legend did not
 * already say.
 *
 * ⚠️ NOT FOR A HEATMAP EITHER: its y axis holds the series names
 * themselves, so a series name there labels a row, not the axis.
 */
function inferY(view) {
  if (view.type === "heatmap") return null;
  const series = Array.isArray(view.series) ? view.series : [];
  if (series.length !== 1) return null;
  const name = text(series[0]?.name ?? "", 40).trim();
  // "Series 1" is the placeholder the widget invents when the model sent
  // no name; captioning an axis with it says nothing.
  return name && !/^series\s*\d*$/i.test(name) ? name : null;
}

/**
 * @param {object} view - the chart payload, as the widget received it.
 * @returns {{x: string|null, y: string|null}}
 */
export function axisLabelsFor(view) {
  const none = { x: null, y: null };
  if (!view || typeof view !== "object" || !AXED.has(view.type)) return none;

  const explicit = (v) => {
    const s = text(v ?? "", 40).trim();
    return s || null;
  };

  const x = explicit(view.xLabel) ?? inferX(view);
  const y = explicit(view.yLabel) ?? inferY(view);

  /**
   * ⚠️ THE AXES SWAP WITH THE BARS. `horizontal: true` puts the
   * categories on y and the values on x, so a caption built from the
   * data's own sense of x and y would confidently label both axes
   * wrongly — worse than leaving them blank, which at least misleads
   * nobody.
   */
  return view.horizontal ? { x: y, y: x } : { x, y };
}
