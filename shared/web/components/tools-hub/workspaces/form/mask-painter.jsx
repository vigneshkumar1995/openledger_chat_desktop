"use client";

import { useEffect, useRef, useState } from "react";
import { Eraser, Undo2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { objectUrl } from "../parts/object-url";

const PAINT = "#F97316";

function paintStroke(ctx, { r, points }) {
  ctx.fillStyle = PAINT;
  ctx.strokeStyle = PAINT;
  ctx.lineWidth = r * 2;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  if (points.length === 1) {
    ctx.beginPath();
    ctx.arc(points[0][0], points[0][1], r, 0, Math.PI * 2);
    ctx.fill();
    return;
  }
  ctx.beginPath();
  ctx.moveTo(points[0][0], points[0][1]);
  points.slice(1).forEach(([x, y]) => ctx.lineTo(x, y));
  ctx.stroke();
}

function redraw(canvas, strokes) {
  const ctx = canvas?.getContext?.("2d");
  if (!ctx) return;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  strokes.forEach((s) => paintStroke(ctx, s));
}

function Painter({ field, value, onChange, domId, error, src, disabled = false }) {
  const { t } = useTranslation("tools");
  const [radius, setRadius] = useState(28);
  const [dims, setDims] = useState(null);
  const canvas = useRef(null);
  const live = useRef(null);
  const strokes = value?.strokes;

  useEffect(() => {
    if (dims) redraw(canvas.current, strokes ?? []);
  }, [strokes, dims]);

  const toImage = (e) => {
    const rect = canvas.current.getBoundingClientRect();
    const sx = dims.width / rect.width;
    const sy = dims.height / rect.height;
    return { point: [(e.clientX - rect.left) * sx, (e.clientY - rect.top) * sy], scale: sx };
  };

  const begin = (e) => {
    if (!dims || disabled) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    const { point, scale } = toImage(e);
    live.current = { r: Math.max(1, radius * scale), points: [point] };
    redraw(canvas.current, [...(strokes ?? []), live.current]);
  };
  const extend = (e) => {
    if (!live.current) return;
    live.current.points.push(toImage(e).point);
    redraw(canvas.current, [...(strokes ?? []), live.current]);
  };
  const commit = () => {
    if (!live.current) return;
    const stroke = live.current;
    live.current = null;
    onChange({ strokes: [...(strokes ?? []), stroke], width: dims.width, height: dims.height });
  };
  const undo = () => onChange(strokes?.length > 1 ? { ...value, strokes: strokes.slice(0, -1) } : null);

  return (
    <div
      className="ws-field"
      onKeyDown={(e) => {
        if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z" && strokes?.length && !disabled) {
          e.preventDefault();
          undo();
        }
      }}
    >
      <p className="ws-lbl" id={`${domId}-label`}>
        {field.label}
      </p>
      <p className="ws-help" id={`${domId}-how`}>
        {t("tools:form.mask.how", "Paint over the part to change with a mouse, finger or pen. It shows in orange.")}
      </p>
      <div className="ws-mask-stage">
        {/* eslint-disable-next-line @next/next/no-img-element -- local blob preview under the brush */}
        <img src={src} alt={t("tools:form.mask.alt", "Your photo, to paint over")} onLoad={(e) => setDims({ width: e.currentTarget.naturalWidth, height: e.currentTarget.naturalHeight })} />
        <canvas
          ref={canvas}
          width={dims?.width ?? 1}
          height={dims?.height ?? 1}
          className="ws-mask-canvas"
          onPointerDown={begin}
          onPointerMove={extend}
          onPointerUp={commit}
          onPointerCancel={commit}
          aria-labelledby={`${domId}-label`}
          aria-describedby={`${domId}-how`}
        />
      </div>
      <div className="ws-mask-tools">
        <label htmlFor={domId} className="ws-mask-size">
          <span>{t("tools:form.mask.brush", "Brush size")}</span>
          <input id={domId} type="range" min={6} max={120} step={2} value={radius} onChange={(e) => setRadius(Number(e.target.value))} aria-valuetext={t("tools:form.mask.pixels", "{{n}} pixels", { n: radius * 2 })} />
        </label>
        <button type="button" className="ws-btn ws-btn-sm" onClick={undo} disabled={!strokes?.length} aria-keyshortcuts="Control+Z Meta+Z">
          <Undo2 className="h-4 w-4" aria-hidden /> {t("tools:form.mask.undo", "Undo")}
        </button>
        <button type="button" className="ws-btn ws-btn-sm" onClick={() => onChange(null)} disabled={!strokes?.length}>
          <Eraser className="h-4 w-4" aria-hidden /> {t("tools:form.mask.clear", "Clear")}
        </button>
      </div>
      {error ? (
        <p id={`${domId}-error`} className="ws-field-error">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/** Brush painter over the photo of field `of`; the mask is exported at the photo's own size when the run starts. */
export function MaskPainter({ image, ...props }) {
  const { t } = useTranslation("tools");
  const src = objectUrl(image);
  if (!src) {
    return (
      <div className="ws-field">
        <p className="ws-lbl">{props.field.label}</p>
        <p className="ws-help">{t("tools:form.mask.first", "Add a photo above first, then paint over the part to change.")}</p>
      </div>
    );
  }
  return <Painter key={src} src={src} {...props} />;
}
