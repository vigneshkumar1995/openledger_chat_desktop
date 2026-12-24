/**
 * A diagram sent as a graph, turned into the mermaid the widget draws.
 *
 * The prompt asks for `{title, code: "<mermaid>"}`, but models also send
 * the structure itself:
 *
 *   {"title":"Is n prime?","kind":"flowchart",
 *    "nodes":[{"id":"start","label":"Start"}, …],
 *    "edges":[{"from":"start","to":"check","label":"yes"}, …]}
 *
 * ⚠️ THAT SHAPE USED TO BE HANDED TO MERMAID AS TEXT. It has no `code`,
 * so SHAPES.diagram rejected it, and the diagram chain then wrapped the
 * whole JSON body as `{code}`. Mermaid failed on it, its "Syntax error"
 * bomb leaked onto the page, and the card printed the raw JSON.
 *
 * ⚠️ ONLY FIRES WHEN THERE IS NO MERMAID ALREADY. A payload carrying a
 * `code`/`chart`/`diagram` string is returned untouched, so this cannot
 * rewrite a diagram that renders today, unless that string is itself the
 * `{nodes, edges}` graph as JSON (mermaid text never starts with "{").
 *
 * ⚠️ IDS ARE RENAMED, NOT CLEANED. Mermaid reserves words a model will
 * happily use as ids (`end` closes a subgraph and breaks the whole
 * flowchart), and ids can hold spaces or punctuation. Every node gets
 * n0, n1, … in order; the model's id only ever appears inside a quoted
 * label.
 */

const MAX_NODES = 200;
const MAX_EDGES = 400;
const MAX_LABEL = 200;
const DIRECTIONS = new Set(["TD", "TB", "BT", "LR", "RL"]);

const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const firstArray = (d, keys) => keys.map((k) => d[k]).find((v) => Array.isArray(v) && v.length > 0);
const firstText = (o, keys) => {
  for (const k of keys) {
    const v = o?.[k];
    if (typeof v === "string" && v.trim()) return v.trim();
    if (typeof v === "number" && Number.isFinite(v)) return String(v);
  }
  return "";
};

/**
 * Text that is safe inside mermaid's `"…"`. Quotes and pipes become
 * mermaid entities; backticks would switch the label into markdown-string
 * mode; newlines would end the statement.
 */
export function mermaidLabel(value) {
  return String(value)
    .replace(/[\r\n\t]+/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim()
    .slice(0, MAX_LABEL)
    .replace(/"/g, "#quot;")
    .replace(/\|/g, "#124;")
    .replace(/`/g, "'");
}

function shapeOf(node) {
  const kind = firstText(node, ["shape", "type", "kind"]).toLowerCase();
  if (/decision|condition|diamond|question|choice|rhombus/.test(kind)) return ["{", "}"];
  if (/start|end|terminal|terminator|stadium|stop|begin|finish/.test(kind)) return ["([", "])"];
  if (/round|rounded|process-round/.test(kind)) return ["(", ")"];
  if (/circle/.test(kind)) return ["((", "))"];
  if (/database|db|cylinder|store/.test(kind)) return ["[(", ")]"];
  return ["[", "]"];
}

function directionOf(d) {
  const raw = firstText(d, ["direction", "orientation", "layout", "rankdir"]).toUpperCase();
  if (DIRECTIONS.has(raw)) return raw === "TB" ? "TD" : raw;
  if (/LEFT|HORIZONTAL/.test(raw)) return "LR";
  return "TD";
}

/**
 * Mermaid flowchart text for a `{nodes, edges}` graph, or "" when the
 * payload holds nothing drawable.
 */
export function graphToMermaid(d) {
  if (!isObject(d)) return "";
  const nodes = firstArray(d, ["nodes", "steps", "vertices"]) || [];
  const edges = firstArray(d, ["edges", "links", "connections", "arrows", "transitions"]) || [];
  if (!nodes.length && !edges.length) return "";

  const ids = new Map(); // model id → n<i>
  const lines = [];
  const declare = (rawId, node) => {
    const key = String(rawId);
    if (ids.has(key)) return ids.get(key);
    if (ids.size >= MAX_NODES) return null;
    const id = `n${ids.size}`;
    ids.set(key, id);
    const label = mermaidLabel(firstText(node, ["label", "text", "name", "title"]) || key);
    const [open, close] = shapeOf(node);
    lines.push(`  ${id}${open}"${label || " "}"${close}`);
    return id;
  };

  nodes.forEach((node, i) => {
    if (isObject(node)) declare(firstText(node, ["id", "key", "name", "label"]) || `#${i}`, node);
    else if (typeof node === "string" && node.trim()) declare(node.trim(), { label: node });
  });

  let drawn = 0;
  for (const edge of edges) {
    if (drawn >= MAX_EDGES) break;
    if (!isObject(edge)) continue;
    const from = firstText(edge, ["from", "source", "start", "src", "parent"]);
    const to = firstText(edge, ["to", "target", "end", "dst", "child"]);
    if (!from || !to) continue;
    const a = declare(from, { label: from });
    const b = declare(to, { label: to });
    if (!a || !b) continue;
    const label = mermaidLabel(firstText(edge, ["label", "text", "condition", "name"]));
    lines.push(label ? `  ${a} -->|"${label}"| ${b}` : `  ${a} --> ${b}`);
    drawn += 1;
  }

  if (!ids.size) return "";
  return [`flowchart ${directionOf(d)}`, ...lines].join("\n");
}

function parsedObject(text) {
  if (!text.startsWith("{")) return null;
  try {
    const parsed = JSON.parse(text);
    return isObject(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/** Gives a graph-shaped diagram payload, or one whose `code` is that graph as JSON text, the mermaid the widget reads. */
export function normaliseDiagramPayload(d) {
  if (!isObject(d)) return d;
  const existing = d.code ?? d.chart ?? d.diagram;
  if (typeof existing === "string" && existing.trim()) {
    const code = graphToMermaid(parsedObject(existing.trim()));
    return code ? { ...d, code } : d;
  }
  const code = graphToMermaid(d);
  return code ? { ...d, code } : d;
}
