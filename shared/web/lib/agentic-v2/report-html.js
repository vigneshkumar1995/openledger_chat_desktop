/**
 * Research report → one self-contained, styled HTML file (F24): Download
 * (.html) and Print / save as PDF. No scripts, no remote assets; works
 * offline and prints cleanly (print stylesheet inside).
 * ------------------------------------------------------------------
 * The answer is model output, so it is treated as untrusted: raw HTML in
 * the markdown is escaped, links keep only http(s)/mailto, images are
 * dropped (no remote fetches from a saved file). Widget fences become
 * plain HTML: comparison/table → a table, stats → a list, chart → its data
 * as a table; anything else → preformatted text.
 *
 * ⚠️ TWO LAYERS, BECAUSE ONE WAS NOT ENOUGH. Overriding only marked's
 * `html` renderer left a gap: after an unclosed inline <kbd>, <code>, <pre>
 * or <script>, marked 14 stops escaping the text that follows (its
 * `inRawBlock` state), so `x <kbd> <img/src=x onerror=…>` came out as a
 * live tag. Now (1) every leaf text token is escaped from its raw source,
 * whatever marked's state, and (2) the renderer's output then goes through
 * `allowListHtml`, which keeps only the tags and attributes this renderer
 * itself writes and escapes everything else. The document's CSP
 * (`default-src 'none'`) stays as a third layer.
 *
 * Loaded on demand: the report card imports this module (and so `marked`)
 * inside its .html / Print handlers only, keeping the parser out of the
 * chat bundle.
 */

import { Marked } from "marked";
import { activeLanguage, tx } from "@/lib/i18n/translate";
import { intlLocale } from "@/lib/i18n/format";

export const escapeHtml = (s) =>
  String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

/** Like escapeHtml, but an entity the author wrote (&copy;, &#169;) stays an entity — it can't form markup. */
const escapeText = (s) =>
  String(s ?? "")
    .replace(/&(?!(?:#\d{1,7}|#x[0-9a-f]{1,6}|[a-z][a-z0-9]{1,31});)/gi, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

const safeHref = (href) => (/^(https?:|mailto:)/i.test(String(href || "").trim()) ? String(href).trim() : null);

function tableHtml(columns, rows) {
  const head = columns.map((c) => `<th>${escapeHtml(c)}</th>`).join("");
  const body = rows.map((r) => `<tr>${columns.map((_, i) => `<td>${escapeHtml(Array.isArray(r) ? r[i] : "")}</td>`).join("")}</tr>`).join("");
  return `<div class="table"><table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`;
}

/** A widget fence's JSON → static HTML, or null to fall back to <pre>. */
export function widgetHtml(lang, text) {
  let d;
  try {
    d = JSON.parse(text);
  } catch {
    return null;
  }
  if (!d || typeof d !== "object") return null;
  const l = String(lang || "").toLowerCase();
  const title = d.title ? `<p class="widget-title">${escapeHtml(d.title)}</p>` : "";
  if ((l === "table" || l === "comparison") && Array.isArray(d.columns) && Array.isArray(d.rows)) return title + tableHtml(d.columns, d.rows);
  if (l === "stats" && Array.isArray(d.items)) {
    const items = d.items
      .filter((i) => i && typeof i === "object")
      .map((i) => `<li><span class="stat-label">${escapeHtml(i.label)}</span> <strong>${escapeHtml(i.value)}</strong>${i.delta !== undefined ? ` <span class="stat-delta">${escapeHtml(i.delta)}</span>` : ""}</li>`)
      .join("");
    return `${title}<ul class="stats">${items}</ul>`;
  }
  if (l === "chart" && Array.isArray(d.series)) {
    const cats = [...new Set(d.series.flatMap((s) => (Array.isArray(s?.data) ? s.data.map((p) => (p && typeof p === "object" ? p.x : null)) : [])).filter((x) => x !== null && x !== undefined))];
    const rows = cats.map((c) => [c, ...d.series.map((s) => (s.data || []).find((p) => p?.x === c)?.y ?? "")]);
    return title + tableHtml(["", ...d.series.map((s) => s?.name || "")], rows);
  }
  return null;
}

/* ---- strict allow-list over the renderer's output ------------------- */

const SIMPLE_TAGS = new Set([
  "p", "br", "hr", "h1", "h2", "h3", "h4", "h5", "h6", "strong", "em", "del", "code", "pre",
  "blockquote", "ul", "ol", "li", "table", "thead", "tbody", "tr", "th", "td", "a", "div", "span", "input",
]);
const VOID_TAGS = new Set(["br", "hr", "input"]);
const CLASS_VALUES = new Set(["table", "widget-title", "stats", "stat-label", "stat-delta"]);
const ATTR_RE = /\s+([a-z-]+)(?:="([^"<>]*)")?/gy;

/** The allowed attributes of an opening tag as a string, or null when anything in it isn't allowed. */
function allowedAttrs(tag, attrText) {
  const rest = attrText.replace(/\s*\/?$/, "");
  const out = [];
  ATTR_RE.lastIndex = 0;
  let consumed = 0;
  let m;
  while ((m = ATTR_RE.exec(rest))) {
    consumed = ATTR_RE.lastIndex;
    const [, name, value] = m;
    if (name === "class" && CLASS_VALUES.has(value)) out.push(`class="${value}"`);
    else if (tag === "a" && name === "href" && value && /^(https?:|mailto:)/i.test(value)) out.push(`href="${value}"`);
    else if (tag === "a" && name === "rel" && value === "noopener noreferrer") out.push(`rel="${value}"`);
    else if (tag === "ol" && name === "start" && /^\d{1,6}$/.test(value || "")) out.push(`start="${value}"`);
    else if ((tag === "th" || tag === "td") && name === "align" && /^(left|right|center)$/.test(value || "")) out.push(`align="${value}"`);
    else if (tag === "input" && name === "type" && value === "checkbox") out.push('type="checkbox"');
    else if (tag === "input" && (name === "checked" || name === "disabled") && (value === undefined || value === "")) out.push(`${name}=""`);
    else return null;
  }
  if (consumed !== rest.length) return null;
  if (tag === "input" && !out.includes('type="checkbox"')) return null;
  return out.length ? ` ${out.join(" ")}` : "";
}

/**
 * Keep only the tags (and attributes) listed above; any other "<" or ">"
 * — a tag marked didn't recognise, an attribute it never writes, a stray
 * bracket — is escaped, so it shows as text and can never become markup.
 * Text between tags is already entity-encoded and passes through.
 */
export function allowListHtml(html) {
  return String(html ?? "").replace(/<(\/?)([A-Za-z][A-Za-z0-9]*)([^<>]*)>|[<>]/g, (all, close, name, attrs) => {
    if (name === undefined) return all === "<" ? "&lt;" : "&gt;";
    const tag = name.toLowerCase();
    if (name !== tag || !SIMPLE_TAGS.has(tag)) return escapeHtml(all);
    if (close) return attrs.trim() === "" && !VOID_TAGS.has(tag) ? `</${tag}>` : escapeHtml(all);
    const kept = allowedAttrs(tag, attrs);
    return kept === null ? escapeHtml(all) : `<${tag}${kept}>`;
  });
}

function markdownToHtml(md) {
  const marked = new Marked({ gfm: true, breaks: false });
  marked.use({
    renderer: {
      html: (token) => escapeHtml(token.raw ?? token.text ?? ""),
      // Leaf text from its RAW source: marked's own `text` returns it unescaped
      // after an unclosed inline <kbd>/<code>/<pre>/<script> (inRawBlock).
      text(token) {
        if (token.tokens?.length) return this.parser.parseInline(token.tokens);
        return escapeText(token.raw ?? token.text ?? "");
      },
      image: () => "",
      link(token) {
        const href = safeHref(token.href);
        const inner = this.parser.parseInline(token.tokens);
        return href ? `<a href="${escapeHtml(href)}" rel="noopener noreferrer">${inner}</a>` : inner;
      },
      code(token) {
        const w = widgetHtml(token.lang, token.text);
        return w || `<pre><code>${escapeHtml(token.text)}</code></pre>`;
      },
      table(token) {
        const head = token.header.map((c) => `<th>${this.parser.parseInline(c.tokens)}</th>`).join("");
        const body = token.rows.map((r) => `<tr>${r.map((c) => `<td>${this.parser.parseInline(c.tokens)}</td>`).join("")}</tr>`).join("");
        return `<div class="table"><table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`;
      },
    },
  });
  return allowListHtml(marked.parse(String(md || "")));
}

const STYLE = `
:root{color-scheme:light;--ink:#1c1b18;--muted:#5f5d57;--line:#e4e2dc;--accent:#c2410c;--head:#f4f3ef}
*{box-sizing:border-box}
body{margin:0;background:#fff;color:var(--ink);font:16px/1.65 ui-serif,Georgia,"Times New Roman",serif}
main{max-width:46rem;margin:0 auto;padding:3rem 1.5rem 4rem}
header{border-bottom:2px solid var(--ink);margin-bottom:2rem;padding-bottom:1rem}
header .kicker{font:600 12px/1.4 ui-sans-serif,system-ui,sans-serif;letter-spacing:.08em;text-transform:uppercase;color:var(--accent);margin:0 0 .5rem}
h1{font-size:2rem;line-height:1.2;margin:0}
header .meta{font:13px/1.4 ui-sans-serif,system-ui,sans-serif;color:var(--muted);margin:.75rem 0 0}
h2{font-size:1.35rem;margin:2.2rem 0 .6rem;padding-top:.4rem;border-top:1px solid var(--line)}
h3{font-size:1.1rem;margin:1.6rem 0 .4rem}
p,ul,ol{margin:.7rem 0}
a{color:var(--accent)}
code{font:.88em ui-monospace,SFMono-Regular,Menlo,monospace;background:var(--head);padding:.1em .3em;border-radius:4px}
pre{background:var(--head);padding:1rem;border-radius:8px;overflow-x:auto;white-space:pre-wrap}
pre code{background:none;padding:0}
blockquote{margin:1rem 0;padding:.2rem 1rem;border-left:3px solid var(--line);color:var(--muted)}
.table{overflow-x:auto;margin:1rem 0;border:1px solid var(--line);border-radius:8px}
table{border-collapse:collapse;width:100%;font:14px/1.45 ui-sans-serif,system-ui,sans-serif}
th,td{text-align:left;vertical-align:top;padding:.5rem .7rem;border-bottom:1px solid var(--line);min-width:7rem}
th{background:var(--head);font-weight:600}
.widget-title{font:600 14px ui-sans-serif,system-ui,sans-serif;margin:1.2rem 0 .3rem}
ul.stats{list-style:none;padding:0;display:flex;flex-wrap:wrap;gap:.6rem}
ul.stats li{border:1px solid var(--line);border-radius:8px;padding:.5rem .8rem;font-family:ui-sans-serif,system-ui,sans-serif}
.stat-label{color:var(--muted);font-size:13px}
.sources ol{padding-left:1.4rem;font:14px/1.5 ui-sans-serif,system-ui,sans-serif}
.sources li{margin:.35rem 0;word-break:break-word}
.sources .url{color:var(--muted);font-size:12px}
footer{margin-top:3rem;font:12px ui-sans-serif,system-ui,sans-serif;color:var(--muted)}
@page{margin:18mm 16mm}
@media print{
  body{font-size:11.5pt}
  main{max-width:none;padding:0}
  a{color:inherit;text-decoration:none}
  .sources a::after{content:""}
  h2,h3{break-after:avoid}
  table,pre,blockquote,ul.stats li{break-inside:avoid}
  .table{overflow:visible;border:none}
  th,td{min-width:0}
}`;

/**
 * @param {{title:string, markdown:string, sources?:Array<{url:string,title?:string}>, generatedAt?:Date}} p
 * @returns {string} a complete HTML document
 */
export function reportHtml({ title, markdown, sources = [], generatedAt = new Date() }) {
  // The title is printed in the header; drop a leading `# Title` that repeats it.
  const body = String(markdown || "").replace(/^\s*#\s+(.+)\n/, (all, h) => (h.trim() === String(title).trim() ? "" : all));
  const list = (sources || []).filter((s) => safeHref(s?.url));
  const sourcesHtml = list.length
    ? `<section class="sources"><h2>${escapeHtml(tx("agents:lib.reportHtml.sources", "Sources"))}</h2><ol>${list
        .map((s) => `<li><a href="${escapeHtml(s.url)}" rel="noopener noreferrer">${escapeHtml(s.title || s.url)}</a><br><span class="url">${escapeHtml(s.url)}</span></li>`)
        .join("")}</ol></section>`
    : "";
  const date = generatedAt.toLocaleDateString(intlLocale(), { year: "numeric", month: "long", day: "numeric" });
  const sourceCount = list.length ? tx("agents:lib.reportHtml.sourceCount", { count: list.length, defaultValue_one: "{{count}} source", defaultValue_other: "{{count}} sources" }) : "";
  return `<!doctype html>
<html lang="${escapeHtml(activeLanguage())}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<title>${escapeHtml(title)}</title>
<style>${STYLE}</style>
</head>
<body>
<main>
<header><p class="kicker">${escapeHtml(tx("agents:lib.answerMeta.reportTitle", "Research report"))}</p><h1>${escapeHtml(title)}</h1><p class="meta">${escapeHtml(date)}${sourceCount ? ` · ${escapeHtml(sourceCount)}` : ""}</p></header>
<article>${markdownToHtml(body)}</article>
${sourcesHtml}
<footer>${escapeHtml(tx("agents:lib.reportHtml.footer", "Generated with Agentic Chat."))}</footer>
</main>
</body>
</html>
`;
}

export function reportHtmlFilename(title) {
  const slug = String(title || "report")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 60);
  return `${slug || "report"}.html`;
}
