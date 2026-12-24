/**
 * Interactive answers (R2 O8, plan §3.3/§3.4): the `panel` card's data.
 * ------------------------------------------------------------------
 *   card.data = {title?, components: [...]}, each component one of
 *     chart   {type, data: {labels, series: [{name, values}]}, unit?}
 *     table   {columns: [{key, label, align?, format?}], rows ≤ 200}
 *     stats   {items: [{label, value, delta?}] ≤ 8}
 *     form    {id, fields: [{name, label, kind, options?, required?}] ≤ 12, submit_label}
 *     buttons {items: [{label, message}] ≤ 6}
 *     diagram {kind: flowchart|org_chart|mind_map|sankey, title?, nodes[1–60], edges[0–120]}  (T1 C3)
 *     verdict {claim, rating: true|false|partly_true|unclear, summary, sources[1–6]}   (T1 C3)
 *
 * The agent service checks components strictly before it sends them; the
 * web checks them again here and DROPS anything it doesn't know or that
 * doesn't fit (never renders it, never guesses). Panels never render HTML:
 * every string is shown as text.
 *
 * Client + server safe.
 */

import { z } from "zod";
import { tx } from "@/lib/i18n/translate";
import { msg } from "@/lib/i18n/msg";
import { lazyText } from "./lazy-text";

const label = z.string().trim().min(1).max(200);
const cellValue = z.union([z.string().max(2000), z.number(), z.boolean(), z.null()]);

export const PANEL_CHART_TYPES = ["bar", "line", "area", "pie", "scatter"];

export const PanelChart = z.object({
  component: z.literal("chart"),
  type: z.enum(PANEL_CHART_TYPES),
  title: z.string().max(200).optional(),
  data: z.object({
    labels: z.array(z.union([z.string().max(80), z.number()])).min(1).max(500),
    series: z.array(z.object({ name: z.string().max(80), values: z.array(z.number().nullable()).max(500) })).min(1).max(8),
  }),
  unit: z.string().max(16).optional(),
});

export const PanelTable = z.object({
  component: z.literal("table"),
  title: z.string().max(200).optional(),
  columns: z
    .array(z.object({ key: z.string().min(1).max(64), label, align: z.enum(["left", "right", "center"]).optional(), format: z.string().max(32).optional() }))
    .min(1)
    .max(20),
  rows: z.array(z.record(z.string(), cellValue)).max(200),
});

export const PanelStats = z.object({
  component: z.literal("stats"),
  title: z.string().max(200).optional(),
  items: z
    .array(z.object({ label, value: z.union([z.string().max(80), z.number()]), delta: z.union([z.string().max(24), z.number()]).optional() }))
    .min(1)
    .max(8),
});

export const FIELD_KINDS = ["text", "number", "select", "date", "checkbox"];
const Field = z
  .object({
    name: z.string().min(1).max(64),
    label,
    kind: z.enum(FIELD_KINDS),
    options: z.array(z.string().min(1).max(120)).min(1).max(50).optional(),
    required: z.boolean().optional(),
  })
  .refine((f) => f.kind !== "select" || Boolean(f.options?.length), { message: "a select needs options" });

export const PanelForm = z.object({
  component: z.literal("form"),
  id: z.string().min(1).max(64),
  title: z.string().max(200).optional(),
  fields: z.array(Field).min(1).max(12),
  submit_label: z.string().trim().min(1).max(40).optional(),
});

export const PanelButtons = z.object({
  component: z.literal("buttons"),
  items: z.array(z.object({ label: label.max(60), message: z.string().trim().min(1).max(2000) })).min(1).max(6),
});

/* ---------------- T1 C3: diagram and verdict ---------------- */

export const DIAGRAM_KINDS = ["flowchart", "org_chart", "mind_map", "sankey"];
const NODE_ID = z.string().min(1).max(40).regex(/^[A-Za-z0-9_-]+$/);

/**
 * The graph rules beyond shapes: unique ids, edges between existing nodes,
 * no self-edges; org_chart / mind_map are ONE tree (exactly one root, every
 * other node exactly one parent, all reachable); sankey needs a value on
 * every edge and no cycles. A flowchart may loop. → list of problems.
 */
export function diagramProblems(d) {
  const out = [];
  const ids = new Set();
  for (const n of d.nodes) {
    if (ids.has(n.id)) out.push(`duplicate node ${n.id}`);
    ids.add(n.id);
  }
  for (const e of d.edges) {
    if (!ids.has(e.from) || !ids.has(e.to)) out.push(`edge ${e.from}→${e.to} names a missing node`);
    if (e.from === e.to) out.push(`self-edge on ${e.from}`);
  }
  if (out.length) return out;
  const children = new Map(d.nodes.map((n) => [n.id, []]));
  const parents = new Map(d.nodes.map((n) => [n.id, 0]));
  for (const e of d.edges) {
    children.get(e.from).push(e.to);
    parents.set(e.to, parents.get(e.to) + 1);
  }
  if (d.kind === "org_chart" || d.kind === "mind_map") {
    const roots = d.nodes.filter((n) => parents.get(n.id) === 0);
    if (roots.length !== 1) out.push(`a ${d.kind} needs exactly one root (has ${roots.length})`);
    if (d.nodes.some((n) => parents.get(n.id) > 1)) out.push("a node has more than one parent");
    if (d.edges.length !== d.nodes.length - 1) out.push("not a single tree");
    if (!out.length) {
      const seen = new Set();
      const stack = [roots[0].id];
      while (stack.length) {
        const id = stack.pop();
        if (seen.has(id)) continue;
        seen.add(id);
        stack.push(...children.get(id));
      }
      if (seen.size !== d.nodes.length) out.push("not every node is in the tree");
    }
  }
  if (d.kind === "sankey") {
    if (d.edges.some((e) => !(typeof e.value === "number" && e.value > 0))) out.push("every sankey edge needs a value");
    // Cycle check (Kahn): a sankey must flow one way.
    const indeg = new Map(parents);
    const queue = [...indeg].filter(([, v]) => v === 0).map(([k]) => k);
    let done = 0;
    while (queue.length) {
      const id = queue.shift();
      done += 1;
      for (const c of children.get(id)) {
        indeg.set(c, indeg.get(c) - 1);
        if (indeg.get(c) === 0) queue.push(c);
      }
    }
    if (done !== d.nodes.length) out.push("a sankey can't loop");
  }
  return out;
}

export const PanelDiagram = z
  .object({
    component: z.literal("diagram"),
    kind: z.enum(DIAGRAM_KINDS),
    title: z.string().trim().max(80).optional(),
    nodes: z.array(z.object({ id: NODE_ID, label: z.string().trim().min(1).max(80), group: z.string().max(30).optional() })).min(1).max(60),
    edges: z.array(z.object({ from: NODE_ID, to: NODE_ID, label: z.string().max(40).optional(), value: z.number().finite().positive().optional() })).max(120).default([]),
  })
  .superRefine((d, ctx) => {
    for (const msg of diagramProblems(d)) ctx.addIssue({ code: "custom", message: msg });
  });

const httpUrl = z
  .string()
  .max(2000)
  .refine((u) => {
    try {
      const p = new URL(u).protocol;
      return p === "http:" || p === "https:";
    } catch {
      return false;
    }
  });

export const VERDICT_RATINGS = lazyText({
  true: msg("agents:lib.panel.verdict.true", "True"),
  false: msg("agents:lib.panel.verdict.false", "False"),
  partly_true: msg("agents:lib.panel.verdict.partlyTrue", "Partly true"),
  unclear: msg("agents:lib.panel.verdict.unclear", "Not clear"),
});

export const PanelVerdict = z.object({
  component: z.literal("verdict"),
  claim: z.string().trim().min(1).max(300),
  rating: z.enum(Object.keys(VERDICT_RATINGS)),
  summary: z.string().trim().min(1).max(600),
  sources: z.array(z.object({ title: z.string().trim().min(1).max(120), url: httpUrl, quote: z.string().max(300).default("") })).min(1).max(6),
});

/** Text shown in place of a diagram or verdict that failed the checks (never the raw data). */
export function droppedComponentText(name) {
  if (name === "diagram") return tx("agents:lib.panel.diagramDropped", "This diagram couldn't be drawn. Ask again to get it as a list of steps.");
  if (name === "verdict") return tx("agents:lib.panel.verdictDropped", "This fact check couldn't be shown. Ask again for the verdict and its sources.");
  return null;
}

export const PANEL_SCHEMAS = { chart: PanelChart, table: PanelTable, stats: PanelStats, form: PanelForm, buttons: PanelButtons, diagram: PanelDiagram, verdict: PanelVerdict };
/** Components that, when invalid, are replaced by plain text instead of vanishing (C3). */
const TEXT_ON_FAIL = new Set(["diagram", "verdict"]);
export const MAX_PANEL_COMPONENTS = 12;

/** `{component: "chart", …}`, `{kind: "chart", …}` or `{chart: {…}}` → [name, fields]. */
function unwrap(raw) {
  if (typeof raw.component === "string") return [raw.component, raw];
  // T1: diagram/verdict may name themselves by `type`; a diagram's own `kind`
  // (flowchart, org_chart…) is never read as a component name.
  if (raw.type === "diagram" || raw.type === "verdict") return [raw.type, raw];
  if (typeof raw.kind === "string") return [raw.kind, raw];
  const keys = Object.keys(raw);
  if (keys.length === 1 && Object.hasOwn(PANEL_SCHEMAS, keys[0]) && raw[keys[0]] && typeof raw[keys[0]] === "object") return [keys[0], raw[keys[0]]];
  return [null, raw];
}

/**
 * The components the card may draw, in order. The component's name comes
 * from `component` (or `kind`, or a one-key wrapper), never from `type`,
 * which is the chart's own type. Anything unknown or invalid is dropped.
 */
export function panelComponents(data) {
  const list = Array.isArray(data?.components) ? data.components : [];
  const out = [];
  for (const item of list.slice(0, MAX_PANEL_COMPONENTS)) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const [name, raw] = unwrap(item);
    const schema = name && Object.hasOwn(PANEL_SCHEMAS, name) ? PANEL_SCHEMAS[name] : null;
    if (!schema) continue;
    const parsed = schema.safeParse({ ...raw, component: name });
    if (parsed.success) out.push(parsed.data);
    else if (TEXT_ON_FAIL.has(name)) out.push({ component: "text", text: droppedComponentText(name) });
  }
  return out;
}

/** chart component → the chat chart widget's data. */
export function chartWidgetData(c) {
  const labels = c.data.labels.map((l) => String(l));
  return {
    type: c.type,
    ...(c.title ? { title: c.title } : {}),
    ...(c.unit ? { yLabel: c.unit } : {}),
    series: c.data.series.map((s) => ({ name: s.name, data: labels.map((x, i) => ({ x, y: s.values[i] ?? null })).filter((p) => p.y !== null) })),
  };
}

function formatCell(v, format) {
  if (v === null || v === undefined) return "";
  if (typeof v === "boolean") return v ? tx("agents:lib.panel.yes", "Yes") : tx("agents:lib.panel.no", "No");
  if (typeof v === "number" && Number.isFinite(v)) {
    const cur = /^currency:([A-Z]{3})$/.exec(format || "");
    try {
      if (cur) return new Intl.NumberFormat("en-US", { style: "currency", currency: cur[1] }).format(v);
    } catch {
      /* fall through */
    }
    if (format === "percent") return `${(v * 100).toLocaleString("en-US", { maximumFractionDigits: 1 })}%`;
    if (format === "integer") return Math.round(v).toLocaleString("en-US");
    if (format === "number") return v.toLocaleString("en-US", { maximumFractionDigits: 2 });
    return v.toLocaleString("en-US", { maximumFractionDigits: 6 });
  }
  return String(v);
}

/** table component → the chat table widget's data. */
export function tableWidgetData(c) {
  return {
    ...(c.title ? { title: c.title } : {}),
    columns: c.columns.map((col) => col.label),
    align: c.columns.map((col) => col.align || "left"),
    rows: c.rows.map((row) => c.columns.map((col) => formatCell(row[col.key], col.format))),
  };
}

/** stats component → the chat stats widget's data. */
export const statsWidgetData = (c) => ({ ...(c.title ? { title: c.title } : {}), items: c.items.map((i) => ({ label: i.label, value: String(i.value), ...(i.delta !== undefined ? { delta: i.delta } : {}) })) });

/** A form's values as text, field by field (empty optional fields left out). */
export function formValueText(field, value) {
  if (field.kind === "checkbox") return value ? "yes" : "no";
  return String(value ?? "").trim();
}

/** Missing required fields, by label. */
export function missingFields(form, values) {
  return form.fields.filter((f) => f.required && f.kind !== "checkbox" && !formValueText(f, values[f.name])).map((f) => f.label);
}

/**
 * The message a submitted form sends: "<form title>: field = value, …".
 * The title is the form's own, else the panel's, else "Form".
 */
export function formMessage(form, values, panelTitle) {
  const title = String(form.title || panelTitle || "Form").trim();
  const parts = form.fields
    .map((f) => {
      const text = formValueText(f, values[f.name]);
      if (!text && f.kind !== "checkbox") return null;
      return `${f.label} = ${text}`;
    })
    .filter(Boolean);
  return `${title}: ${parts.join(", ")}`.slice(0, 4000);
}

/** What a reload shows for a form already sent: the values kept on the card's state entry. */
export function sentValues(card, formId) {
  const v = card?.state_entry?.values?.[formId];
  return v && typeof v === "object" ? v : null;
}
