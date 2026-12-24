"use client";

/**
 * Hand-over from the image generation loader to the finished picture
 * (2026-12-16). Every chat surface that draws a generated picture uses
 * this: Quick Chat (thread.jsx AssistantImage), pending jobs, Compare,
 * Agentic Chat's image card and media job card.
 * ------------------------------------------------------------------
 *   wait    the picture is downloading: the loader fills `waitClass`
 *           (a square box like the generation card), the <img> loads
 *           invisibly behind it;
 *   reveal  it has loaded: the box takes the picture's own shape and the
 *           SAME loader (still mounted, so it does not restart) dissolves
 *           into it (gen-loader-image.jsx);
 *   done    the plain <img>, with its own buttons.
 *
 * ⚠️ WHEN IT REVEALS. Only a FRESH picture: one that arrives within
 * REVEAL_WINDOW_MS of an image generation card having been on screen in
 * this tab (MediaProgressCard calls noteImageGenerationWait). Reopening
 * an old conversation shows the loader while each picture downloads and
 * then the picture at once — no 3-second replay per picture.
 * A picture already in the browser cache never shows the loader at all
 * (checked in a layout effect, before the first paint).
 */

import { useCallback, useLayoutEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { GenLoaderImage } from "./gen-loader-image";

export const REVEAL_WINDOW_MS = 2 * 60 * 1000;
let lastImageWaitAt = 0;

/** An image generation card is (or was just) on screen. */
export function noteImageGenerationWait(now = Date.now()) {
  lastImageWaitAt = now;
}

/** Should a picture arriving now be revealed? */
export function imageWaitWasRecent(now = Date.now()) {
  return lastImageWaitAt > 0 && now - lastImageWaitAt < REVEAL_WINDOW_MS;
}

/** Tests only. */
export function resetImageGenerationWait() {
  lastImageWaitAt = 0;
}

/**
 * @param {string} src
 * @param {import("react").RefObject<HTMLImageElement|null>} imgRef the
 *   caller's ref on its <img> (the caller owns it: a ref inside the
 *   returned object would make every field a ref to the React lint)
 * @returns {{
 *   phase: "wait"|"reveal"|"done",
 *   onLoad: (fn?: Function) => (e: Event) => void,
 *   onError: (fn?: Function) => (e: Event) => void,
 *   overlay: import("react").ReactNode,
 * }}
 */
export function useImageReveal(src, imgRef) {
  const { t } = useTranslation("chat");
  const [state, setState] = useState({ src, phase: "wait" });
  // A new picture starts over (state derived from props, no effect).
  let phase = state.phase;
  if (state.src !== src) {
    phase = "wait";
    setState({ src, phase: "wait" });
  }
  const set = useCallback((next) => setState((s) => (s.phase === next ? s : { ...s, phase: next })), []);

  // Cached: complete before React attached onLoad, and before paint.
  useLayoutEffect(() => {
    const el = imgRef.current;
    if (el?.complete && el.naturalWidth > 0) set("done");
  }, [src, imgRef, set]);

  const onLoad = (fn) => (e) => {
    set(imageWaitWasRecent() ? "reveal" : "done");
    fn?.(e);
  };
  const onError = (fn) => (e) => {
    set("done");
    fn?.(e);
  };

  const overlay =
    phase === "done" ? null : (
      <span className="absolute inset-0 z-[1] block overflow-hidden rounded-[inherit]" data-image-reveal={phase}>
        <GenLoaderImage
          src={phase === "reveal" ? src : null}
          status={t("chat:loader.image.downloading", "Loading image")}
          // eslint-disable-next-line i18n/no-hardcoded-text -- translated inside GenLoaderImage (KNOWN_LABELS)
          label="Loading image"
          notice={false}
          onRevealed={() => set("done")}
        />
      </span>
    );

  return { phase, onLoad, onError, overlay };
}
