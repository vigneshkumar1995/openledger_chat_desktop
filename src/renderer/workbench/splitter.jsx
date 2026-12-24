/** A draggable divider that also works from the keyboard (the ARIA window-splitter pattern). */
import { useRef } from "react";
import { clamp } from "./layout";

const STEP = 16;

/**
 * @param {{ label, value, limit: {min,max,initial}, onChange, onCollapse?, scale?, reverse?, unit? }} props
 *   scale    value units per pixel (the tool divider works in percent)
 *   reverse  the pane is on the divider's right, so dragging left makes it larger
 */
export function Splitter({ label, value, limit, onChange, onCollapse, scale = 1, reverse = false, unit = "px", style, className = "" }) {
  const drag = useRef(null);
  const sign = reverse ? -1 : 1;

  const onPointerDown = (e) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, value };
    document.documentElement.dataset.resizing = "";
  };
  const onPointerMove = (e) => {
    if (!drag.current) return;
    const raw = drag.current.value + sign * (e.clientX - drag.current.x) * scale;
    if (onCollapse && raw < limit.min * 0.6) {
      stop();
      onCollapse();
    } else onChange(clamp(raw, limit));
  };
  const stop = () => {
    drag.current = null;
    delete document.documentElement.dataset.resizing;
  };
  const onKeyDown = (e) => {
    const step = STEP * scale * (e.shiftKey ? 4 : 1);
    const next = { ArrowLeft: value - sign * step, ArrowRight: value + sign * step, Home: limit.min, End: limit.max }[e.key];
    if (next !== undefined) onChange(clamp(next, limit));
    else if (e.key === "Enter" && onCollapse) onCollapse();
    else return;
    e.preventDefault();
  };
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuenow={Math.round(value)}
      aria-valuemin={limit.min}
      aria-valuemax={limit.max}
      aria-valuetext={`${Math.round(value)} ${unit}`}
      tabIndex={0}
      title="Drag to resize. Double-click to reset."
      className={`wb-splitter ${className}`}
      style={style}
      onMouseDown={(e) => {
        e.preventDefault(); // or the chat row beside it starts a drag of its own, which cancels this one
        e.currentTarget.focus();
      }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={stop}
      onLostPointerCapture={stop}
      onDoubleClick={() => onChange(limit.initial)}
      onKeyDown={onKeyDown}
    />
  );
}
