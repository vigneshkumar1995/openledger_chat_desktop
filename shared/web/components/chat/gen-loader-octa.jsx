/**
 * The arcade loader for image and video generation (2026-12-12).
 * ------------------------------------------------------------------
 * Replaced the magnet loader on exactly two surfaces, per the brief
 * ("only the image and video generation loading experience"):
 *
 *   • MediaProgressCard — the chat generation card (Quick Chat, Compare,
 *     multi-image grids, pending jobs, Agentic video);
 *   • the two buffering overlays in thread.jsx — the same wait after the
 *     job finishes and the file downloads, and after a refresh, so one
 *     wait never changes animation part-way.
 *
 * ⚠️ NOT THE STUDIO PANEL. Image Studio keeps the magnet loader and
 * Audio Studio the Lottie — the owner scoped this to chat (2026-12-12).
 *
 * ⚠️ EVERY CARD GETS ITS OWN GAME, by the owner's choice: a 4-image
 * request or a Compare row shows one playable game per card. Each pauses
 * when scrolled out of view, and keys go only to the focused canvas.
 *
 * ⚠️ THE RESULT IS NEVER HELD BACK. The card unmounts the instant the
 * media arrives — an in-progress game simply ends. See octa-game.js.
 *
 * ⚠️ `label` decides whether this announces itself, as it did for
 * GenLoaderMagnet: the buffering overlays pass one (nothing else around
 * them says anything is loading); MediaProgressCard passes none because
 * it is its own live region. Unlike the magnet loader the wrapper is
 * NEVER aria-hidden — the canvas is a focusable control, and hiding a
 * focusable element from assistive tech is a trap.
 *
 * @param {object} props
 * @param {"image"|"video"} [props.kind="image"]
 * @param {string} [props.label] - "Loading image" / "Loading video"
 * @param {number|null} [props.progress] - 0–100 when reported
 * @param {string} [props.meta] - "42% · ~8m remaining"
 */

"use client";

import dynamic from "next/dynamic";
import { useTranslation } from "react-i18next";
import { msg, tm } from "@/lib/i18n/msg";

/* Same lookup as GenLoaderMagnet: callers pass the English label (the
   artwork suite pins the literal in thread.jsx). */
const KNOWN_LABELS = {
  "Loading image": msg("chat:loader.loadingImage", "Loading image"),
  "Loading video": msg("chat:loader.loadingVideo", "Loading video"),
};

/* ⚠️ `ssr: false` IS REQUIRED: the game reads matchMedia, localStorage
   and devicePixelRatio the moment it is created. The lazy chunk also
   keeps the game out of the chat bundle. */
const OctaCanvas = dynamic(() => import("./gen-loader-octa-canvas"), {
  ssr: false,
});

/**
 * The box every Octa surface reserves: square, full width up to 400px
 * (2026-12-16, reff/prethvi/octa-loader.zip — the game is laid out for a
 * 1:1 box of about that size). MediaProgressCard and both buffering
 * wrappers in thread.jsx use it, so one wait never changes size.
 */
export const OCTA_BOX = "aspect-square w-full max-w-[400px]";

export function GenLoaderOcta({ kind = "image", label: rawLabel, progress = null, meta = "" }) {
  const { t } = useTranslation("chat");
  const label = rawLabel && KNOWN_LABELS[rawLabel] ? tm(t, KNOWN_LABELS[rawLabel]) : rawLabel;
  return (
    <div
      className="h-full w-full rounded-[inherit]"
      data-gen-loader="octa"
      role={label ? "status" : undefined}
      aria-live={label ? "polite" : undefined}
      aria-label={label || undefined}
    >
      <OctaCanvas kind={kind === "video" ? "video" : "image"} progress={progress} meta={meta} />
    </div>
  );
}
