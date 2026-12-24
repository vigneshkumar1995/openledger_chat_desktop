/**
 * A checked `diagram` panel component (panel.js PanelDiagram) → an ECharts
 * option fragment for components/chat/widgets/echart.jsx (T1 C3). Pure.
 *
 *   flowchart  `graph`, laid out in layers (longest path from the starts;
 *              loops allowed), arrows and edge labels
 *   org_chart  `tree`, top to bottom
 *   mind_map   `tree`, left to right
 *   sankey     `sankey`
 *
 * Nodes are keyed by id (labels may repeat); the label is shown through a
 * formatter. Colours come from the resolved token theme only.
 */


/**
 * Tooltip text goes into the page as HTML (ECharts sets innerHTML for a
 * function formatter's return value), and every label here is model-written,
 * so it is escaped. Canvas labels need no escaping.
 */
const esc = (s) =>
  String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
const ROW_H = 64;
const FLOW_PAD = 24;
const FLOW_HALF_W = 300;

/**
 * Layer per node id for a flowchart: longest path from the start nodes, with
 * loop-back edges ignored. Linear time: one iterative depth-first pass marks the
 * edges that close a loop, then a topological pass over the rest.
 */
export function flowLayers(d) {
  const ids = d.nodes.map((n) => n.id);
  const out = new Map(ids.map((id) => [id, []]));
  const indeg = new Map(ids.map((id) => [id, 0]));
  for (const e of d.edges) if (out.has(e.from) && out.has(e.to)) out.get(e.from).push(e.to);
  for (const e of d.edges) if (out.has(e.from) && out.has(e.to)) indeg.set(e.to, indeg.get(e.to) + 1);
  let starts = ids.filter((id) => indeg.get(id) === 0);
  if (!starts.length && ids.length) starts = [ids[0]];
  // 0 = unseen, 1 = on the current path, 2 = done. An edge into a node on the path closes a loop.
  const state = new Map();
  const forward = new Map(ids.map((id) => [id, []]));
  for (const root of [...starts, ...ids]) {
    if (state.get(root)) continue;
    const stack = [[root, 0]];
    state.set(root, 1);
    while (stack.length) {
      const top = stack[stack.length - 1];
      const [id, i] = top;
      const nexts = out.get(id);
      if (i >= nexts.length) {
        state.set(id, 2);
        stack.pop();
        continue;
      }
      top[1] = i + 1;
      const next = nexts[i];
      const st = state.get(next) || 0;
      if (st === 1) continue; // loop back: not used for layering
      forward.get(id).push(next);
      if (st === 0) {
        state.set(next, 1);
        stack.push([next, 0]);
      }
    }
  }
  const deg = new Map(ids.map((id) => [id, 0]));
  for (const id of ids) for (const n of forward.get(id)) deg.set(n, deg.get(n) + 1);
  const layer = new Map(ids.map((id) => [id, 0]));
  const queue = ids.filter((id) => deg.get(id) === 0);
  for (let q = 0; q < queue.length; q++) {
    const id = queue[q];
    for (const n of forward.get(id)) {
      layer.set(n, Math.max(layer.get(n), layer.get(id) + 1));
      deg.set(n, deg.get(n) - 1);
      if (deg.get(n) === 0) queue.push(n);
    }
  }
  return layer;
}

function flowShape(d) {
  const layers = flowLayers(d);
  const perLayer = new Map();
  for (const l of layers.values()) perLayer.set(l, (perLayer.get(l) || 0) + 1);
  const depth = Math.max(0, ...layers.values()) + 1;
  const widest = Math.max(1, ...perLayer.values());
  return { layers, perLayer, depth, widest };
}

function treeData(d) {
  const kids = new Map(d.nodes.map((n) => [n.id, []]));
  const hasParent = new Set();
  for (const e of d.edges) {
    kids.get(e.from).push(e.to);
    hasParent.add(e.to);
  }
  const label = new Map(d.nodes.map((n) => [n.id, n.label]));
  const build = (id) => ({ name: label.get(id), id, children: kids.get(id).map(build) });
  const root = d.nodes.find((n) => !hasParent.has(n.id));
  return root ? [build(root.id)] : [];
}

/** A flat text form of the diagram (the table/text view, and for screen readers). */
export function diagramLines(d) {
  const label = new Map(d.nodes.map((n) => [n.id, n.label]));
  if (!d.edges.length) return d.nodes.map((n) => n.label);
  return d.edges.map((e) => `${label.get(e.from)} → ${label.get(e.to)}${e.label ? ` (${e.label})` : ""}${typeof e.value === "number" ? `: ${e.value}` : ""}`);
}

export function diagramHeight(d) {
  if (d.kind === "flowchart") {
    // Sized so rows keep their full spacing: the chart fits positions to the box but
    // not the boxes themselves, so a shorter box would make them overlap.
    const { depth } = flowShape(d);
    return Math.max(220, (depth - 1) * ROW_H + FLOW_PAD * 2 + 36);
  }
  return Math.min(640, Math.max(260, d.nodes.length * 26));
}

export function diagramOption(d, theme) {
  const label = new Map(d.nodes.map((n) => [n.id, n.label]));
  const groups = [...new Set(d.nodes.map((n) => n.group).filter(Boolean))];
  const colorOf = (n) => theme.palette[(n.group ? groups.indexOf(n.group) : 0) % theme.palette.length];
  const text = { color: theme.text, fontSize: 11 };

  if (d.kind === "org_chart" || d.kind === "mind_map") {
    const lr = d.kind === "mind_map";
    return {
      tooltip: { trigger: "item" },
      legend: { show: false },
      series: [
        {
          type: "tree",
          data: treeData(d),
          orient: lr ? "LR" : "TB",
          top: lr ? 12 : 30,
          bottom: lr ? 12 : 60,
          left: lr ? 90 : 20,
          right: lr ? 120 : 20,
          symbolSize: 9,
          expandAndCollapse: false,
          initialTreeDepth: -1,
          itemStyle: { color: theme.palette[0], borderColor: theme.palette[0] },
          lineStyle: { color: theme.grid },
          label: lr ? { ...text, position: "left", align: "right" } : { ...text, position: "top", rotate: 0, verticalAlign: "bottom" },
          leaves: { label: lr ? { position: "right", align: "left" } : { position: "bottom", verticalAlign: "top" } },
        },
      ],
    };
  }

  if (d.kind === "sankey") {
    return {
      tooltip: { trigger: "item" },
      legend: { show: false },
      series: [
        {
          type: "sankey",
          top: 12,
          bottom: 12,
          left: 12,
          right: 110,
          data: d.nodes.map((n) => ({ name: n.id, itemStyle: { color: colorOf(n) } })),
          links: d.edges.map((e) => ({ source: e.from, target: e.to, value: e.value })),
          label: { ...text, formatter: (p) => label.get(p.name) ?? p.name },
          tooltip: { formatter: (p) => (p.dataType === "edge" ? `${esc(label.get(p.data.source))} → ${esc(label.get(p.data.target))}: ${esc(p.data.value)}` : esc(label.get(p.name) ?? p.name)) },
          lineStyle: { color: "gradient", opacity: 0.35, curveness: 0.5 },
          emphasis: { focus: "adjacency" },
        },
      ],
    };
  }

  // flowchart: top to bottom, one row per layer, nodes in a row spread across.
  const { layers, perLayer, widest } = flowShape(d);
  const slot = new Map();
  const seen = new Map();
  for (const n of d.nodes) {
    const l = layers.get(n.id) ?? 0;
    slot.set(n.id, seen.get(l) || 0);
    seen.set(l, (seen.get(l) || 0) + 1);
  }
  // The chat column is ~600px wide; narrow the boxes when a row holds many.
  const nodeW = Math.max(72, Math.min(150, Math.floor((FLOW_HALF_W * 2) / widest) - 16));
  return {
    tooltip: { trigger: "item" },
    legend: { show: false },
    series: [
      {
        type: "graph",
        layout: "none",
        top: FLOW_PAD + 18,
        bottom: FLOW_PAD + 18,
        left: 16,
        right: 16,
        roam: false,
        // Boxes keep their size whatever the fit scale.
        nodeScaleRatio: 0,
        symbol: "roundRect",
        symbolSize: [nodeW, 36],
        data: [
          ...d.nodes.map((n) => ({
            name: n.id,
            x: (slot.get(n.id) - ((perLayer.get(layers.get(n.id) ?? 0) || 1) - 1) / 2) * (nodeW + 16),
            y: (layers.get(n.id) ?? 0) * ROW_H,
            itemStyle: { color: theme.surface, borderColor: colorOf(n), borderWidth: 1.5 },
          })),
          // Two invisible points fix the drawing's width at ~600 units, so a row with
          // few boxes stays centred instead of being stretched to the edges.
          ...[-FLOW_HALF_W, FLOW_HALF_W].map((x, i) => ({ name: `\u0000edge${i}`, x, y: 0, symbolSize: 0, label: { show: false }, tooltip: { show: false }, silent: true })),
        ],
        links: d.edges.map((e) => {
          const back = (layers.get(e.to) ?? 0) <= (layers.get(e.from) ?? 0);
          return {
            source: e.from,
            target: e.to,
            lineStyle: { curveness: back ? 0.35 : 0 },
            ...(e.label ? { label: { show: true, formatter: () => e.label, ...text, fontSize: 10 } } : {}),
          };
        }),
        edgeSymbol: ["none", "arrow"],
        edgeSymbolSize: 8,
        label: { show: true, ...text, width: nodeW - 10, overflow: "truncate", formatter: (p) => label.get(p.name) ?? p.name },
        tooltip: { formatter: (p) => (p.dataType === "edge" ? `${esc(label.get(p.data.source))} → ${esc(label.get(p.data.target))}` : esc(label.get(p.name) ?? p.name)) },
        lineStyle: { color: theme.muted, width: 1.2 },
        emphasis: { focus: "adjacency" },
      },
    ],
  };
}
