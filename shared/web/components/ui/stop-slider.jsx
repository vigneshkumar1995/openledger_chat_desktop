/**
 * A slider over NAMED stops.
 * ------------------------------------------------------------------
 * Lifted out of components/chat/mode-pill.jsx so the privacy filter
 * does not grow a second copy of the pointer-capture logic that would
 * drift from it. The caller supplies the stops, the current index and
 * an icon per stop; everything about how it looks and how it is driven
 * lives here.
 *
 * ⚠️ A RADIOGROUP, NOT AN <input type="range">. A real range input
 * carries a numeric value and announces "3 of 4" — the stops here are
 * named settings, and a screen reader should say "Balanced", not a
 * number. Arrow keys still step along it, which is what makes it read
 * as a slider to everyone else.
 *
 * ⚠️ THE RAIL IS A SECOND WAY TO REACH THE SAME RADIOS, not a control
 * of its own. It takes pointer input — click anywhere, or drag the knob
 * — and every gesture ends in the same onPick the labels call. Nothing
 * on the rail is focusable, so assistive tech sees one radiogroup
 * rather than two controls fighting over one value.
 *
 * ⚠️ THE ICONS LIVE ON THE RAIL, where a plain slider would put ticks.
 * They mark the stops AND say what each one means, which a tick cannot,
 * and clicking one still selects it because the rail resolves any point
 * to its nearest stop.
 */

"use client";

import { useRef, useState } from "react";

/** Half the knob, in rem — h-7 is 1.75rem, so it reaches 0.875rem out. */
const KNOB_RADIUS_REM = 0.875;
/** The fill's inset from the rail's edge — `inset-1` is 0.25rem. */
const FILL_INSET_REM = 0.25;
/**
 * How far the FIRST stop sits from the rail's edge, which is also how
 * far the last one sits from the other end.
 *
 * ⚠️ THE TRAVEL RUNS EDGE TO EDGE, and this is the whole of why. The
 * stops used to sit at 12.5% and 87.5% so they would line up with equal
 * label columns, which left the knob parked short of both ends: at the
 * first stop a crescent of fill stuck out to its LEFT, and at the last
 * one a run of empty rail sat to its RIGHT. Both read as a gap. Pushing
 * the stops out to where the knob touches the padding makes the fill
 * exactly the knob at one end and the whole rail at the other — and the
 * labels are positioned off these same numbers, so they follow rather
 * than dictate.
 */
const TRAVEL_INSET_REM = FILL_INSET_REM + KNOB_RADIUS_REM;

/** Root font size in px, so the rem insets above can be used in maths. */
function remPx() {
  if (typeof window === "undefined") return 16;
  const size = parseFloat(getComputedStyle(document.documentElement).fontSize);
  return Number.isFinite(size) && size > 0 ? size : 16;
}

/** Where a point `t` along the travel (0…1) sits across the rail. */
const offsetFor = (t) =>
  `calc(${TRAVEL_INSET_REM}rem + ${t} * (100% - ${TRAVEL_INSET_REM * 2}rem))`;

/**
 * Renders a caller-supplied icon.
 *
 * ⚠️ MODULE SCOPE, AND THE ICON ARRIVES AS A PROP. Resolving
 * `iconFor(stop)` into a capitalized local inside the component and
 * rendering that is "creating a component during render" — React resets
 * such a component's state on every render, and the lint rule refuses
 * it. Passing the component through as a prop is the same picture with
 * none of that.
 */
function StopIcon({ icon: Icon, className }) {
  return <Icon className={className} />;
}

/**
 * @param {object} props
 * @param {{id?: string|null, label: string, description?: string}[]} props.stops
 * @param {number} props.index        the selected stop
 * @param {(id: string|null) => void} props.onPick
 * @param {string} props.ariaLabel    what the group is called
 * @param {(stop: object) => Function} props.iconFor  a component per stop
 */
export function StopSlider({ stops, index, onPick, ariaLabel, iconFor }) {
  const last = stops.length - 1;
  const railRef = useRef(null);
  /**
   * Where the knob is WHILE DRAGGING, as a point along the travel; null
   * whenever the pointer is up.
   *
   * ⚠️ THIS IS WHAT MAKES THE DRAG SMOOTH. The knob follows the finger
   * continuously while the VALUE snaps to the nearest stop underneath
   * it. Letting go clears this and the knob settles onto its stop —
   * which is also why the CSS transition is switched off mid-drag: with
   * it on, the knob eases toward each new position and visibly trails
   * the finger.
   */
  const [dragT, setDragT] = useState(null);

  function step(delta) {
    const next = Math.min(last, Math.max(0, index + delta));
    if (next !== index) onPick(stops[next].id);
  }

  /**
   * Pointer x -> point along the travel: 0 at the first stop, 1 at the
   * last, and past either end when the finger goes beyond them.
   */
  function travelAt(clientX) {
    const rect = railRef.current?.getBoundingClientRect();
    if (!rect || !rect.width) return null;
    const inset = TRAVEL_INSET_REM * remPx();
    const span = rect.width - inset * 2;
    if (span <= 0) return null;
    return (clientX - rect.left - inset) / span;
  }

  /** Nearest stop to a point on the travel, clamped to the ends. */
  const stopAt = (t) => Math.min(last, Math.max(0, Math.round(t * last)));

  /** Move the knob to the pointer and the value to the nearest stop. */
  function trackPointer(e) {
    const t = travelAt(e.clientX);
    if (t === null) return;
    setDragT(Math.min(1, Math.max(0, t)));
    const next = stopAt(t);
    if (next !== index) onPick(stops[next].id);
  }

  const t = dragT ?? (last > 0 ? index / last : 0);
  const dragging = dragT !== null;
  /* The fill ends at the knob's trailing edge, so the two read as one
     travelled run rather than a bar with a circle parked on it. At the
     first stop that makes it exactly the knob; at the last, the whole
     rail. */
  const fillWidth = `calc(${
    TRAVEL_INSET_REM + KNOB_RADIUS_REM - FILL_INSET_REM
  }rem + ${t} * (100% - ${TRAVEL_INSET_REM * 2}rem))`;

  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      onKeyDown={(e) => {
        if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
          e.preventDefault();
          step(-1);
        } else if (e.key === "ArrowRight" || e.key === "ArrowDown") {
          e.preventDefault();
          step(1);
        } else if (e.key === "Home") {
          e.preventDefault();
          onPick(stops[0].id);
        } else if (e.key === "End") {
          e.preventDefault();
          onPick(stops[last].id);
        }
      }}
      className="select-none pt-1"
    >
      <div
        ref={railRef}
        data-mode-rail
        /* touch-none, or a vertical swipe that starts on the rail
           scrolls the page instead of moving the knob. */
        className="relative h-9 w-full cursor-pointer touch-none rounded-full bg-sunken ring-1 ring-inset ring-line/70"
        onPointerDown={(e) => {
          // A right-click must not move the setting.
          if (e.pointerType === "mouse" && e.button !== 0) return;
          e.currentTarget.setPointerCapture?.(e.pointerId);
          trackPointer(e);
        }}
        onPointerMove={(e) => {
          if (dragging) trackPointer(e);
        }}
        onPointerUp={(e) => {
          if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
            e.currentTarget.releasePointerCapture(e.pointerId);
          }
          setDragT(null);
        }}
        onPointerCancel={() => setDragT(null)}
      >
        {/* The run already travelled. */}
        <div
          data-mode-fill
          className={`pointer-events-none absolute inset-y-1 left-1 rounded-full bg-accent ${
            dragging ? "" : "transition-[width] duration-200 ease-out"
          }`}
          style={{ width: fillWidth }}
          aria-hidden
        />

        {/* One mark per stop, on the rail. Behind the fill, so the ones
            already passed need the ON-ACCENT ink rather than the rail's
            — see the note on --text-on-accent in app/globals.css. */}
        {stops.map((stop, i) => {
          const passed = i < index;
          return (
            <span
              key={stop.id ?? `stop-${i}`}
              className="pointer-events-none absolute top-1/2 -translate-x-1/2 -translate-y-1/2"
              style={{ left: offsetFor(last > 0 ? i / last : 0) }}
              aria-hidden
            >
              <StopIcon
                icon={iconFor(stop)}
                className={`h-3.5 w-3.5 transition-colors duration-200 ${
                  passed ? "text-on-accent/60" : "text-faint"
                }`}
              />
            </span>
          );
        })}

        {/* The knob. Opaque, so it hides whichever stop mark it covers
            and carries that stop's icon itself. */}
        <div
          className={`pointer-events-none absolute top-1/2 grid h-7 w-7 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-surface shadow-md ring-1 ring-line/60 ${
            dragging ? "" : "transition-[left] duration-200 ease-out"
          }`}
          style={{ left: offsetFor(t) }}
          data-mode-knob
          aria-hidden
        >
          <StopIcon
            icon={iconFor(stops[dragging ? stopAt(t) : index])}
            className="h-3.5 w-3.5 text-ink"
          />
        </div>
      </div>

      {/*
        The labels ARE the radios: one tab stop, arrows move inside it.

        ⚠️ POSITIONED OFF THE STOPS, NOT IN EQUAL COLUMNS. The stops do
        not sit at the centres of equal columns, so a grid would leave
        every label pointing at the wrong mark.

        ⚠️ CENTRED ON THE STOP, which is the only placement that keeps a
        label under the icon it names. Pulling the end ones back by
        their own width instead — so they sit flush with the ends of the
        travel — was tried and measured 21px off the mark, which is
        visible at this size. Centring lets them reach about 6px into
        the panel's own 8px padding, which is room it has; that margin
        is why the suite measures every label against the panel's box
        rather than trusting this note.
      */}
      <div className="relative mt-2 h-5">
        {stops.map((stop, i) => {
          const selected = i === index;
          const at = last > 0 ? i / last : 0;
          return (
            <button
              key={stop.id ?? `stop-${i}`}
              type="button"
              role="radio"
              aria-checked={selected}
              tabIndex={selected ? 0 : -1}
              title={stop.description}
              onClick={() => onPick(stop.id)}
              style={{ left: offsetFor(at), transform: "translateX(-50%)" }}
              className={`absolute top-0 rounded-lg px-0.5 py-1 text-[11px] leading-none whitespace-nowrap outline-none transition-colors duration-200 focus-visible:ring-2 focus-visible:ring-accent ${
                selected ? "font-medium text-ink" : "text-faint hover:text-muted"
              }`}
            >
              {stop.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
