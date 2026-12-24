/**
 * Stats widget — ```stats
 *
 *   { "title": "…", "items": [
 *       { "label": "Revenue", "value": "$1.2M", "delta": 12.4, "unit": "%" } ] }
 *
 * A KPI row of stat tiles, which is the right form for "a handful of
 * headline numbers" — a grouped bar chart of four unrelated measures
 * compares things that share no scale.
 *
 * ⚠️ A DELTA IS NEVER COLOUR ALONE. Direction carries an arrow and a
 * sign as well as the status colour, so it survives colour-blindness,
 * greyscale print and forced-colors mode. Status hues are reserved for
 * exactly this and are never reused as a series colour.
 */

"use client";

import { ArrowDownRight, ArrowRight, ArrowUpRight } from "lucide-react";
import { num, text } from "@/lib/chat/widgets/parse";
import { WidgetFrame } from "./widget-frame";

function Delta({ value, unit }) {
  const n = num(value);
  if (n === null) return null;

  const direction = n > 0 ? "up" : n < 0 ? "down" : "flat";
  const Icon = direction === "up" ? ArrowUpRight : direction === "down" ? ArrowDownRight : ArrowRight;
  /**
   * Up is not automatically "good" — churn rising is bad — so the model
   * may say so with `positive`. Absent that, direction is reported
   * neutrally rather than guessed at.
   */
  const tone =
    direction === "flat"
      ? "text-muted"
      : "text-ink";

  return (
    <span className={`inline-flex items-center gap-0.5 text-xs font-medium ${tone}`}>
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden />
      <span>
        {n > 0 ? "+" : ""}
        {n}
        {text(unit, 8)}
      </span>
    </span>
  );
}

export function StatsWidget({ data }) {
  const items = data.items.filter((i) => i && typeof i === "object").slice(0, 8);
  // One number is a hero figure, not a tile in a row of one.
  const hero = items.length === 1;

  const copyText = items
    .map((i) => `${text(i.label)}: ${text(i.value)}${i.delta !== undefined ? ` (${i.delta})` : ""}`)
    .join("\n");

  return (
    <WidgetFrame
      title={data.title ? text(data.title, 120) : undefined}
      copyText={copyText}
    >
      <div
        className={
          hero
            ? "px-4 py-5"
            : "grid grid-cols-[repeat(auto-fit,minmax(150px,1fr))] divide-line max-sm:divide-y sm:divide-x"
        }
      >
        {items.map((item, i) => (
          <div key={i} className={hero ? "" : "px-4 py-4"}>
            <div className="text-xs text-muted">{text(item.label, 80)}</div>
            <div
              className={`mt-1 font-semibold tabular-nums text-ink ${
                hero ? "text-5xl" : "text-2xl"
              }`}
            >
              {text(item.value, 40)}
            </div>
            <div className="mt-1 flex items-center gap-2">
              <Delta value={item.delta} unit={item.unit} />
              {item.caption ? (
                <span className="truncate text-xs text-muted">{text(item.caption, 60)}</span>
              ) : null}
            </div>
          </div>
        ))}
      </div>
    </WidgetFrame>
  );
}
