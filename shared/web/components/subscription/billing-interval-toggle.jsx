/**
 * Monthly / Yearly — the segmented control above the plan grid.
 * ------------------------------------------------------------------
 * Two segments and a pill that slides between them, matching the
 * reference design. The saving it advertises is the API's own
 * `discount_percent` (see bestDiscount in lib/billing/plan-pricing.js),
 * never a figure computed from the two prices — if the backend reprices
 * a tier, the badge follows without anyone editing this file.
 *
 * ⚠️ RADIOGROUP, NOT TABS. Two buttons with aria-pressed would announce
 * "Monthly pressed, Yearly not pressed", which says nothing about the
 * two being alternatives. A radiogroup names the choice itself and
 * gives arrow-key movement for free, which a pricing control needs
 * because it changes what every card below it costs.
 *
 * ⚠️ THE PILL IS MEASURED, NOT HALVED. It used to be
 * `w-[calc(50%-0.25rem)]` moved by `translateX(index * 100%)`, which
 * assumes the two segments are the same width. They are not: the
 * segments are `flex-1`, and a flex item will not shrink below its
 * min-content width, so "Yearly + SAVE 10%" claims whatever it needs
 * and Monthly gets the rest. Measured on the real control: Monthly 94px,
 * Yearly 155px, pill 125px — so the pill overhung Monthly by 30px on the
 * right, and left 30px of Yearly bare on the left. Both states were
 * visibly wrong. Driving it from the segments' own boxes is exact for
 * any label, any badge, any discount figure and any font.
 */

"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  BILLING_INTERVALS,
  BILLING_YEARLY,
  INTERVAL_LABELS,
} from "@/lib/billing/billing-interval";
import { useTranslation } from "react-i18next";
import { tm } from "@/lib/i18n/msg";

/**
 * Measure before the browser paints, without tripping React's SSR
 * warning about useLayoutEffect. Same shape as React's own
 * useIsomorphicLayoutEffect: the branch is on the environment, which is
 * constant for the lifetime of the module, so it is not a conditional
 * hook.
 */
const useMeasureEffect =
  typeof window === "undefined" ? useEffect : useLayoutEffect;

/** Equal to the nearest 1/100th px — enough to stop a feedback loop. */
const same = (a, b) =>
  a === b ||
  (!!a &&
    !!b &&
    Math.abs(a.offset - b.offset) < 0.01 &&
    Math.abs(a.width - b.width) < 0.01);

const sameAll = (a, b) =>
  a === b || (!!a && !!b && BILLING_INTERVALS.every((i) => same(a[i], b[i])));

/**
 * @param {object} props
 * @param {string} props.value      the selected interval
 * @param {(next: string) => void} props.onChange
 * @param {number|null} [props.savePercent]  from the API; hides the badge when null
 */
export function BillingIntervalToggle({ value, onChange, savePercent = null }) {
  const { t } = useTranslation("account");
  const index = Math.max(0, BILLING_INTERVALS.indexOf(value));
  const optionRefs = useRef({});
  /**
   * Every segment's box, not just the selected one's — so that changing
   * the selection is a pure re-render off numbers already in hand. An
   * effect keyed on `value` would be a second source of truth for the
   * same thing, and would have to re-measure on a click to catch up.
   */
  const [boxes, setBoxes] = useState(null);

  useMeasureEffect(() => {
    const nodes = BILLING_INTERVALS.map((i) => optionRefs.current[i]);
    const first = nodes[0];
    if (!first || typeof ResizeObserver === "undefined") return;

    /**
     * Offsets are measured between SIBLINGS, never against the track.
     * The pill's `left-1` lands it exactly on the first segment's left
     * edge (the track's padding box starts inside its border, and `p-1`
     * puts the first flex item 4px in — both measured at x=5 on a real
     * control), so a sibling-to-sibling delta needs no assumption about
     * border or padding, and no correction for an ancestor transform.
     */
    const measure = () => {
      const f = first.getBoundingClientRect();
      // A control inside a closed dialog reports zeroes; keeping the
      // last good numbers beats collapsing the pill to nothing.
      if (!f.width) return;
      const next = {};
      for (let n = 0; n < BILLING_INTERVALS.length; n += 1) {
        const node = nodes[n];
        if (!node) return;
        const r = node.getBoundingClientRect();
        next[BILLING_INTERVALS[n]] = { offset: r.left - f.left, width: r.width };
      }
      setBoxes((prev) => (sameAll(prev, next) ? prev : next));
    };

    /**
     * ⚠️ NO measure() CALL HERE. observe() delivers one callback for
     * the current size straight away, and the resize-observation step
     * runs after layout and before paint — so the pill is placed on the
     * first frame without this effect writing state itself.
     */
    const ro = new ResizeObserver(measure);
    nodes.forEach((n) => n && ro.observe(n));
    return () => ro.disconnect();
    // savePercent: the badge appearing or going changes both widths, and
    // a segment that gains a child does not necessarily resize in the
    // same tick the observer was set up in.
  }, [savePercent]);

  /**
   * Arrow keys move between the two, as a radiogroup is expected to.
   * Home/End are deliberately included: with exactly two options they
   * land in the same places as the arrows, and a reader who reaches for
   * them should not find nothing happens.
   */
  const onKeyDown = (e) => {
    let next = null;
    if (e.key === "ArrowRight" || e.key === "ArrowDown") next = index + 1;
    else if (e.key === "ArrowLeft" || e.key === "ArrowUp") next = index - 1;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = BILLING_INTERVALS.length - 1;
    if (next === null) return;
    e.preventDefault();
    const clamped = Math.min(BILLING_INTERVALS.length - 1, Math.max(0, next));
    onChange(BILLING_INTERVALS[clamped]);
  };

  const box = boxes ? boxes[BILLING_INTERVALS[index]] : null;

  return (
    <div
      role="radiogroup"
      aria-label={t("billing.period.aria", "Billing period")}
      data-billing-toggle
      onKeyDown={onKeyDown}
      className="relative mb-8 inline-flex items-center rounded-full border border-line bg-sunken p-1"
    >
      {/* The sliding pill. Its own element rather than a background on
          the active button, so the movement animates instead of the
          highlight teleporting between segments. Width animates beside
          the slide because the two segments are different sizes. */}
      <span
        aria-hidden
        className={`absolute inset-y-1 left-1 rounded-full bg-surface shadow-sm transition-[transform,width] duration-200 ease-out ${
          box ? "" : "invisible"
        }`}
        style={
          box
            ? { transform: `translateX(${box.offset}px)`, width: box.width }
            : undefined
        }
        data-billing-pill
      />

      {BILLING_INTERVALS.map((interval) => {
        const selected = interval === value;
        const showBadge = interval === BILLING_YEARLY && savePercent != null;
        return (
          <button
            key={interval}
            type="button"
            role="radio"
            aria-checked={selected}
            ref={(el) => {
              optionRefs.current[interval] = el;
            }}
            // Only the selected segment is in the tab order; the arrow
            // keys reach the other one. Two tab stops for one choice is
            // the thing a radiogroup exists to avoid.
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(interval)}
            data-billing-option={interval}
            className={`relative z-10 flex flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-full px-5 py-1.5 text-sm font-semibold transition-colors ${
              selected ? "text-ink" : "text-muted hover:text-ink"
            }`}
          >
            {tm(t, INTERVAL_LABELS[interval])}
            {showBadge && (
              <span
                data-billing-save
                className="rounded-full bg-accent/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-accent"
              >
                {t("billing.save", "Save {{percent}}%", { percent: savePercent })}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
