/**
 * Reading a widget body that is not JSON.
 * ------------------------------------------------------------------
 * A model asked for a table may answer with a markdown table, with CSV,
 * with one JSON object per line, or with JSON — all of them reasonable
 * readings of "give me a table". Only the last one used to render, so
 * the other three fell through to a code block and the reader saw the
 * raw text of a table they had asked to see drawn.
 *
 * These parsers are DELIBERATELY NOT WIDGET-AWARE. Each turns text into
 * an ordinary structure and stops there; parse.js decides which widget a
 * structure can feed and its shape guards decide whether it may render.
 * Keeping the two apart is what stops a loose parser from becoming a
 * malformed widget.
 *
 * ⚠️ EVERY PARSER IS APPEND-ONLY WHILE STREAMING, and line-oriented
 * formats make that easy: a line that has been terminated will never
 * change, so taking only terminated lines gives the same guarantee
 * partial-json.js works much harder for. The unterminated last line is
 * dropped while `partial`, and included once the body is final.
 *
 * Nothing here throws. Every caller is in a render path.
 */

import { parse as parseYamlDoc } from "yaml";
import { XMLParser } from "fast-xml-parser";

/** Lines that are definitely finished, in source order. */
function completeLines(text, partial) {
  const lines = text.split("\n");
  // The last line has no newline after it, so while more is coming it
  // may still grow. Once the body is final it is as complete as any.
  if (partial && lines.length > 0) lines.pop();
  return lines;
}

/**
 * JSONL — one JSON value per line.
 *
 * Blank lines are skipped rather than failing the parse: models pad
 * output with them freely. A line that does not parse ends the read
 * instead of being skipped, because a broken line in the middle means
 * the rest is not trustworthy either.
 */
export function parseJsonl(text, { partial = false } = {}) {
  if (typeof text !== "string") return null;
  const out = [];
  for (const raw of completeLines(text, partial)) {
    const line = raw.trim();
    if (!line) continue;
    try {
      out.push(JSON.parse(line));
    } catch {
      return out.length ? out : null;
    }
  }
  return out.length ? out : null;
}

/**
 * One CSV row, or null when the line's quotes are still open.
 *
 * ⚠️ A QUOTED FIELD MAY CONTAIN THE DELIMITER *AND* NEWLINES, which is
 * the whole reason this is not `line.split(",")`. `""` inside a quoted
 * field is a literal quote — the RFC 4180 escape, and what every
 * spreadsheet emits.
 */
function csvRow(text, start) {
  const cells = [];
  let cell = "";
  let quoted = false;
  let i = start;

  for (; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch !== '"') {
        cell += ch;
        continue;
      }
      // "" is an escaped quote; a lone " closes the field.
      if (text[i + 1] === '"') {
        cell += '"';
        i++;
      } else {
        quoted = false;
      }
      continue;
    }
    if (ch === '"' && cell === "") {
      quoted = true;
      continue;
    }
    if (ch === ",") {
      cells.push(cell);
      cell = "";
      continue;
    }
    if (ch === "\n") {
      cells.push(cell.replace(/\r$/, ""));
      return { cells, next: i + 1, terminated: true };
    }
    cell += ch;
  }

  // Ran out of text: the row is only usable if nothing is mid-quote.
  cells.push(cell.replace(/\r$/, ""));
  return { cells, next: i, terminated: false, open: quoted };
}

/**
 * CSV → { columns, rows }, first row read as the header.
 *
 * @param {string} text
 * @param {{ partial?: boolean }} [options] - while `partial`, an
 *   unterminated final row is withheld; it may still be growing.
 */
export function parseCsv(text, { partial = false } = {}) {
  if (typeof text !== "string") return null;
  const body = text.trim();
  if (!body) return null;

  const all = [];
  let at = 0;
  while (at < body.length) {
    const row = csvRow(body, at);
    // A row still inside an open quote is not a row yet, at any time:
    // finishing the body would not change that it is malformed.
    if (row.open) break;
    if (!row.terminated && partial) break;
    if (row.cells.some((c) => c !== "")) all.push(row.cells);
    if (row.next <= at) break;
    at = row.next;
    if (!row.terminated) break;
  }

  const [header, ...rows] = all;
  /**
   * ⚠️ TWO COLUMNS AND A ROW, MINIMUM — THIS IS WHAT STOPS CSV EATING
   * EVERYTHING. Any text at all is "valid CSV" with one column, so
   * without a floor a plain sentence became a one-column table, and a
   * markdown table became a one-column table of its own pipe rows.
   * Nothing with a single column is worth drawing as a table anyway;
   * that is a list.
   */
  if (!header || header.length < 2 || rows.length < 1) return null;
  return {
    columns: header.map((c) => c.trim()),
    rows: rows.map((r) => header.map((_, i) => (r[i] ?? "").trim())),
  };
}

/** `| --- |`, `|:---|`, `|---:|`, `|:---:|` — a table's rule row. */
const RULE_ROW = /^\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?$/;

/** Split `| a | b |` into cells, tolerating the optional outer pipes. */
function pipeCells(line) {
  let s = line.trim();
  if (s.startsWith("|")) s = s.slice(1);
  if (s.endsWith("|") && !s.endsWith("\\|")) s = s.slice(0, -1);
  return s.split(/(?<!\\)\|/).map((c) => c.replace(/\\\|/g, "|").trim());
}

/**
 * A GitHub-style pipe table → { columns, rows, align }.
 *
 * The rule row is REQUIRED, and is what distinguishes a table from
 * prose that happens to contain a pipe. Without it this would claim
 * every "a | b" sentence as a table.
 */
export function parseMarkdownTable(text, { partial = false } = {}) {
  if (typeof text !== "string") return null;
  const lines = completeLines(text, partial)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) return null;

  const start = lines.findIndex((l, i) => l.includes("|") && RULE_ROW.test(lines[i + 1] || ""));
  if (start < 0) return null;

  const columns = pipeCells(lines[start]);
  if (!columns.length) return null;

  const align = pipeCells(lines[start + 1]).map((c) => {
    const left = c.startsWith(":");
    const right = c.endsWith(":");
    if (left && right) return "center";
    return right ? "right" : "left";
  });

  const rows = [];
  for (const line of lines.slice(start + 2)) {
    // The table ends at the first line that is not a row.
    if (!line.includes("|")) break;
    const cells = pipeCells(line);
    rows.push(columns.map((_, i) => cells[i] ?? ""));
  }
  return { columns, rows, align };
}

/** `- item`, `* item`, `1. item` — the leading marker is not content. */
const LIST_ITEM = /^\s*(?:[-*+]|\d+[.)])\s+(.*)$/;

/** A markdown list → its items, in order. */
export function parseMarkdownList(text, { partial = false } = {}) {
  if (typeof text !== "string") return null;
  const items = [];
  for (const line of completeLines(text, partial)) {
    const m = LIST_ITEM.exec(line);
    if (m && m[1].trim()) items.push(m[1].trim());
  }
  return items.length ? items : null;
}

/**
 * `**Revenue**: $1.2M`, `Revenue: $1.2M`, `- Revenue — $1.2M`
 * → [{ label, value }]
 *
 * ⚠️ THE COLON MUST NOT BE INSIDE THE VALUE'S OWN PUNCTUATION, so the
 * FIRST separator wins: "Uptime: 99.9%: last 30d" is one label and one
 * value, not a parse failure.
 */
export function parseKeyValues(text, { partial = false } = {}) {
  if (typeof text !== "string") return null;
  const items = [];
  for (const raw of completeLines(text, partial)) {
    // Whitespace runs collapsed first: the lazy label below retried every
    // space of a long run (quadratic on a line of 20 000 spaces).
    const line = raw.replace(LIST_ITEM, "$1").replace(/\s+/g, " ").trim();
    if (!line) continue;
    const m = /^(.+?)\s*[:—–]\s+(.+)$/.exec(line) || /^(.+?):\s*(.+)$/.exec(line);
    if (!m) continue;
    // Strip markdown emphasis from the label; the value keeps its own.
    const label = m[1].replace(/^[*_`]+|[*_`]+$/g, "").trim();
    const value = m[2].trim();
    if (label && value) items.push({ label, value });
  }
  return items.length ? items : null;
}

/**
 * ⚠️ YAML AND XML ARE READ ONLY WHEN COMPLETE — NO PARTIAL.
 *
 * Every other parser here is line-atomic: a terminated line will never
 * change, so taking terminated lines only is safe and append-only. These
 * two are not.
 *
 *   • a truncated XML document has unclosed tags and simply is not XML;
 *   • half-indented YAML frequently parses to something DIFFERENT from
 *     what it becomes — `a:\n  b: 1` is a nested map, but the prefix
 *     `a:` is a null value.
 *
 * That second case is exactly the "a value rewrites itself" failure that
 * partial JSON had to be designed around. Rather than reproduce it, both
 * refuse while streaming and render once the body is done. The sticky
 * last-good payload in components/chat/widgets/index.jsx means this
 * costs a late appearance, never a flicker.
 */

/** YAML → whatever it describes, or null. */
export function parseYaml(text, { partial = false } = {}) {
  if (partial || typeof text !== "string") return null;
  const body = text.trim();
  // A bare scalar is not a document worth a widget, and "hello" is
  // valid YAML — so require the punctuation that makes it structured.
  if (!body || !/[:\-]/.test(body)) return null;
  try {
    const value = parseYamlDoc(body);
    return value && typeof value === "object" ? value : null;
  } catch {
    return null;
  }
}

/**
 * XML → a plain object, or null.
 *
 * Attributes are folded in under their own keys rather than dropped: an
 * `<item id="3">` whose id vanished would be a preview that lies about
 * the file it is previewing.
 */
const xml = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@",
  parseAttributeValue: true,
  trimValues: true,
});

export function parseXml(text, { partial = false } = {}) {
  if (partial || typeof text !== "string") return null;
  const body = text.trim();
  if (!body.startsWith("<") || !body.endsWith(">")) return null;
  try {
    const value = xml.parse(body);
    return value && typeof value === "object" && Object.keys(value).length ? value : null;
  } catch {
    return null;
  }
}
