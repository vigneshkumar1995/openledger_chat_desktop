/**
 * One canonical name per widget, from whatever the model wrote.
 * ------------------------------------------------------------------
 * ⚠️ THIS IS THE FIX FOR "THE WIDGET DIDN'T RENDER", AND THE BUG WAS
 * NEVER IN THE PARSER.
 *
 * assistant-ui hands the fence's language over EXACTLY as written —
 * `parseLanguageClass` is a single regex over the `language-…` class and
 * does no normalising — and `WIDGET_COMPONENTS_BY_LANGUAGE` is keyed by
 * 34 exact lowercase names. So the lookup is a case-sensitive string
 * equality against a closed list, and anything else misses the map
 * entirely: the payload is never offered to parseWidget at all. The
 * block then falls to the code renderer, which looks identical to a
 * payload that failed to parse and is not the same thing.
 *
 * Measured against the real render pipeline, every one of these was a
 * code block before this file existed, each carrying a perfectly good
 * payload:
 *
 *     ```Chart   ```JSON   ```mermaid   ```echarts   ```table-widget
 *     ```graph   ```widget
 *
 * ⚠️ SEPARATORS ARE STRIPPED BEFORE THE LOOKUP, WHICH FIXES ONE OF OURS.
 * `toolresult` is a catalogue name a model can only reach by writing it
 * closed up; `tool-result` and `tool_result` are the natural spellings
 * and both missed. Removing `-`, `_`, `.` and spaces folds all three
 * together, and does the same for `bar-chart` / `barchart`.
 *
 * ⚠️ IT ONLY EVER ANSWERS WITH A NAME THE REGISTRY HAS. A language that
 * does not resolve to a widget returns null and is left ALONE — this is
 * what keeps ```js, ```python and ```sql out of the widget layer, and it
 * is why the rewrite in canonical-fence.js is safe to run over the whole
 * message.
 */

import { SHAPES } from "./parse";

/**
 * Names models reach for that mean a widget we already have.
 *
 * ⚠️ EVERY ENTRY HERE IS A GUESS ABOUT INTENT, so the bar is "a model
 * writing this could not have meant anything else we render".
 *
 * `mermaid` is the clearest: the catalogue calls the widget `diagram`,
 * but mermaid is what the syntax IS, so it is what models label it, and
 * our own prompt even shows mermaid syntax in the diagram entry.
 *
 * `graph` is the one genuine ambiguity — it is both a chart kind we draw
 * (nodes and links) and the opening keyword of a mermaid flowchart
 * (`graph TD`). It goes to `chart` because a FENCE named graph carries
 * JSON in practice, while mermaid bodies are labelled mermaid. A mermaid
 * body that does land here fails the chart shape guard and degrades to
 * the code block it already was, so the ambiguity costs nothing it was
 * not already costing.
 *
 * `widget` resolves to `json`, which is not a cop-out: the json fence is
 * now a dispatcher (see json-dispatch.js), so a `{"type":"table",…}`
 * body reaches the table widget through it.
 */
const ALIASES = Object.freeze({
  // the diagram widget, by the name of the syntax it speaks
  mermaid: "diagram",
  flowchart: "diagram",
  sequencediagram: "diagram",
  classdiagram: "diagram",
  statediagram: "diagram",
  erdiagram: "diagram",
  mindmap: "diagram",
  gantt: "diagram",

  // the chart widget, which IS ECharts — see normaliseChartPayload in
  // parse.js for the raw-option shape these names tend to arrive with
  echarts: "chart",
  echart: "chart",
  chartjs: "chart",
  barchart: "chart",
  linechart: "chart",
  piechart: "chart",
  areachart: "chart",
  scatterplot: "chart",
  plot: "chart",
  graph: "chart",

  datatable: "table",
  spreadsheet: "table",

  suggestion: "suggestions",
  followups: "suggestions",

  // a self-describing payload; json-dispatch.js reads its `type`
  widget: "json",
});

/**
 * @param {unknown} raw - the fence's language, exactly as written
 * @returns {string|null} a key of SHAPES, or null when this is not a
 *   widget language at all (a programming language, or nothing we draw)
 */
export function canonicalWidgetLanguage(raw) {
  if (typeof raw !== "string") return null;
  let key = raw.trim().toLowerCase().replace(/[\s._-]+/g, "");
  if (!key) return null;
  /* "table-widget", "chart_widget" — the suffix a model adds when it is
     naming the THING rather than the fence. Guarded so a bare "widget"
     is not reduced to nothing; it has an alias of its own. */
  if (key.length > 6 && key.endsWith("widget")) key = key.slice(0, -6);
  key = ALIASES[key] ?? key;
  return Object.hasOwn(SHAPES, key) ? key : null;
}

/**
 * Every spelling the rewrite in canonical-fence.js should look at.
 *
 * ⚠️ DERIVED, NOT LISTED. A hand-kept copy goes stale the first time a
 * widget is added, and the new fence would silently stop being
 * recognised with nothing to say why — the same reasoning as the list in
 * open-glued-fence.js.
 *
 * Case variants are NOT enumerated (they are unbounded); the rewrite
 * matches case-insensitively and this list only has to cover the names.
 */
export const WIDGET_FENCE_NAMES = Object.freeze([
  ...Object.keys(SHAPES),
  ...Object.keys(ALIASES),
]);
