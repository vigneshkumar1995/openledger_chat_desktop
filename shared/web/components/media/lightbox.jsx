/**
 * Full-size media preview — shared by the Feed grid and the chat thread.
 * ------------------------------------------------------------------
 * Deliberately ONE instance per surface holding the active item, rather
 * than a hidden modal per card: a feed of hundreds, or a long thread of
 * generations, would otherwise mount hundreds of dialogs.
 *
 * ⚠️ IT LIVES UNDER components/media/, NOT components/feed/, BECAUSE TWO
 * FEATURES OWN IT NOW. The chat thread opens the same overlay for a
 * generated image; leaving it filed under the Feed would have made chat
 * import from a sibling feature's folder, which is how a shared component
 * quietly becomes two.
 *
 * The toolbar is a SLOT, not a fixture: the Feed's actions and the
 * thread's are different components with different rules (the thread's
 * hide themselves when the media will not load). Passing them in is what
 * lets one dialog serve both without knowing about either.
 *
 * Video here is the opposite of the grid: full controls, and unmuted, so
 * opening a clip is how you actually watch it.
 */

"use client";

import { useEffect } from "react";
import { createPortal } from "react-dom";
import { motion, AnimatePresence } from "framer-motion";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { useTranslation } from "react-i18next";

/**
 * @param {object} props
 * @param {{url: string, kind?: string}|null} props.item  the open media
 * @param {() => void} props.onClose
 * @param {React.ReactNode} [props.actions]   toolbar under the media
 * @param {() => void} [props.onPrev]
 * @param {() => void} [props.onNext]
 * @param {number} [props.index]  1-based position, for the counter
 * @param {number} [props.count]  total; arrows and counter appear above 1
 */
export function Lightbox({ item, onClose, actions, onPrev, onNext, index, count }) {
  const { t } = useTranslation("studio");
  const open = Boolean(item);
  // A single item has nowhere to go, so it gets neither arrows nor a
  // counter rather than a disabled pair and "1 / 1".
  const paged = typeof count === "number" && count > 1;

  useEffect(() => {
    if (!open) return;
    const onKey = (e) => {
      if (e.key === "Escape") onClose?.();
      // Arrow keys only mean something when there is more than one.
      if (!paged) return;
      if (e.key === "ArrowLeft") onPrev?.();
      if (e.key === "ArrowRight") onNext?.();
    };
    window.addEventListener("keydown", onKey);
    // Stop the feed scrolling underneath the preview.
    const { overflow } = document.body.style;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
    };
  }, [open, onClose, onPrev, onNext, paged]);

  if (typeof document === "undefined") return null;

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-label={t("lightbox.aria", "Media preview")}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
          /*
            ⚠️ ABOVE EVERY OTHER SURFACE, BECAUSE IT IS OPENED FROM INSIDE
            THEM. At z-70 this sat under the Council card's expanded view
            (z-400): clicking a picture in an expanded card opened the
            viewer behind the card, so nothing appeared to happen.
            Whatever opens the viewer, the viewer is the thing the reader
            just asked for, so it goes on top.
          */
          className="fixed inset-0 z-[500] flex items-center justify-center bg-black/90 p-4 backdrop-blur-sm sm:p-8"
        >
          {paged && (
            <span
              className="absolute left-4 top-4 rounded-full bg-black/60 px-3 py-1.5 text-xs font-medium tabular-nums text-white/80"
              aria-live="polite"
            >
              {index} / {count}
            </span>
          )}

          {paged && (
            <>
              {/* Arrows sit ON the backdrop, so their clicks must not
                  fall through to its close handler. */}
              <button
                type="button"
                onClick={(e) => { e.stopPropagation(); onPrev?.(); }}
                aria-label={t("lightbox.previous", "Previous image")}
                className="absolute left-2 top-1/2 grid h-11 w-11 -translate-y-1/2 place-items-center rounded-full text-white/70 transition hover:bg-white/10 hover:text-white sm:left-6"
              >
                <ChevronLeft className="h-6 w-6" />
              </button>
              <button
                type="button"
                onClick={(e) => { e.stopPropagation(); onNext?.(); }}
                aria-label={t("lightbox.next", "Next image")}
                className="absolute right-2 top-1/2 grid h-11 w-11 -translate-y-1/2 place-items-center rounded-full text-white/70 transition hover:bg-white/10 hover:text-white sm:right-6"
              >
                <ChevronRight className="h-6 w-6" />
              </button>
            </>
          )}

          <button
            type="button"
            onClick={onClose}
            aria-label={t("lightbox.close", "Close preview")}
            className="absolute right-4 top-4 grid h-10 w-10 place-items-center rounded-full border border-white/10 bg-black/60 text-white transition hover:bg-black/80"
          >
            <X className="h-4 w-4" />
          </button>

          <motion.div
            initial={{ scale: 0.96 }}
            animate={{ scale: 1 }}
            exit={{ scale: 0.96 }}
            // Clicks inside must not fall through to the backdrop's close.
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-full max-w-6xl flex-col items-center gap-3"
          >
            {item.kind === "video" ? (
              <video
                src={item.url}
                controls
                // No overflow menu — see components/chat/thread.jsx.
                controlsList="nodownload noplaybackrate noremoteplayback"
                disablePictureInPicture
                autoPlay
                loop
                playsInline
                className="max-h-[80vh] w-auto max-w-full rounded-xl"
              />
            ) : (
              /* eslint-disable-next-line @next/next/no-img-element -- remote, arbitrary-origin feed media */
              <img
                src={item.url}
                alt={t("lightbox.generatedImage", "Generated image")}
                className="max-h-[80vh] w-auto max-w-full rounded-xl object-contain"
              />
            )}

            {actions}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
