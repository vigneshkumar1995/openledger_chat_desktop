/**
 * A few shimmering lines, standing in for text that has not arrived.
 * ------------------------------------------------------------------
 * The plain-prose counterpart to the widget skeletons
 * (widgets/widget-skeleton.jsx): same shimmer, same tokens, same
 * reduced-motion behaviour, so a Council card, an Agentic answer and a
 * Classic widget all wait in the same visual language.
 *
 * ⚠️ IT REPLACES TWO IDENTICAL PRIVATE COPIES. council-turn.jsx and
 * agentic-chat-screen.jsx each carried their own `Skeleton({lines})`,
 * byte-for-byte the same, both built on `animate-pulse bg-sunken`.
 *
 * ⚠️ AND `bg-sunken` WAS A PLACEMENT DEPENDENCY, NOT A COLOUR CHOICE.
 * --bg-surface-sunken is #09090b in dark — the same value as
 * --bg-canvas — so those bars were only ever visible because each
 * happened to sit inside a bg-raised card. Dropped anywhere else they
 * would have vanished, which is exactly how the widget skeletons were
 * first built and exactly why they were invisible. `ethos-skeleton`
 * carries its own contrast (see the note in globals.css), so this is
 * safe on any surface.
 */

"use client";

/**
 * @param {object} props
 * @param {number} [props.lines] how many bars
 * @param {boolean} [props.framed] wrap in the raised card the Agentic
 *   answer slot used to draw around its own copy
 * @param {string} [props.className] extra classes for the wrapper
 */
export function SkeletonLines({ lines = 4, framed = false, className = "" }) {
  return (
    <div
      className={`flex flex-col gap-2 ${
        framed ? "rounded-xl border border-line bg-raised px-4 py-4" : ""
      } ${className}`}
      aria-hidden
    >
      {Array.from({ length: lines }, (_, i) => (
        // Alternating widths so the block reads as prose rather than as
        // a bar chart; deterministic, so a re-render cannot reshuffle it.
        <span
          key={i}
          className={`ethos-skeleton block h-3 ${i % 2 ? "w-full" : "w-2/3"}`}
        />
      ))}
    </div>
  );
}
