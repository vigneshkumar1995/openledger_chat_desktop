"use client";

/**
 * A toast any code can raise — including code that has no UI of its
 * own, like the providers under components/providers.
 * ------------------------------------------------------------------
 *   showAppToast({ tone: "warning", title: "…", body: "…" })
 *
 * One <AppToastHost/> is mounted beside UserInfoFetcher
 * (components/providers/reown-provider.jsx) and renders whatever was
 * raised last.
 *
 * ⚠️ THE SAME CARD AS THE APP'S OTHER TOASTS, IN THE TOP-RIGHT CORNER.
 * ShareToast (components/layout/app-header.jsx) and ContactSentToast
 * (components/subscription/subscription-plans.jsx) are white, rounded,
 * bordered, bold title over a body line; this keeps that card. It sits
 * top-right and animates (asked for 2026-11-25): springs in from the
 * right, the icon pops, a bar drains over the toast's lifetime, and it
 * slides back out. Those two toasts were left as they are by decision;
 * they are not built on this.
 *
 * ⚠️ FRAMER-MOTION, NOT `animate-in` CLASSES. Those classes come from
 * tw-animate-css, which this project does not install — on the other
 * toasts they are silently inert. framer-motion is already a dependency
 * (the account drop-up uses it).
 *
 * ⚠️ THE TIMER PAUSES WHILE THE READER IS ON IT (pointer over it, or
 * keyboard focus inside it), and the drain bar pauses with it. A toast
 * that leaves while being read is worse than none.
 *
 * ⚠️ `role="status"`, NOT `role="alert"`. These arrive after something
 * the reader did a moment ago (signing in); interrupting a screen reader
 * mid-sentence is worse than waiting for a pause.
 */

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { CircleCheck, X, Info } from "lucide-react";
import { useIsClient } from "@/lib/use-is-client";

const DEFAULT_MS = 6000;

let current = null;
let nextId = 1;
const listeners = new Set();

function emit() {
  listeners.forEach((listener) => listener(current));
}

/**
 * @param {{ tone?: "warning" | "success", title: string, body?: string, durationMs?: number }} toast
 */
export function showAppToast(toast) {
  if (!toast?.title) return;
  current = { tone: "success", durationMs: DEFAULT_MS, ...toast, id: nextId++ };
  emit();
}

export function dismissAppToast() {
  current = null;
  emit();
}

const TONES = {
  warning: {
    Icon: Info,
    accent: "var(--status-info)",
    border: "color-mix(in srgb, var(--status-info) 45%, transparent)",
  },
  success: { Icon: CircleCheck, accent: "currentColor", border: undefined },
};

const SPRING = { type: "spring", stiffness: 420, damping: 32, mass: 0.9 };

function ToastCard({ toast }) {
  const { t } = useTranslation("app");
  const reduce = useReducedMotion();
  const tone = TONES[toast.tone] || TONES.success;
  const { Icon } = tone;

  /* Pausable lifetime: the time left is carried across pauses. */
  const [paused, setPaused] = useState(false);
  const remaining = useRef(toast.durationMs);
  useEffect(() => {
    if (paused) return undefined;
    const startedAt = Date.now();
    const timer = setTimeout(() => {
      /* Only if this is still the toast on screen. */
      if (current?.id === toast.id) dismissAppToast();
    }, Math.max(0, remaining.current));
    return () => {
      clearTimeout(timer);
      remaining.current -= Date.now() - startedAt;
    };
  }, [paused, toast.id]);

  const hold = () => setPaused(true);
  const release = () => setPaused(false);

  return (
    <motion.div
      data-app-toast={toast.tone}
      layout={false}
      initial={reduce ? { opacity: 0 } : { opacity: 0, x: 72, scale: 0.96 }}
      animate={reduce ? { opacity: 1 } : { opacity: 1, x: 0, scale: 1, transition: SPRING }}
      exit={reduce ? { opacity: 0 } : { opacity: 0, x: 96, transition: { duration: 0.2, ease: [0.4, 0, 1, 1] } }}
      onMouseEnter={hold}
      onMouseLeave={release}
      onFocus={hold}
      onBlur={release}
      style={{ borderColor: tone.border }}
      className="pointer-events-auto relative flex w-full max-w-[24rem] items-start gap-3 overflow-hidden rounded-2xl border border-black/10 bg-white py-4 pl-4 pr-3 text-neutral-900 shadow-2xl"
    >
      <motion.span
        aria-hidden
        initial={reduce ? false : { scale: 0.4, rotate: -14, opacity: 0 }}
        animate={reduce ? undefined : { scale: 1, rotate: 0, opacity: 1, transition: { ...SPRING, delay: 0.12 } }}
        className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-full"
        style={{ backgroundColor: `color-mix(in srgb, ${tone.accent} 14%, transparent)`, color: tone.accent }}
      >
        <Icon className="h-[18px] w-[18px]" strokeWidth={2} />
      </motion.span>
      <div className="min-w-0 flex-1 pt-0.5">
        <p className="text-[15px] font-bold leading-snug">{toast.title}</p>
        {toast.body ? (
          <p className="mt-0.5 text-[14px] leading-snug text-neutral-700">{toast.body}</p>
        ) : null}
      </div>
      <button
        type="button"
        onClick={dismissAppToast}
        aria-label={t("toast.dismiss", "Dismiss")}
        className="-mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-lg text-neutral-500 transition hover:bg-neutral-100 hover:text-neutral-900"
      >
        <X className="h-4 w-4" />
      </button>
      {/* The lifetime, drained left to right; it pauses with the timer. */}
      <span
        aria-hidden
        data-toast-progress
        className="absolute inset-x-0 bottom-0 h-[3px] origin-left"
        style={{
          backgroundColor: tone.accent,
          animation: `app-toast-drain ${toast.durationMs}ms linear forwards`,
          animationPlayState: paused ? "paused" : "running",
        }}
      />
    </motion.div>
  );
}

export function AppToastHost() {
  const isClient = useIsClient();
  const [toast, setToast] = useState(current);

  useEffect(() => {
    listeners.add(setToast);
    return () => listeners.delete(setToast);
  }, []);

  if (!isClient) return null;

  /* The live region stays mounted so screen readers are already
     listening when a message lands in it. */
  return createPortal(
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed inset-x-3 top-3 z-[500] flex flex-col items-end gap-2 sm:inset-x-auto sm:right-6 sm:top-6"
    >
      {/* Default (sync) mode: a replacement springs in at once while the
          old card slides out beside it, rather than waiting on its exit. */}
      <AnimatePresence>
        {toast ? <ToastCard key={toast.id} toast={toast} /> : null}
      </AnimatePresence>
    </div>,
    document.body,
  );
}
