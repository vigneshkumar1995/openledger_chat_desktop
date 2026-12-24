"use client";

/**
 * The image generation loader (2026-12-16), from
 * reff/heyopen-image-loader.tsx, "fusion" style. Video waits use it too
 * since 2026-12-17 (they were the Octa game, gen-loader-octa.jsx), with
 * no reveal: a video has no picture to dissolve into.
 * ------------------------------------------------------------------
 * Fills its parent. While waiting it animates and shows a status pill on
 * top and the "Closing this window…" notice at the bottom. Give it `src`
 * and, once that picture has loaded (and the loader has run at least
 * 0.8 s), it dissolves into the picture over ~3.3 s, then calls
 * `onRevealed`. The caller then shows its real <img>, which is the same
 * picture in the same box, so nothing jumps.
 *
 * Owner decisions (2026-12-16): chat only (Image Studio keeps the magnet,
 * Audio Studio the Lottie, video the Octa game); play the reveal; the
 * pill shows the REAL status / percentage the caller passes (the
 * reference's timed "Getting started → Almost there" steps were
 * declined); fusion style.
 *
 * ⚠️ ONE MOUNT FOR THE WHOLE WAIT. The box changes shape (square while
 * generating → the picture's own shape for the reveal); the effect is
 * rebuilt for the new shape but keeps its clock and seed, so the
 * animation does not restart.
 *
 * ⚠️ OFF-SCREEN LOADERS DO NOT RUN (as the magnet loader): no frames
 * while out of view. A picture that arrives while out of view is shown
 * at once, never revealed to nobody.
 *
 * ⚠️ REDUCED MOTION: one still frame, and no reveal.
 *
 * ⚠️ `label` decides whether this announces itself (as GenLoaderOcta):
 * slots with nothing else announcing the wait pass one; MediaProgressCard
 * passes none because it is its own live region.
 *
 * @param {object} props
 * @param {string|null} [props.src] the finished picture, once known
 * @param {string} [props.status] what the pill says while waiting
 * @param {string} [props.label] "Loading image" — announce as a live region
 * @param {boolean} [props.notice=true] the bottom "Closing this window…" line
 * @param {() => void} [props.onRevealed] the frame is now the picture
 */

import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  FUSION_MIN_LOADER_S,
  createFusion,
  fusionSize,
} from "@/lib/chat/fusion-loader";
import { msg, tm } from "@/lib/i18n/msg";

const KNOWN_LABELS = {
  "Loading image": msg("chat:loader.loadingImage", "Loading image"),
  "Loading video": msg("chat:loader.loadingVideo", "Loading video"),
};

/* A pill/notice wider than the shape change tolerance would rebuild the
   effect on every sub-pixel resize; 2% is invisible. */
const SHAPE_TOLERANCE = 0.02;

export function GenLoaderImage({ src = null, status, label: rawLabel, notice = true, onRevealed }) {
  const { t } = useTranslation("chat");
  const label = rawLabel && KNOWN_LABELS[rawLabel] ? tm(t, KNOWN_LABELS[rawLabel]) : rawLabel;
  const boxRef = useRef(null);
  const canvasRef = useRef(null);
  const [revealing, setRevealing] = useState(false);
  const [shape, setShape] = useState(null); // { w, h } of the box
  const [visible, setVisible] = useState(true);
  const image = useRef(null); // loaded HTMLImageElement
  const [loadedSrc, setLoadedSrc] = useState(null); // which src has loaded
  const imageReady = Boolean(src) && loadedSrc === src;
  // seed: a different pattern every generation, picked when the animation starts
  const clock = useRef({ t: 0, seed: null, reveal: -1, done: false });
  const revealed = useRef(onRevealed);
  useEffect(() => {
    revealed.current = onRevealed;
  });

  const finish = () => {
    if (clock.current.done) return;
    clock.current.done = true;
    revealed.current?.();
  };

  // The box's shape.
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const read = () => {
      const r = el.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) return;
      setShape((prev) => {
        if (prev && Math.abs(prev.w / prev.h - r.width / r.height) < SHAPE_TOLERANCE * (prev.w / prev.h)) return prev;
        return { w: r.width, h: r.height };
      });
    };
    read();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // In view?
  useEffect(() => {
    const el = boxRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([e]) => setVisible(e.isIntersecting), { rootMargin: "100px" });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  // The finished picture.
  useEffect(() => {
    image.current = null;
    if (!src) return;
    let live = true;
    const img = new Image();
    img.decoding = "async";
    img.onload = () => {
      if (!live) return;
      image.current = img;
      setLoadedSrc(src);
    };
    // The caller's own <img> shows the failure; never hold it back.
    img.onerror = () => {
      if (live) finish();
    };
    img.src = src;
    return () => {
      live = false;
    };
  }, [src]);

  // A picture that arrives while out of view, or with reduced motion, is shown at once.
  useEffect(() => {
    if (!imageReady) return;
    const still = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (!visible || still) finish();
  }, [imageReady, visible]);

  // The animation.
  useEffect(() => {
    const node = canvasRef.current;
    const ctx = node?.getContext?.("2d");
    if (!node || !ctx || !shape || clock.current.done) return;
    const { W, H } = fusionSize(shape.w, shape.h);
    node.width = W;
    node.height = H;
    const draw = createFusion(W, H);
    const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const c = clock.current;
    if (c.seed == null) c.seed = Math.random() * 200;
    const isDark = () => document.documentElement.classList.contains("dark");
    if (still || !visible) {
      // One frame, so the box is never blank.
      draw(ctx, -1, null, 1 + c.seed, isDark());
      return;
    }
    let frame = 0;
    let last = 0;
    const tick = (ms) => {
      frame = requestAnimationFrame(tick);
      const dt = last ? Math.min(0.05, (ms - last) / 1000) : 0;
      last = ms;
      c.t += dt;
      const img = image.current;
      if (img && c.reveal < 0 && c.t > FUSION_MIN_LOADER_S) {
        c.reveal = 0;
        setRevealing(true);
      }
      if (c.reveal >= 0) c.reveal += dt;
      ctx.clearRect(0, 0, W, H);
      if (draw(ctx, c.reveal, img, c.t + c.seed, isDark())) {
        cancelAnimationFrame(frame);
        finish();
      }
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [shape, visible]);

  const pill = revealing ? t("chat:loader.image.finishing", "Finishing up") : status || t("chat:loader.image.creating", "Creating image");

  return (
    <div
      ref={boxRef}
      className="@container relative isolate h-full w-full overflow-hidden rounded-[inherit] bg-sunken"
      data-gen-loader="image"
      data-revealing={revealing || undefined}
      role={label ? "status" : undefined}
      aria-live={label ? "polite" : undefined}
      aria-label={label || undefined}
    >
      <canvas ref={canvasRef} aria-hidden="true" className="absolute inset-0 block h-full w-full outline-none" />
      <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 flex justify-center p-3">
        <span className="rounded-full bg-white/75 px-3 py-1.5 text-xs font-medium leading-4 shadow-sm ring-1 ring-black/5 backdrop-blur-md dark:bg-black/55 dark:ring-white/10">
          <span className="gen-image-shimmer" data-gen-image-pill>{pill}</span>
        </span>
      </div>
      {notice ? (
        <div
          aria-hidden={revealing || undefined}
          className={`pointer-events-none absolute inset-x-0 bottom-0 p-3 transition-opacity duration-300 ${revealing ? "invisible opacity-0" : "opacity-100"}`}
        >
          <p className="text-balance rounded-xl bg-white/60 px-3 py-2 text-center text-[length:max(9px,min(10px,2.55cqw))] font-medium leading-[1.4] text-neutral-800 ring-1 ring-black/5 backdrop-blur-xl dark:bg-black/45 dark:text-neutral-100 dark:ring-white/10">
            {t("chat:loader.image.notice", "Your request is being generated. Closing this window may interrupt generation, and used credits will not be refunded.")}
          </p>
        </div>
      ) : null}
    </div>
  );
}
