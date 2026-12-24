"use client";

/**
 * Present full screen (R2 O4): the deck one slide at a time, as large as
 * the screen allows at its shape. With Studio's `previews` (a saved deck)
 * it presents the rendered slides, continuation slides included, exactly
 * as in the PPTX; otherwise the spec's slides drawn in the browser.
 * → / Space / Page Down next, ← / Page Up back, Home / End, N shows the
 * speaker notes, Esc leaves.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, StickyNote, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { SlidePreview } from "./slide-preview";
import { aspectOf } from "./slide-model";

/** The frames to present: Studio's rendered slides (each with the spec slide it came from), else the spec's slides. */
function framesOf(slides, previews) {
  const rendered = Array.isArray(previews) ? previews.filter((p) => p && (p.asset_id || p.url)).sort((a, b) => a.slide - b.slide) : [];
  if (!rendered.length) return slides.map((slide) => ({ slide, image: null }));
  return rendered.map((p) => ({ slide: slides[(p.spec_slide ?? p.slide) - 1] || null, image: p }));
}

export function PresentMode({ slides, previews, theme, aspect = "16:9", colors, start = 0, onClose }) {
  const { t } = useTranslation("agents");
  const shape = aspectOf(aspect);
  const frames = framesOf(slides, previews);
  const startFrame = frames[0]?.image ? Math.max(0, frames.findIndex((f) => (f.image.spec_slide ?? f.image.slide) >= start + 1)) : start;
  const [i, setI] = useState(Math.max(0, Math.min(frames.length - 1, startFrame)));
  const [notes, setNotes] = useState(false);
  const ref = useRef(null);
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  }, [onClose]);
  const go = useCallback((n) => setI((cur) => Math.max(0, Math.min(frames.length - 1, typeof n === "function" ? n(cur) : n))), [frames.length]);

  useEffect(() => {
    const el = ref.current;
    // Real full screen where the browser allows it; the overlay works either way.
    if (el?.requestFullscreen && !document.fullscreenElement) el.requestFullscreen().catch(() => {});
    const onFs = () => {
      if (!document.fullscreenElement) closeRef.current();
    };
    document.addEventListener("fullscreenchange", onFs);
    return () => {
      document.removeEventListener("fullscreenchange", onFs);
      if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => {});
    };
  }, []);

  useEffect(() => {
    const onKey = (e) => {
      if (["ArrowRight", "PageDown", " ", "Enter"].includes(e.key)) go((c) => c + 1);
      else if (["ArrowLeft", "PageUp", "Backspace"].includes(e.key)) go((c) => c - 1);
      else if (e.key === "Home") go(0);
      else if (e.key === "End") go(frames.length - 1);
      else if (e.key.toLowerCase() === "n") setNotes((v) => !v);
      else if (e.key === "Escape") closeRef.current();
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go, frames.length]);

  const { slide: s, image } = frames[i] || {};
  const btn = "grid h-9 w-9 place-items-center rounded-full bg-white/10 text-white hover:bg-white/20 disabled:opacity-30";
  return (
    <div ref={ref} className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-black" role="dialog" aria-modal="true" aria-label={t("office.present.presenting", "Presenting")} data-testid="present-mode">
      <div style={{ width: `min(100vw, calc((100vh - 4rem) * ${shape.w} / ${shape.h}))` }}>
        <SlidePreview slide={s} image={image} theme={theme} aspect={shape.id} colors={colors} label={t("office.slides.slideOf", "Slide {{number}} of {{total}}", { number: i + 1, total: frames.length })} />
      </div>
      {notes && s?.notes ? <p className="mt-2 max-w-3xl whitespace-pre-wrap px-4 text-sm text-white/80" data-testid="present-notes">{s.notes}</p> : null}
      <div className="absolute bottom-3 left-1/2 flex -translate-x-1/2 items-center gap-2 rounded-full bg-black/60 px-3 py-1.5 text-sm text-white">
        <button type="button" className={btn} onClick={() => go((c) => c - 1)} disabled={i === 0} aria-label={t("office.present.previous", "Previous slide")}>
          <ChevronLeft className="h-5 w-5" aria-hidden />
        </button>
        <span className="tabular-nums" data-testid="present-counter">
          {i + 1} / {frames.length}
        </span>
        <button type="button" className={btn} onClick={() => go((c) => c + 1)} disabled={i === frames.length - 1} aria-label={t("office.present.next", "Next slide")}>
          <ChevronRight className="h-5 w-5" aria-hidden />
        </button>
        <button type="button" className={btn} onClick={() => setNotes((v) => !v)} aria-pressed={notes} aria-label={t("office.slides.speakerNotes", "Speaker notes")}>
          <StickyNote className="h-4 w-4" aria-hidden />
        </button>
        <button type="button" className={btn} onClick={onClose} aria-label={t("office.present.stop", "Stop presenting")}>
          <X className="h-5 w-5" aria-hidden />
        </button>
      </div>
    </div>
  );
}
