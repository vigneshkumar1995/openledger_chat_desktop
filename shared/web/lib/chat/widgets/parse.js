/**
 * Payload parsing for response widgets.
 * ------------------------------------------------------------------
 * A widget is a fenced block whose language names it and whose body is
 * JSON:
 *
 *     ```stats
 *     { "items": [{ "label": "Revenue", "value": "$1.2M" }] }
 *     ```
 *
 * ⚠️ NOTHING HERE MAY THROW. The body arrives one token at a time, so
 * for most of a streaming answer it is a JSON fragment —
 * `{"items":[{"lab` — and a parser that threw would take the message
 * down with it.
 *
 * ⚠️ TWO MODES, AND WHICH ONE APPLIES IS THE CALLER'S CALL.
 *
 * STRICT (the default) is the old behaviour: nothing renders until the
 * payload is complete AND the right shape, and the caller falls back to
 * the plain code block. This is what a FINISHED message uses, so
 * genuinely malformed JSON still degrades to the block it always did.
 *
 * PARTIAL is for a run still streaming. It reads as much of the fragment
 * as is complete (see partial-json.js) so a table is a table from its
 * first finished row instead of sitting as raw JSON and swapping at the
 * end — the flash this pairing removes.
 *
 * Why fenced blocks rather than tool calls: only 8 of the gateway's 53
 * chat models support function calling, and NONE of the nine deployments
 * behind Auto do. A widget system built on tools would be invisible on
 * the default model. Text is the one channel every model has.
 */

import { parsePartialJson } from "./partial-json";
import { normaliseDiagramPayload } from "./diagram-normalise";
import {
  parseCsv,
  parseJsonl,
  parseKeyValues,
  parseMarkdownList,
  parseMarkdownTable,
  parseXml,
  parseYaml,
} from "./formats";

/** JSON.parse that answers `null` instead of throwing. */
export function safeJson(text) {
  if (typeof text !== "string") return null;
  const trimmed = text.trim();
  if (!trimmed) return null;
  // Cheap early-out for the streaming case, so a long answer is not
  // re-parsing a growing fragment on every token.
  const last = trimmed[trimmed.length - 1];
  if (last !== "}" && last !== "]") return null;
  try {
    return JSON.parse(trimmed);
  } catch {
    return null;
  }
}

const isObject = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
const isFilledArray = (v) => Array.isArray(v) && v.length > 0;

/** Strings only, and short enough that a hostile label cannot break out. */
export function text(value, max = 200) {
  return clamp(stringify(value), max);
}

const clamp = (s, max) => (s.length > max ? `${s.slice(0, max)}…` : s);

/**
 * Anything a model might send where a string was expected, as something
 * a reader can actually read.
 *
 * ⚠️ `String(value)` IS THE BUG THIS REPLACES. An object went through it
 * as the literal text "[object Object]", which is what a table's header
 * row renders when the model sends `columns: [{…}, {…}]` instead of
 * plain strings — seen in a real answer, two columns both reading
 * "[object Object]". Models do this routinely: asked for a list of
 * column names they sometimes send `{"label": "Revenue"}` objects.
 *
 * So the common text-bearing keys are tried first, which recovers the
 * value the model meant; failing that the object is shown as compact
 * JSON, which is ugly but TRUE and lets the reader see what arrived.
 * Nothing here throws — a circular structure falls through to "".
 */
const TEXT_KEYS = ["label", "name", "title", "text", "value"];

function stringify(value) {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (Array.isArray(value)) {
    return value.map((v) => stringify(v)).filter(Boolean).join(", ");
  }
  if (typeof value === "object") {
    for (const key of TEXT_KEYS) {
      const candidate = value[key];
      if (typeof candidate === "string" && candidate.trim()) return candidate;
      if (typeof candidate === "number" || typeof candidate === "boolean") return String(candidate);
    }
    try {
      const json = JSON.stringify(value);
      // "{}" tells the reader nothing a blank cell does not.
      return json && json !== "{}" ? json : "";
    } catch {
      return "";
    }
  }
  // Symbols and functions have no sensible reading; a blank cell beats
  // "function () { [native code] }".
  return "";
}

/** A finite number, or null. Model output is not to be trusted as numeric. */
export function num(value) {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : null;
}

/**
 * Shape guards. Each answers "can the widget render this?" — deliberately
 * permissive about extra keys (a model will add them) and strict about
 * the ones that are actually read.
 */
/**
 * Kinds whose data is NODES, not points.
 *
 * ⚠️ THESE ARE NOT STREAMED. Every other family grows point by point and
 * a partial reading is simply a shorter chart. A half-arrived tree or
 * sankey is different in kind: missing links redistribute the flows and
 * missing children change every parent's size, so the incomplete render
 * is not a smaller version of the answer — it is a different, wrong one.
 * parseWidget withholds them until the payload is complete.
 *
 * Declared HERE rather than beside the chart builder to keep the import
 * graph acyclic: echarts-option.js already depends on this file for num
 * and text, so the reverse edge would have made a cycle.
 */
export const NODE_TYPES = new Set(["treemap", "sunburst", "tree", "sankey", "graph"]);

export const SHAPES = {
  table: (d) =>
    isObject(d) && isFilledArray(d.columns) && Array.isArray(d.rows),

  /**
   * `type` is checked against CHART_TYPES rather than a literal list, so
   * adding a chart kind cannot leave the guard behind and silently
   * refuse the payloads the builder can now draw. A MISSING or unknown
   * type is allowed through: buildChartOption infers one from the shape
   * of the data, which is better than showing raw JSON because the model
   * omitted a field.
   */
  chart: (d) =>
    isObject(d) &&
    (d.type === undefined || typeof d.type === "string") &&
    // Two shapes: point series, or nodes. A sankey/graph also needs its
    // links, or there is nothing to draw between the nodes.
    (isFilledArray(d.nodes)
      ? d.type !== "sankey" && d.type !== "graph"
        ? true
        : isFilledArray(d.links)
      : isFilledArray(d.series) &&
        d.series.every((s) => isObject(s) && isFilledArray(s.data))),

  stats: (d) => isObject(d) && isFilledArray(d.items),

  alert: (d) =>
    isObject(d) &&
    typeof d.message === "string" &&
    d.message.trim().length > 0,

  /* ---- card lists: same shape, different chrome ---- */
  news: (d) => isObject(d) && isFilledArray(d.items),
  search: (d) => isObject(d) && isFilledArray(d.items),
  products: (d) => isObject(d) && isFilledArray(d.items),
  restaurants: (d) => isObject(d) && isFilledArray(d.items),
  hotels: (d) => isObject(d) && isFilledArray(d.items),
  vehicles: (d) => isObject(d) && isFilledArray(d.items),
  link: (d) => isObject(d) && (typeof d.url === "string" || typeof d.title === "string"),

  /* ---- detail cards: a headline value plus attributes ---- */
  /* A bare place is what the prompt asks for: WeatherWidget fetches its readings. */
  weather: (d) =>
    isObject(d) &&
    (d.current || isFilledArray(d.forecast) || (typeof d.location === "string" && d.location.trim().length > 0)),
  finance: (d) => isObject(d) && isFilledArray(d.items),
  location: (d) => isObject(d) && (typeof d.name === "string" || typeof d.address === "string"),
  map: (d) => isObject(d) && (isFilledArray(d.markers) || typeof d.center === "string"),
  profile: (d) => isObject(d) && typeof d.name === "string" && d.name.trim().length > 0,
  document: (d) => isObject(d) && typeof d.name === "string",

  /**
   * Follow-up questions the reader can click.
   *
   * A BARE ARRAY is accepted alongside `{items:[…]}` because the payload
   * is genuinely just a list of strings, and every model asked for one
   * writes `["a","b"]` at least as often as it wraps it. Rejecting the
   * natural shape would drop the widget to a raw code block for no
   * reason a reader could understand.
   */
  suggestions: (d) => isFilledArray(d) || (isObject(d) && isFilledArray(d.items)),

  /* ---- lists ---- */
  list: (d) => isObject(d) && isFilledArray(d.items),
  timeline: (d) => isObject(d) && isFilledArray(d.events),
  /**
   * Anything structured. Deliberately the loosest guard here: a tree
   * exists to show whatever arrived, so demanding named fields would
   * defeat it. `json` has the same guard and a different fence — the
   * two are one payload seen two ways, raw versus navigable.
   */
  tree: (d) => isObject(d) || isFilledArray(d),
  preview: (d) =>
    (isObject(d) && isFilledArray(d.columns) && Array.isArray(d.rows)) ||
    isObject(d) ||
    isFilledArray(d),
  comparison: (d) => isObject(d) && isFilledArray(d.columns) && Array.isArray(d.rows),
  checklist: (d) => isObject(d) && isFilledArray(d.items),
  calendar: (d) => isObject(d) && isFilledArray(d.events),

  /* ---- developer ---- */
  terminal: (d) =>
    isObject(d) && (typeof d.command === "string" || typeof d.output === "string"),
  toolresult: (d) => isObject(d) && (d.result !== undefined || typeof d.name === "string"),

  /* ---- media ---- */
  audio: (d) => isObject(d) && typeof d.src === "string" && d.src.length > 0,

  /**
   * The offer to generate a video, shown when Auto is asked for one.
   *
   * ⚠️ THE PAYLOAD CARRIES A PROMPT AND NOTHING ELSE, DELIBERATELY. The
   * model it would run is fixed in the widget, not read from here: any
   * model can emit any fence, and a payload that could NAME the model to
   * spend on would let a stray one nominate the most expensive video
   * model in the catalogue. A prompt is the only field whose worst case
   * is a video of the wrong thing, which the reader sees before clicking.
   */
  videosuggestion: (d) =>
    isObject(d) && typeof d.prompt === "string" && d.prompt.trim().length > 0,

  /* ---- utility ---- */
  time: (d) => isObject(d) && (isFilledArray(d.zones) || typeof d.timezone === "string"),
  json: (d) => isObject(d),
  diagram: (d) =>
    isObject(d) &&
    typeof (d.code ?? d.chart ?? d.diagram) === "string" &&
    String(d.code ?? d.chart ?? d.diagram).trim().length > 0,

  /* ---- interactive ---- */
  form: (d) => isObject(d) && isFilledArray(d.fields),
  confirmation: (d) =>
    isObject(d) && (typeof d.message === "string" || typeof d.title === "string"),
  calculator: (d) => isObject(d) && isFilledArray(d.rows),
};


/* ------------------------------------------------------------------ */
/*  Bodies that are not JSON                                          */
/* ------------------------------------------------------------------ */

/**
 * ⚠️ A MODEL ASKED FOR A TABLE DOES NOT RELIABLY ANSWER IN JSON. It may
 * answer with a markdown table, with CSV, or with one object per line —
 * every one of them a fair reading of the request. Only JSON rendered,
 * so the rest fell through to a code block and the reader was shown the
 * raw text of the table they had asked to see drawn.
 *
 * So each widget carries an ORDERED chain of readings. JSON is always
 * first, because it is what the prompt asks for and the only one that
 * can carry a title, alignment and every optional field. The looser
 * formats follow, and each one still has to satisfy the same shape guard
 * as JSON does — the guards remain the only thing that decides what may
 * render, so a mis-read body degrades to the code block rather than to a
 * garbled widget.
 *
 * The adapters below turn a format's own structure into the shape the
 * widget already expects. They add no new shapes: `table` from CSV is
 * the same `{columns, rows}` a JSON table would have been.
 */

/** [{a:1,b:2}, …] → {columns:["a","b"], rows:[[1,2], …]} */
function tableFromObjects(rows) {
  if (!isFilledArray(rows) || !rows.every(isObject)) return null;
  // Union of keys in first-seen order: models drop optional fields on
  // some rows, and a header built from row 0 alone would lose columns.
  const columns = [];
  for (const row of rows) for (const k of Object.keys(row)) if (!columns.includes(k)) columns.push(k);
  if (!columns.length) return null;
  return { columns, rows: rows.map((r) => columns.map((c) => r[c] ?? "")) };
}

/**
 * {columns, rows} → chart series, first column as the x axis.
 *
 * `bar` because it is the one type that is never WRONG: a bar chart of
 * anything is readable, where a pie of negative numbers or a line over
 * unordered categories misleads. JSON that names its own type is
 * unaffected — this only runs when the body never said.
 */
function chartFromTable(table) {
  if (!table || !isFilledArray(table.columns) || !isFilledArray(table.rows)) return null;
  const [xName, ...valueColumns] = table.columns;
  if (!valueColumns.length) return null;
  const series = valueColumns
    .map((name, i) => ({
      name,
      data: table.rows
        .map((r) => ({ x: text(r[0]), y: num(r[i + 1]) }))
        .filter((p) => p.y !== null),
    }))
    .filter((s) => s.data.length > 0);
  if (!series.length) return null;
  void xName;
  return { type: "bar", series };
}

/* ------------------------------------------------------------------ */
/*  Charts written as a raw ECharts option                            */
/* ------------------------------------------------------------------ */

/**
 * Can the chart widget READ this point?
 *
 * Every reader in echarts-option.js and chart-widget.js pulls the
 * category from `p.x ?? p.label ?? p.date` and the value from
 * `p.y ?? p.value`. A point that answers none of those is invisible to
 * all of them.
 */
const readablePoint = (p) =>
  isObject(p) && (p.x !== undefined || p.label !== undefined || p.date !== undefined);

/** The category axis, wherever the payload happened to put it. */
function categoriesOf(d) {
  const axis = Array.isArray(d.xAxis) ? d.xAxis[0] : d.xAxis;
  for (const source of [d.categories, d.labels, axis?.data, axis?.categories]) {
    if (isFilledArray(source)) return source.map((c) => text(c, 40));
  }
  return [];
}

/**
 * One ECharts datum, as a point we can read.
 *
 * ECharts accepts a bare number, a `[x, y]` pair, and `{value}` with the
 * value itself being either — plus `{name, value}` for the pie family.
 * All four turn up in model output.
 */
function pointFrom(raw, index, categories) {
  const fallback = categories[index] ?? String(index + 1);
  if (typeof raw === "number" || typeof raw === "string") {
    const y = num(raw);
    return y === null ? null : { x: fallback, y };
  }
  if (Array.isArray(raw)) {
    const y = num(raw[1]);
    return y === null ? null : { x: text(raw[0], 40) || fallback, y };
  }
  if (isObject(raw)) {
    const value = raw.value;
    if (Array.isArray(value)) {
      const y = num(value[1]);
      return y === null ? null : { x: text(value[0], 40) || fallback, y };
    }
    const y = num(value);
    if (y === null) return null;
    return { x: text(raw.name, 40) || fallback, y };
  }
  return null;
}

/**
 * A raw ECharts option, turned into the payload the chart widget reads.
 *
 * ⚠️ OUR CHART WIDGET *IS* ECHARTS, WHICH IS EXACTLY WHY THIS WAS
 * CONFUSING. It draws with ECharts but takes our own shape —
 * `{series:[{name,data:[{x,y}]}]}` — and a model that knows the library
 * writes the library's own option instead: categories on `xAxis.data`
 * and bare numbers in `series[].data`.
 *
 * ⚠️ THAT PAYLOAD ALREADY PASSED THE SHAPE GUARD, AND THAT IS THE BUG.
 * SHAPES.chart asks only that each series have a filled `data` array,
 * which `[120, 200, 150]` satisfies — so the widget accepted it and then
 * drew NOTHING, because every reader looks for `x` and `y` that are not
 * there. An empty card is worse than the code block it replaced: the
 * reader loses the numbers entirely instead of seeing them unrendered.
 *
 * ⚠️ IT ONLY FIRES ON PAYLOADS THAT CANNOT RENDER TODAY. If ANY point
 * anywhere answers x/label/date, the payload is already readable and is
 * returned untouched — so this cannot rewrite a chart that works. And
 * when conversion yields nothing usable the series come back empty, the
 * guard then REJECTS the payload, and the block degrades to the code
 * block it always had. Both outcomes beat the silent empty chart.
 */
export function normaliseChartPayload(d) {
  if (!isObject(d)) return d;
  // Node families (treemap, sankey, graph…) carry nodes/links, not
  // points; they have nothing to do with this shape.
  if (isFilledArray(d.nodes)) return d;
  if (!isFilledArray(d.series)) return d;
  if (!d.series.every((s) => isObject(s) && isFilledArray(s.data))) return d;
  if (d.series.some((s) => s.data.some(readablePoint))) return d;

  const categories = categoriesOf(d);
  const series = d.series.map((s) => ({
    ...s,
    data: s.data.map((p, i) => pointFrom(p, i, categories)).filter(Boolean),
  }));

  /**
   * ECharts names the kind per series; ours names it once at the top.
   * Only adopted when every series agrees — a genuine combo keeps its
   * per-series `type`, which the builder already supports.
   */
  const kinds = new Set(series.map((s) => (typeof s.type === "string" ? s.type : "")));
  const single = kinds.size === 1 ? [...kinds][0] : "";

  return {
    ...d,
    ...(d.type === undefined && single ? { type: single } : {}),
    // ECharts puts the heading at title.text; ours reads a plain string.
    ...(typeof d.title?.text === "string" ? { title: d.title.text } : {}),
    series,
  };
}

const asList = (items) => (isFilledArray(items) ? { items } : null);

/**
 * Readings to try, in order, per widget. A language with no entry here
 * is JSON-only, exactly as it was.
 */
const CHAINS = {
  table: [
    (t, o) => tableFromObjects(parseJsonl(t, o)),
    // ⚠️ MARKDOWN BEFORE CSV. A pipe table IS valid one-column CSV, so
    // with CSV first every markdown table was read as a single column
    // of "| US | 37% |" strings. Markdown demands its |---| rule row,
    // which makes it the more specific reading — so it goes first.
    (t, o) => parseMarkdownTable(t, o),
    (t, o) => parseCsv(t, o),
  ],
  comparison: [(t, o) => parseMarkdownTable(t, o), (t, o) => parseCsv(t, o)],
  chart: [
    (t, o) => chartFromTable(parseMarkdownTable(t, o)),
    (t, o) => chartFromTable(parseCsv(t, o)),
    (t, o) => chartFromTable(tableFromObjects(parseJsonl(t, o))),
  ],
  stats: [(t, o) => asList(parseKeyValues(t, o))],
  list: [
    (t, o) => asList(parseJsonl(t, o)),
    (t, o) => asList(parseMarkdownList(t, o)),
  ],
  json: [(t, o) => { const v = parseJsonl(t, o); return v ? { value: v } : null; }],
  tree: [(t, o) => parseYaml(t, o), (t, o) => parseXml(t, o)],
  /**
   * Tabular readings FIRST: CSV and flat JSONL are unreadable as a tree,
   * and both produce {columns, rows}, which is the signal PreviewWidget
   * uses to draw a table instead. YAML and XML fall through to the tree.
   */
  preview: [
    // ⚠️ JSONL BEFORE CSV. A JSON object contains commas, so CSV happily
    // reads `{"id":1,"name":"a.txt"}` as two cells and produces a table
    // whose headers are JSON fragments. Each JSONL line has to be valid
    // JSON, which makes it the stricter reading — so it goes first.
    (t, o) => tableFromObjects(parseJsonl(t, o)),
    (t, o) => parseCsv(t, o),
    (t, o) => parseYaml(t, o),
    (t, o) => parseXml(t, o),
  ],
  timeline: [
    (t, o) => { const v = parseJsonl(t, o); return isFilledArray(v) ? { events: v } : null; },
    // "2024-03 — Launched" reads as date/title through the same
    // key-value parser the stats widget uses.
    (t, o) => {
      const pairs = parseKeyValues(t, o);
      return isFilledArray(pairs)
        ? { events: pairs.map((kv) => ({ date: kv.label, title: kv.value })) }
        : null;
    },
  ],
  checklist: [(t, o) => asList((parseMarkdownList(t, o) || []).map((label) => ({ label, done: false })))],
  /*
   * A mermaid body is already the diagram; it needs no wrapper.
   * ⚠️ EXCEPT A JSON BODY, WHICH IS NEVER MERMAID (mermaid never opens
   * with `{` or `[`). Wrapping it sent JSON to mermaid as text — the
   * "Syntax error in text" bomb and a card of raw JSON. A JSON body is
   * read by the JSON pass above (graph shapes via normaliseDiagramPayload)
   * or falls back to a plain json code block.
   */
  diagram: [(t) => {
    const body = typeof t === "string" ? t.trim() : "";
    return body && !/^[{[]/.test(body) ? { code: body } : null;
  }],
};

// Every card list reads the same way, so they share one chain.
for (const language of ["news", "search", "products", "restaurants", "hotels", "vehicles", "calendar"]) {
  CHAINS[language] = [(t, o) => asList(parseJsonl(t, o))];
}
CHAINS.calendar = [(t, o) => { const v = parseJsonl(t, o); return isFilledArray(v) ? { events: v } : null; }];

/**
 * Only ever hand a real http(s) URL to an href or an <img src>.
 *
 * These strings are written by a language model, so `javascript:` and
 * `data:` are both reachable from a prompt. Anything else returns null
 * and the caller renders plain text instead of a link.
 */
export function safeUrl(value) {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!/^https?:\/\//i.test(trimmed)) return null;
  try {
    return new URL(trimmed).toString();
  } catch {
    return null;
  }
}

/**
 * @param {string} language - the fence tag
 * @param {string} code - the fence body so far
 * @param {{ partial?: boolean }} [options] - `partial` while the message
 *   is still streaming; see the note up top for why it is not the
 *   default.
 * @returns {object|null} the payload, or null when it is not (yet) usable
 */
export function parseWidget(language, code, { partial = false } = {}) {
  const guard = SHAPES[language];
  if (!guard) return null;

  /**
   * ⚠️ NORMALISE BEFORE THE GUARD, NOT AFTER IT. A raw ECharts option
   * PASSES SHAPES.chart as written and then draws nothing, so a check
   * that ran after acceptance would never see it — see
   * normaliseChartPayload. Applied to every reading (JSON, the chains
   * and the YAML last resort) so one shape cannot be fixed on one path
   * and broken on another.
   */
  const normalise =
    language === "chart" ? normaliseChartPayload
    : language === "diagram" ? normaliseDiagramPayload
    : (d) => d;

  const accepts = (data) => {
    if (!data) return null;
    try {
      const candidate = normalise(data);
      return guard(candidate) ? candidate : null;
    } catch {
      return null;
    }
  };

  /**
   * ⚠️ A HALF-ARRIVED TREE OR SANKEY IS NOT A SHORTER CHART, IT IS A
   * DIFFERENT ONE. Every point-series family grows a point at a time, so
   * a partial reading is simply less of the same picture. Node families
   * do not behave that way: a missing link redistributes every flow, and
   * a missing child changes the size of every ancestor. Rendering that
   * mid-stream would show numbers that are wrong rather than incomplete,
   * so they are withheld until the payload is whole — the same call made
   * for YAML and XML in formats.js.
   */
  const withheld = (data) =>
    partial && language === "chart" && data && NODE_TYPES.has(data.type);

  // JSON first, always — see the note on CHAINS for why.
  const asJson = accepts(partial ? parsePartialJson(code) : safeJson(code));
  if (asJson) return withheld(asJson) ? null : asJson;

  for (const read of CHAINS[language] || []) {
    let candidate = null;
    try {
      candidate = read(code, { partial });
    } catch {
      continue;
    }
    const usable = accepts(candidate);
    if (usable) return usable;
  }

  /**
   * LAST RESORT: the relaxed object notation models actually write.
   *
   * ⚠️ THIS IS THE ONE THAT WAS MISSING, AND IT COST EVERY WIDGET.
   * Models do not reliably emit strict JSON in a widget fence. A real
   * answer, measured 2026-11-14, came back as a perfectly good chart
   * written YAML-style — unquoted keys and no outer braces:
   *
   *     type: line
   *     title: Ethereum Price History (November 2026)
   *     series: [ { name: "ETH-USD", data: [ {x: "2026-10-31", y: 2252.75} ] } ]
   *
   * `parseYaml` reads that exactly, and the result passes SHAPES.chart —
   * but it was wired only to `tree` and `preview`, so `chart` had no
   * reader for it and the answer fell back to a code block. Worse, that
   * block is LABELLED `json` (see FALLBACK_LANGUAGE in
   * components/chat/widgets/index.jsx), which makes the model look like
   * it used the wrong fence when it did not.
   *
   * ⚠️ IT GOES LAST, NOT IN THE CHAINS. A markdown table is also valid
   * YAML-ish text; reading it as YAML first would turn `table`'s pipe
   * rows into nonsense. Everything specific gets its turn before this.
   *
   * ⚠️ AND THE SHAPE GUARD STILL DECIDES. This only widens what can be
   * READ, never what is accepted — a YAML document of the wrong shape
   * still falls through to the code block exactly as before.
   *
   * ⚠️ NOT FOR `json`, WHOSE GUARD IS `isObject`. It accepts anything,
   * so adding YAML there would silently turn every ```json block of
   * YAML-ish text into a JSON-viewer widget — a change to blocks that
   * are not widgets at all. `diagram` is mermaid and its own chain
   * always matches first, so it never reaches this line.
   *
   * parseYaml returns null while `partial`, so streaming is untouched:
   * the skeleton holds the window and the widget lands when the fence
   * closes.
   */
  if (language !== "json" && language !== "diagram") {
    let fromYaml = null;
    try {
      fromYaml = parseYaml(code, { partial });
    } catch {
      fromYaml = null;
    }
    const usable = accepts(fromYaml);
    if (usable) return withheld(usable) ? null : usable;
  }

  return null;
}
