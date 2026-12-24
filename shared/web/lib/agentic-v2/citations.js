/**
 * Numbered citations in an agentic answer.
 *
 * The harness numbers a run's sources in the order they were found and
 * renumbers the answer's `[n]` markers so that `[n]` is the n-th entry of
 * RUN_FINISHED.sources (the list the turn shows). This turns each marker
 * into a markdown link to that source, titled "cite:<title>", which the
 * markdown renderer draws as a small numbered chip (MarkdownLink in
 * components/chat/markdown-text.jsx). Markers inside fenced or inline code
 * and markers with no matching source are left as written. `[3][7]` and
 * `[3, 7]` become one chip per source.
 */

export const CITE_TITLE_PREFIX = "cite:";

// A run of markers ("[3]", "[3][7]", "[3, 7]"), not "[3](url)", "[3]: url", arr[3] or "[label][3]".
const RUN = /(^|[^\w\]])((?:\[\d{1,3}(?:\s*,\s*\d{1,3})*\])+)(?![(:])/g;
const ONE = /\[(\d{1,3}(?:\s*,\s*\d{1,3})*)\]/g;

function chip(n, source) {
  const title = `${CITE_TITLE_PREFIX}${String(source.title || source.publisher || hostOf(source.url) || "").replace(/["\n]/g, " ").trim()}`;
  return `[${n}](${source.url} "${title}")`;
}

export function hostOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

function linkSegment(segment, sources) {
  // Inline code spans are skipped: split on backtick runs and only touch the prose.
  return segment
    .split(/(`+[^`]*`+)/)
    .map((piece, i) => (i % 2 ? piece : piece.replace(RUN, (_whole, before, run) => before + run.replace(ONE, (marker, group) => markersFor(group, sources, marker)))))
    .join("");
}

function markersFor(group, sources, original) {
  const numbers = group.split(",").map((p) => Number(p.trim()));
  if (!numbers.every((n) => n >= 1 && n <= sources.length && sources[n - 1]?.url)) return original;
  return [...new Set(numbers)].map((n) => chip(n, sources[n - 1])).join("");
}

/**
 * @param {string} text the answer markdown
 * @param {{url?: string, title?: string}[]} sources the turn's sources, in list order
 */
export function linkCitations(text, sources) {
  const list = (sources || []).filter(Boolean);
  if (!text || !list.length || !/\[\d/.test(text)) return text || "";
  const out = [];
  let fenced = false;
  for (const line of String(text).split("\n")) {
    if (/^\s*(```|~~~)/.test(line)) {
      fenced = !fenced;
      out.push(line);
      continue;
    }
    out.push(fenced ? line : linkSegment(line, list));
  }
  return out.join("\n");
}

/** A markdown link title written by linkCitations: the source title, or null for an ordinary link. */
export function citationTitle(title) {
  return typeof title === "string" && title.startsWith(CITE_TITLE_PREFIX) ? title.slice(CITE_TITLE_PREFIX.length) : null;
}
