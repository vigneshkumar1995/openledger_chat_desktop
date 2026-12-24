/**
 * Tree and File/Data Preview — the two widgets for structured DATA
 * rather than for a shape the model chose.
 * ------------------------------------------------------------------
 * Both accept JSON, YAML and XML (and, for the preview, CSV and JSONL),
 * because a model asked to "show me this config" answers in whichever of
 * those the source happened to be. See CHAINS in lib/chat/widgets/parse.js.
 */

"use client";

import { useState } from "react";
import { ChevronRight, FileText } from "lucide-react";
import { num, text } from "@/lib/chat/widgets/parse";
import { WidgetFrame } from "./widget-frame";
import { useTranslation } from "react-i18next";

/** How deep to draw before refusing: model data can be pathological. */
const MAX_DEPTH = 8;
/** Per level, so one enormous array cannot lock the tab up. */
const MAX_CHILDREN = 100;

const isBranch = (v) => v !== null && typeof v === "object";

/** "3 items" / "4 keys" — what a collapsed branch is hiding. */
function summarise(t, value) {
  if (Array.isArray(value)) {
    return t("chat:widgets.tree.items", {
      count: value.length,
      defaultValue_one: "{{count}} item",
      defaultValue_other: "{{count}} items",
    });
  }
  const n = Object.keys(value).length;
  return t("chat:widgets.tree.keys", { count: n, defaultValue_one: "{{count}} key", defaultValue_other: "{{count}} keys" });
}

/** A leaf rendered as itself, so a number does not read as a string. */
function Leaf({ value }) {
  if (value === null || value === undefined) {
    // eslint-disable-next-line i18n/no-hardcoded-text -- the JSON literal null, a data value
    return <span className="text-faint italic">null</span>;
  }
  if (typeof value === "boolean") {
    return <span className="text-accent">{String(value)}</span>;
  }
  if (typeof value === "number" || num(value) !== null) {
    return <span className="tabular-nums text-ink">{text(value, 200)}</span>;
  }
  return <span className="text-ink">{text(value, 400)}</span>;
}

/**
 * One node.
 *
 * Open by default only near the top: a config's first two levels are the
 * shape you came to see, and everything below is detail you go looking
 * for. Opening it all makes a twenty-line file into a screenful.
 */
function Node({ label, value, depth }) {
  const { t } = useTranslation("chat");
  const [open, setOpen] = useState(depth < 2);

  if (!isBranch(value) || depth >= MAX_DEPTH) {
    return (
      <div className="flex gap-2 py-1 text-sm">
        {label !== null ? <span className="shrink-0 font-medium text-muted">{label}</span> : null}
        <Leaf value={value} />
      </div>
    );
  }

  const entries = (Array.isArray(value)
    ? value.map((v, i) => [String(i), v])
    : Object.entries(value)
  ).slice(0, MAX_CHILDREN);

  return (
    <div className="text-sm">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-center gap-1.5 rounded py-1 text-left transition-colors hover:text-ink"
      >
        <ChevronRight
          className={`h-3.5 w-3.5 shrink-0 text-muted transition-transform ${open ? "rotate-90" : ""}`}
          aria-hidden
        />
        <span className="font-medium text-ink">{label ?? "root"}</span>
        <span className="text-xs text-muted">{summarise(t, value)}</span>
      </button>
      {open ? (
        /* The indent carries a rule, so a deep branch's children stay
           visibly tied to the parent they belong to. */
        <div className="ml-[7px] border-l border-line pl-4">
          {entries.map(([k, v]) => (
            <Node key={k} label={k} value={v} depth={depth + 1} />
          ))}
        </div>
      ) : null}
    </div>
  );
}

/** Tree widget — ```tree with a JSON, YAML or XML body. */
export function TreeWidget({ data }) {
  const { t } = useTranslation("chat");
  const root = data && typeof data === "object" && data.data !== undefined ? data.data : data;
  const title = data?.title ? text(data.title, 120) : t("chat:widgets.titles.structure", "Structure");

  return (
    <WidgetFrame title={title} copyText={JSON.stringify(root, null, 2)}>
      <div className="overflow-x-auto px-4 py-3">
        <Node label={null} value={root} depth={0} />
      </div>
    </WidgetFrame>
  );
}

/**
 * File / data preview — ```preview
 *
 * ⚠️ TWO RENDERINGS, CHOSEN BY THE DATA, NOT BY THE AUTHOR. Tabular data
 * (CSV, or JSONL of flat objects) is unreadable as a tree, and a nested
 * config is unreadable as a table. Which one arrived is knowable — the
 * table decoders produce {columns, rows} — so the widget picks rather
 * than making the model declare it.
 */
export function PreviewWidget({ data }) {
  const { t } = useTranslation("chat");
  const name = text(data.filename ?? data.name, 120);
  const tabular = Array.isArray(data.columns) && Array.isArray(data.rows);
  const rowCount = tabular ? data.rows.length : null;

  const subtitle = [
    name ? null : t("chat:widgets.preview.label", "Preview"),
    rowCount === null
      ? null
      : t("chat:widgets.preview.rowCount", { count: rowCount, defaultValue_one: "{{count}} row", defaultValue_other: "{{count}} rows" }),
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <WidgetFrame
      title={name || t("chat:widgets.titles.dataPreview", "Data preview")}
      subtitle={subtitle || undefined}
      copyText={
        tabular
          ? [data.columns.join("\t"), ...data.rows.map((r) => r.join("\t"))].join("\n")
          : JSON.stringify(data, null, 2)
      }
      actions={<FileText className="h-4 w-4 text-muted" aria-hidden />}
    >
      {tabular ? (
        <div className="overflow-x-auto">
          <table className="w-full min-w-max border-collapse text-sm">
            <thead>
              <tr className="border-b border-line text-left text-xs font-semibold text-muted">
                {data.columns.map((c, i) => (
                  <th key={`${c}-${i}`} className="px-4 py-2.5">
                    {text(c, 80)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {/* Capped: a preview is a look at a file, not the file. */}
              {data.rows.slice(0, 50).map((row, r) => (
                <tr key={r} className="border-b border-subtle last:border-0">
                  {data.columns.map((_, c) => (
                    <td key={c} className="px-4 py-2 tabular-nums text-ink">
                      {text(Array.isArray(row) ? row[c] : row?.[data.columns[c]])}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          {data.rows.length > 50 ? (
            <p className="px-4 py-2 text-xs text-muted">
              {t("chat:widgets.preview.truncated", "Showing the first 50 of {{total}} rows.", { total: data.rows.length })}
            </p>
          ) : null}
        </div>
      ) : (
        <div className="overflow-x-auto px-4 py-3">
          <Node label={null} value={data.data ?? data} depth={0} />
        </div>
      )}
    </WidgetFrame>
  );
}
