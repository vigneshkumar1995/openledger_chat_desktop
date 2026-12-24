/**
 * A small hover/focus tooltip.
 * ------------------------------------------------------------------
 * The native `title` attribute was doing this job, and could not keep
 * doing it: it waits about a second before appearing, cannot be styled,
 * and never shows on keyboard focus. The visibility tags are the one
 * place in the picker where the explanation IS the point, so it needs to
 * appear immediately and be readable.
 *
 * ⚠️ PORTALLED, AND THAT IS THE WHOLE POINT. As an absolutely-positioned
 * child it was sliced off by the model picker, which clips twice over:
 * the list scrolls (`overflow-y-auto`) and the panel around it is
 * `overflow-hidden` (see model-selector.jsx). NO z-index escapes an
 * overflow clip — the old `z-50` was treating a clipping bug as a
 * stacking one. Rendering into <body> and positioning from the trigger's
 * rect is what actually gets it out.
 *
 * TWO SHAPES, one component:
 *
 *   content            prose — "Sizes: 8B, 70B", a visibility blurb
 *   label + content    one captioned figure
 *   stats=[{…}]        several captioned figures
 *
 * A number alone answers nothing: `4.893116099999999` in a box does not
 * say whether it is a balance, a spend or a rate. The captioned shapes
 * exist so a value tooltip always names what it is showing.
 */

"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useIsClient } from "@/lib/use-is-client";

/** Breathing room from the trigger, and from the viewport edges. */
const GAP = 8;
const EDGE = 8;
/** Keeps the caret from sliding off the bubble's rounded corner. */
const ARROW_INSET = 14;
/**
 * Above this much room overhead, the bubble sits above the trigger.
 * Below it there is nowhere to put it, so it flips underneath — the
 * top row of a scrolled list is exactly that case.
 */
const FLIP_BELOW_ABOVE_PX = 96;

/**
 * `focusable={false}`: the child is itself focusable (a button), so the wrapper is not
 * a second tab stop; focus on the child still shows the bubble (focus events bubble).
 */
export function HoverTooltip({ content, label, stats, children, className = "", focusable = true }) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState(null);
  const [anchor, setAnchor] = useState(null);
  const bubbleRef = useRef(null);
  const isClient = useIsClient();
  const id = useId();

  /**
   * Measured from the trigger every time, never cached: the row this is
   * attached to moves whenever the list scrolls under the cursor, and a
   * fixed bubble left at a stale coordinate would drift away from its
   * pill.
   *
   * Only the trigger's own geometry is recorded here. Fitting the bubble
   * to the viewport needs its width, which nothing knows until it has
   * rendered — see the layout effect.
   */
  const measure = useCallback((el) => {
    if (!el) return;
    const r = el.getBoundingClientRect();
    const below = r.top < FLIP_BELOW_ABOVE_PX;
    setPos({
      left: r.left + r.width / 2,
      top: below ? r.bottom + GAP : r.top - GAP,
      below,
    });
  }, []);

  /**
   * ⚠️ THE VIEWPORT FIT HAPPENS HERE, AFTER RENDER, BECAUSE THE WIDTH IS
   * NOT KNOWN BEFORE IT. The bubble is `w-max` so a short number gets a
   * snug box instead of floating in a fixed 256px one — which means the
   * old arithmetic clamp (a WIDTH constant that had to be kept in step
   * with a `w-64` class) could no longer be right.
   *
   * A LAYOUT effect, so the correction is applied before the browser
   * paints and there is no visible jump. The bubble is put back at the
   * trigger's centre first, so each pass measures the unshifted position
   * rather than compounding the last one.
   *
   * The caret then moves the OPPOSITE way by the same amount: the bubble
   * slides to stay on screen, the caret stays over the thing being
   * described.
   */
  useLayoutEffect(() => {
    const node = bubbleRef.current;
    if (!node || !pos) return;
    node.style.left = `${pos.left}px`;
    const rect = node.getBoundingClientRect();
    const overLeft = EDGE - rect.left;
    const overRight = rect.right - (window.innerWidth - EDGE);
    const shift = overLeft > 0 ? overLeft : overRight > 0 ? -overRight : 0;
    if (shift) node.style.left = `${pos.left + shift}px`;
    const limit = Math.max(0, rect.width / 2 - ARROW_INSET);
    node.style.setProperty("--arrow-x", `${Math.max(-limit, Math.min(limit, -shift))}px`);
  }, [pos, open]);

  // Keep it pinned while the list scrolls beneath it. Capture phase: the
  // scroll happens on an inner container, and scroll events do not
  // bubble to window.
  useEffect(() => {
    if (!open || !anchor) return undefined;
    const onMove = () => measure(anchor);
    window.addEventListener("scroll", onMove, true);
    window.addEventListener("resize", onMove);
    return () => {
      window.removeEventListener("scroll", onMove, true);
      window.removeEventListener("resize", onMove);
    };
  }, [open, anchor, measure]);

  // `label` is sugar for a one-row `stats`, so the rendering below has a
  // single shape to deal with.
  // `content` must be there too: a caption with nothing under it is
  // worse than no bubble at all.
  const rows = stats?.length ? stats : label && content ? [{ label, value: content }] : null;

  // No copy for this value — render the child alone rather than an empty
  // bubble, so an unknown tag still behaves like a tag.
  if (!rows && !content) return children;

  const show = (event) => {
    const el = event.currentTarget;
    setAnchor(el);
    measure(el);
    setOpen(true);
  };
  const hide = () => setOpen(false);

  return (
    <span
      className={`relative inline-flex ${className}`}
      onMouseEnter={show}
      onMouseLeave={hide}
      onFocus={show}
      onBlur={hide}
      tabIndex={focusable ? 0 : undefined}
      aria-describedby={open ? id : undefined}
    >
      {children}
      {open && pos && isClient
        ? createPortal(
            <span
              id={id}
              ref={bubbleRef}
              role="tooltip"
              style={{
                left: pos.left,
                top: pos.top,
                // Anchoring by transform means the ABOVE case never needs
                // the bubble's own height, so there is no measure-then-
                // reposition flash on the first frame.
                transform: pos.below ? "translate(-50%, 0)" : "translate(-50%, -100%)",
              }}
              /**
               * bg-inverse/text-on-inverse, not bg-raised: raised is
               * #1c1c1f against an #18181b panel — a 4% difference that
               * read as a smudge rather than a bubble. The inverse pair
               * flips with the theme by construction (dark bubble on
               * light, light on dark) and is already the app's
               * high-contrast surface.
               *
               * z-[200]: above the picker's z-50, below the modals'
               * z-[300]/z-[400], so a tooltip can never cover a dialog.
               *
               * pointer-events-none so moving toward the bubble cannot
               * steal the hover from the pill and make it flicker.
               *
               * w-max with a cap, not a fixed width: prose still wraps at
               * a readable measure, while a short figure gets a bubble
               * the size of the figure.
               */
              className="pointer-events-none fixed z-[200] w-max max-w-72 rounded-md bg-inverse px-3 py-2 text-[11px] font-normal leading-relaxed text-on-inverse normal-case shadow-lg"
            >
              {/* A rotated square, half of it tucked under the bubble, so
                  the reader can see WHICH element the bubble belongs to
                  when it floats over a dense row. */}
              <span
                aria-hidden
                className="absolute h-2.5 w-2.5 rotate-45 rounded-[3px] bg-inverse"
                style={{
                  left: "calc(50% + var(--arrow-x, 0px))",
                  marginLeft: -5,
                  ...(pos.below ? { top: -4 } : { bottom: -4 }),
                }}
              />
              {rows ? (
                <span className="relative block space-y-1.5">
                  {rows.map((row) => (
                    <span key={row.label} className="block">
                      <span className="block text-[10px] font-medium uppercase tracking-wider text-on-inverse/60">
                        {row.label}
                      </span>
                      {/* break-all: one unbroken 17-digit figure must
                          wrap inside the cap rather than widen past it. */}
                      <span className="block break-all text-xs font-semibold leading-snug tabular-nums">
                        {row.value}
                      </span>
                    </span>
                  ))}
                </span>
              ) : (
                <span className="relative block">{content}</span>
              )}
            </span>,
            document.body,
          )
        : null}
    </span>
  );
}
