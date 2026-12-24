/**
 * One row of the step rail: an icon in a tile, a connector down to the
 * next row, and a label beside it.
 * ------------------------------------------------------------------
 *     🔧 Calculated 8237 * 419
 *     ✓  Searched for "eth price today"
 *        6 sources
 *     ⟳  Writing the answer
 *
 * ⚠️ ONE COMPONENT, SHARED ON PURPOSE. The LIVE trail
 * (response-steps.jsx) and the collapsible trace shown once the run has
 * finished (work-trace.jsx) are the same list of steps a few seconds
 * apart — and the instant the run ends is the one moment both are on
 * screen in succession. Drawn from two copies of this markup, the rail
 * would shift under the reader at exactly that moment.
 */

"use client";

/**
 * @param {object} props
 * @param {import("react").ComponentType<{className?: string}>} props.icon
 * @param {string} [props.iconClassName] extra classes for the glyph —
 *   `animate-spin` on the step in progress, nothing on a finished one.
 * @param {string} props.label
 * @param {import("react").ReactNode} [props.children] anything that
 *   belongs under the label: a source count, a reasoning excerpt.
 * @param {boolean} [props.last] the last row draws no connector.
 */
export function StepRow({ icon: Icon, iconClassName = "", label, children, last }) {
  return (
    <li className="flex gap-3">
      <span className="flex flex-col items-center">
        <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg border border-line bg-raised text-muted">
          <Icon className={`h-3.5 w-3.5 ${iconClassName}`} aria-hidden />
        </span>
        {/* The connector, drawn by every row but the last, which is what
            makes the rail read as one timeline rather than a stack. */}
        {!last ? <span className="w-px flex-1 bg-line" aria-hidden /> : null}
      </span>
      <span className={`min-w-0 flex-1 ${last ? "pb-0" : "pb-4"}`}>
        <span className="block truncate text-ink">{label}</span>
        {children}
      </span>
    </li>
  );
}
