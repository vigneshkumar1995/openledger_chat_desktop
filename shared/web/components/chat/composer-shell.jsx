/**
 * The composer's outer shell: its box, and the expand/collapse behaviour.
 * ------------------------------------------------------------------
 * Lifted out of the chat composer (thread.jsx) so Council's composer is
 * the SAME box rather than a plainer one beside it — same background,
 * same focus ring, same maximise, same backdrop, same Esc.
 *
 * What stays with the caller is everything the shell has no opinion
 * about: chat puts an assistant-ui <ComposerPrimitive.Root> inside,
 * Council puts a plain <div>. The shell only owns the frame.
 *
 * ⚠️ IT IS ALSO WHERE THE COMPOSER'S BOX IS MEASURED, for overlays that
 * must keep clear of it — see lib/chat/composer-bounds-store.js, and the
 * floating support button that reads it. Measuring HERE rather than in
 * each screen is the whole point: all three composer surfaces (Thread,
 * Council, Agentic Chat) render this same shell, so one observer covers
 * them and no screen file had to be touched to gain the behaviour.
 *
 * ⚠️ THE CONTENT IS NEVER UNMOUNTED. Only the wrapper's className changes
 * between inline and the bottom-centre box, and Framer's `layout` grows
 * it in place (FLIP) — so the textarea keeps its content, caret and
 * scroll position across the transition. Rendering two different trees
 * for the two states would lose all three.
 */

"use client";

import { useEffect, useRef } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Maximize2, Minimize2 } from "lucide-react";
import { setComposerExpanded } from "@/lib/chat/composer-expand-store";
import { setComposerBounds } from "@/lib/chat/composer-bounds-store";
import { useTranslation } from "react-i18next";

/**
 * @param {object} props
 * @param {boolean} props.expanded
 * @param {(next: boolean) => void} props.onExpandedChange
 * @param {React.ReactNode} props.children
 */
export function ComposerShell({ expanded, onExpandedChange, children }) {
  /**
   * Tell the shell, so it can give the popup the sidebar's width back.
   *
   * The cleanup is load-bearing: navigating away unmounts the composer
   * while expanded, and without it the rail would stay collapsed on a
   * page that has no composer at all.
   */
  useEffect(() => {
    setComposerExpanded(expanded);
    return () => setComposerExpanded(false);
  }, [expanded]);

  const boxRef = useRef(null);

  /**
   * Publish this box's position so a fixed overlay outside this subtree
   * can avoid it.
   *
   * ⚠️ RE-RUNS ON `expanded` BECAUSE A ResizeObserver WATCHES SIZE, NOT
   * POSITION. Toggling moves the box to the bottom-centre, and while
   * Framer's FLIP runs it is a transform, which fires no resize. The
   * width does change across the toggle, so the observer catches up on
   * its own — but re-running makes the new position published at once
   * rather than one animation later. Accuracy DURING the expanded state
   * matters least of all: its backdrop (z-[90]) covers the support
   * button (z-30) outright.
   */
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return undefined;

    const publish = () => {
      const rect = el.getBoundingClientRect();
      setComposerBounds({
        top: rect.top,
        right: rect.right,
        bottom: rect.bottom,
        left: rect.left,
      });
    };

    publish();

    /* Size changes — the textarea growing, an attachment chip appearing
       — are caught instantly here.

       ⚠️ THE ANCESTORS ARE OBSERVED TOO, AND THAT IS THE INTERESTING
       PART. This box also MOVES without resizing: going from the empty
       screen, where the composer is centred (measured at 390x844 it
       sits at y 410–523, far above a button resting at 780–828), to a
       populated thread, where it is pinned to the bottom. Its own
       height is identical across that transition, so observing it alone
       would miss the move — but the wrapper above it loses the
       suggestion chips and the one above that changes shape, so
       watching two levels up catches the layout change that moved us.

       An earlier revision polled with a 250ms setInterval instead. It
       came out because no test could show it was needed, and a timer
       running forever on every chat page is not something to keep on a
       hunch. */
    const observer = new ResizeObserver(publish);
    observer.observe(el);
    const parent = el.parentElement;
    const grandparent = parent?.parentElement;
    if (parent) observer.observe(parent);
    if (grandparent) observer.observe(grandparent);

    // Re-centring on a window resize moves the box without resizing it
    // whenever the parent's max-width is already the binding constraint.
    window.addEventListener("resize", publish);
    // The thread scrolls in its own container, not the window, so this
    // has to listen in the capture phase to see it at all.
    window.addEventListener("scroll", publish, { capture: true, passive: true });

    return () => {
      observer.disconnect();
      window.removeEventListener("resize", publish);
      window.removeEventListener("scroll", publish, { capture: true });
    };
  }, [expanded]);

  /**
   * Retract the measurement when the composer goes away, so a page that
   * has none (/home, /feed, settings) reports nothing to avoid.
   *
   * ⚠️ SEPARATE FROM THE EFFECT ABOVE, ON PURPOSE. Folding this into
   * that cleanup would clear the bounds on every `expanded` toggle and
   * republish them immediately — a transient zero, and one extra render
   * of every reader, for no reason. This cleanup runs on unmount alone.
   */
  useEffect(() => () => setComposerBounds(null), []);

  // Esc minimizes the expanded popup.
  useEffect(() => {
    if (!expanded) return undefined;
    const onKey = (e) => {
      if (e.key === "Escape") onExpandedChange(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [expanded, onExpandedChange]);

  return (
    <>
      {/* Dimmed backdrop while expanded (fades independently of the input) */}
      <AnimatePresence>
        {expanded && (
          <motion.div
            key="composer-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            onMouseDown={() => onExpandedChange(false)}
            className="fixed inset-0 z-[90] bg-black/40"
          />
        )}
      </AnimatePresence>

      <motion.div
        ref={boxRef}
        layout
        layoutDependency={expanded}
        transition={{ duration: 0.25, ease: [0.4, 0, 0.2, 1] }}
        className={`flex flex-col border border-line bg-surface shadow-sm transition-colors focus-within:border-line-strong ${expanded
            ? "fixed bottom-6 left-0 right-0 z-[100] mx-auto w-[calc(100%-2rem)] max-w-4xl rounded-2xl shadow-2xl"
            : "relative w-full rounded-xl"
          }`}
      >
        {children}
      </motion.div>
    </>
  );
}

/**
 * The maximise / minimise button, so both composers show the same control
 * in the same place rather than two that drift apart.
 */
export function ComposerExpandButton({ expanded, onToggle }) {
  const { t } = useTranslation("chat");
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-label={expanded ? t("composer.collapse", "Collapse message box") : t("composer.expand", "Expand message box")}
      title={expanded ? t("composer.collapse", "Collapse message box") : t("composer.expand", "Expand message box")}
      className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-muted transition hover:bg-selected hover:text-ink"
    >
      {expanded ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
    </button>
  );
}
