/**
 * Table widget — ```table
 *
 *   { "title": "…", "columns": ["Name", "Revenue"],
 *     "rows": [["Acme", "$1.2M"], …], "align": ["left", "right"] }
 *
 * Sortable by column. Sorting is CLIENT-ONLY and never re-asks the
 * model: the rows are already here, and a round trip to re-sort data the
 * page is holding would cost money and time for nothing.
 */

"use client";

import { useMemo, useState } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import { num, text } from "@/lib/chat/widgets/parse";
import { WidgetFrame } from "./widget-frame";
import { useTranslation } from "react-i18next";

/** Numbers sort numerically even when the model sent them as strings. */
function compare(a, b) {
  const na = num(a);
  const nb = num(b);
  if (na !== null && nb !== null) return na - nb;
  return String(a ?? "").localeCompare(String(b ?? ""), undefined, { numeric: true });
}

export function TableWidget({ data }) {
  const { t } = useTranslation("chat");
  const columns = useMemo(() => data.columns.map((c) => text(c, 80)), [data.columns]);
  const align = Array.isArray(data.align) ? data.align : [];
  const [sort, setSort] = useState(null); // { index, dir }

  const rows = useMemo(() => {
    // Ragged rows are normal in model output; pad rather than crash.
    // Models also send rows as objects keyed by the column's key or label
    // ({"total": 2, "count": 29}); read those by key instead of dropping them.
    const keys = data.columns.map((c, i) =>
      c && typeof c === "object" ? [c.key, c.label, c.name].filter((k) => typeof k === "string") : [columns[i]],
    );
    const normalised = (Array.isArray(data.rows) ? data.rows : [])
      .map((r) => {
        if (Array.isArray(r)) return columns.map((_, i) => r[i]);
        if (r && typeof r === "object") return keys.map((ks) => r[ks.find((k) => Object.hasOwn(r, k))]);
        return null;
      })
      .filter(Boolean);
    if (!sort) return normalised;
    const sorted = [...normalised].sort((x, y) => compare(x[sort.index], y[sort.index]));
    return sort.dir === "desc" ? sorted.reverse() : sorted;
  }, [data.rows, data.columns, columns, sort]);

  const toggle = (index) =>
    setSort((prev) =>
      prev?.index === index
        ? prev.dir === "asc"
          ? { index, dir: "desc" }
          : null
        : { index, dir: "asc" },
    );

  const copyText = [columns.join("\t"), ...rows.map((r) => r.map((c) => text(c)).join("\t"))].join("\n");

  return (
    /*
      ⚠️ THE CARD VARIANT, like every other widget.
      This used to be variant="plain" — no border, no ground, the title
      promoted to a large heading — on the reasoning that a table's own
      header band already gives it an edge. In practice it made `table`
      and `comparison` the only two of thirty-seven widgets without the
      card chrome, so they matched neither the other widgets nor a plain
      MARKDOWN table, which MarkdownTable wraps in exactly this border
      and radius (measured: 1px #27272a, 20px, identical to the card).
      A fenced ```table and a pipe table now look like the same object.
    */
    <WidgetFrame title={data.title ? text(data.title, 120) : t("chat:widgets.titles.table", "Table")} copyText={copyText}>
      {/*
        NO `min-w-max`, WHICH IS THE CHANGE THAT MAKES CELLS WRAP.
        With it, every column sized to its longest cell and a wordy table
        became a horizontal scroll of one-line rows. `table-fixed` shares
        the width out instead, so prose wraps inside its column the way
        the reference does.

        The scroller stays for the genuinely wide case, with a min-width
        so columns are never crushed to nothing — below that it scrolls
        rather than shrinking further.
      */}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[34rem] table-fixed border-collapse text-sm">
          <thead>
            {/* A filled band rather than a rule: the header reads as a
                header at a glance, and the rounded ends give the table an
                edge of its own now that the card border is gone. */}
            <tr className="bg-tablehead text-left text-xs font-semibold uppercase tracking-wide text-tablehead-ink">
              {columns.map((col, i) => {
                const active = sort?.index === i;
                return (
                  <th
                    key={col + i}
                    className="p-0"
                  >
                    <button
                      type="button"
                      onClick={() => toggle(i)}
                      aria-label={t("chat:widgets.table.sortBy", "Sort by {{column}}", { column: col })}
                      className={`flex w-full items-start gap-1 px-5 text-left font-semibold transition-colors hover:text-ink ${
                        align[i] === "right" ? "justify-end" : ""
                      } ${active ? "text-ink" : ""}`}
                    >
                      <span>{col}</span>
                      {active ? (
                        sort.dir === "asc" ? (
                          <ChevronUp className="h-3 w-3 shrink-0" aria-hidden />
                        ) : (
                          <ChevronDown className="h-3 w-3 shrink-0" aria-hidden />
                        )
                      ) : null}
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, r) => (
              /* Striping instead of a rule on every row: with five wordy
                 columns the eye loses its line, and a band tracks across
                 far better than a hairline does. */
              <tr key={r} className="border-b border-subtle last:border-0 even:bg-raised/40">
                {row.map((cell, c) => (
                  <td
                    key={c}
                    className={`px-5 py-4 align-top leading-relaxed text-ink ${
                      align[c] === "right" ? "text-right" : ""
                    }`}
                  >
                    {text(cell)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </WidgetFrame>
  );
}

/**
 * Comparison widget — ```comparison
 *
 *   { "title": "…", "columns": ["Feature", "Plan A", "Plan B"],
 *     "rows": [["Price", "$20", "$40"], …] }
 *
 * ⚠️ THE SAME SHAPE AS `table`, ON PURPOSE. A comparison IS a table
 * whose first column names the thing being compared, so sharing the
 * shape means the markdown-table and CSV readings serve both, and a
 * model that answers with a plain markdown table gets a comparison
 * without knowing this widget exists.
 *
 * What differs is the reading: the label column is held still and
 * emphasised, because in a comparison the eye runs ACROSS a row — "what
 * does each plan charge?" — rather than down a column.
 */
export function ComparisonWidget({ data }) {
  const { t } = useTranslation("chat");
  const columns = data.columns.map((c) => text(c, 80));
  const rows = data.rows
    .filter(Array.isArray)
    .map((r) => columns.map((_, i) => text(r[i])));

  const copyText = [columns.join("\t"), ...rows.map((r) => r.join("\t"))].join("\n");

  return (
    /* Card variant, for the same reason as TableWidget above. */
    <WidgetFrame title={data.title ? text(data.title, 120) : t("chat:widgets.titles.comparison", "Comparison")} copyText={copyText}>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[34rem] table-fixed border-collapse text-sm">
          <thead>
            <tr className="bg-tablehead text-left text-xs font-semibold uppercase tracking-wide text-tablehead-ink">
              {columns.map((col, i) => (
                <th
                  key={col + i}
                  className={`px-5 py-4 align-top first:rounded-l-lg last:rounded-r-lg ${
                    i === 0 ? "" : "text-ink"
                  }`}
                >
                  {col}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, r) => (
              <tr key={r} className="border-b border-subtle last:border-0 even:bg-raised/40">
                {row.map((cell, c) => (
                  <td
                    key={c}
                    className={`px-5 py-4 align-top leading-relaxed ${
                      c === 0 ? "font-semibold text-muted" : "text-ink"
                    }`}
                  >
                    {cell}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </WidgetFrame>
  );
}
