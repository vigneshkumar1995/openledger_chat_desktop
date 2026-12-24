/**
 * What a ```json fence is really carrying.
 * ------------------------------------------------------------------
 * ⚠️ THIS IS THE ONE THAT PRODUCED THE BUG REPORT, AND NOTHING WAS
 * FAILING TO PARSE. `json` is itself one of the widgets, and its shape
 * guard is `isObject` — the loosest in the table — so ANY object in a
 * ```json fence was accepted by it and rendered by the JSON viewer,
 * whose whole job is to print JSON. A perfectly good table or chart
 * payload therefore arrived on screen as pretty-printed JSON, inside a
 * card, looking exactly like a widget that had failed. It had not: it
 * had succeeded, at being the wrong widget.
 *
 * The fence language picks the component before any payload is read, so
 * the correction cannot live in parseWidget — by then `json` has already
 * won. It lives here, and components/chat/widgets/index.jsx asks this
 * which widget the json fence actually means.
 *
 * ⚠️ TWO WAYS IN, AND THEY ARE NOT THE SAME STRENGTH OF EVIDENCE.
 *
 *   NAMED    `{"type":"chart","data":{…}}` — the model SAID what it
 *            wanted. No inference, so this is tried first and may route
 *            to any widget in the catalogue.
 *
 *   SNIFFED  the payload matches a shape that belongs to one widget and
 *            no other: `columns`+`rows` is a table, `series[].data` is a
 *            chart. This IS an inference, so it is deliberately confined
 *            to those two — `{items:[…]}` is left alone because list,
 *            stats, news and products all claim it, and guessing between
 *            them would be the per-format workaround this change exists
 *            to remove.
 *
 * ⚠️ THE COST, ACCEPTED KNOWINGLY: ask to SEE the JSON of something
 * table-shaped and you now get a table. The card still carries a copy
 * button over the original payload, so nothing is unreachable.
 *
 * ⚠️ ONE VISIBLE TRANSITION WHILE STREAMING, AND IT IS DELIBERATE. A
 * json fence is readable from its first complete key, so a payload that
 * will end up a table is briefly a JSON card and then becomes one — the
 * widget changes once, mid-stream. Holding the skeleton until the fence
 * closed would remove it, but at the price of making every ORDINARY
 * ```json block stop streaming, which is the common case and the one
 * this function must not make worse. The end state is correct either
 * way, and before this existed the end state was the JSON card.
 */

import { SHAPES, normaliseChartPayload, parseWidget } from "./parse";
import { canonicalWidgetLanguage } from "./language";
import { normaliseDiagramPayload } from "./diagram-normalise";

const isObject = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
const isFilledArray = (v) => Array.isArray(v) && v.length > 0;

const isBarePlace = (d) =>
  Object.keys(d).length === 1 && typeof d.location === "string" && d.location.trim().length > 0;

/** Does this widget accept this payload? Never throws; a guard might. */
function accepts(language, data) {
  const guard = SHAPES[language];
  if (!guard || !data) return false;
  try {
    return Boolean(guard(data));
  } catch {
    return false;
  }
}

/**
 * @param {string} code - the fence body
 * @param {{ partial?: boolean }} [options] - `partial` while streaming
 * @returns {{language: string, data: object}|null} the widget this
 *   payload should be drawn by, or null when nothing is usable yet
 */
export function resolveJsonPayload(code, { partial = false } = {}) {
  const data = parseWidget("json", code, { partial });
  if (!data) return null;

  /**
   * A widget NAMED by the payload. `type` is read through the same
   * canonicaliser the fence language uses, so "Chart" and "echarts"
   * resolve here too — and, just as importantly, a chart's own
   * `"type":"bar"` resolves to NOTHING and is left to the sniff below,
   * where it belongs.
   */
  const named = canonicalWidgetLanguage(data.type ?? data.widget ?? data.kind);

  /**
   * ⚠️ `data.data` IS ONLY UNWRAPPED WHEN A NAME WAS GIVEN. Plenty of
   * ordinary JSON has a top-level `data` key — an API response the
   * reader asked to see, most obviously — and unwrapping that on its own
   * would start hunting for widgets inside payloads nobody tagged.
   */
  const body = named && isObject(data.data) ? data.data : data;

  if (named && named !== "json") {
    const payload =
      named === "chart" ? normaliseChartPayload(body)
      : named === "diagram" ? normaliseDiagramPayload(body) // {nodes, edges} → mermaid
      : body;
    if (accepts(named, payload)) return { language: named, data: payload };
  }

  // Sniffed, in order of how distinctive the shape is.
  if (accepts("table", body)) return { language: "table", data: body };
  if (isFilledArray(body.series)) {
    const chart = normaliseChartPayload(body);
    if (accepts("chart", chart)) return { language: "chart", data: chart };
  }

  // Auto sometimes fences the weather card's bare place as ```json instead of ```weather.
  if (isBarePlace(body)) return { language: "weather", data: body };

  /**
   * ⚠️ `nodes` IS DELIBERATELY NOT SNIFFED, though SHAPES.chart accepts
   * it. A `nodes` array is ordinary in JSON that is just JSON — an AST,
   * a GraphQL response — and turning those into treemaps would be the
   * false positive this whole function is trying not to introduce. A
   * payload that really is a node chart can still say `"type":"sankey"`
   * and take the named path above.
   */
  return { language: "json", data };
}
