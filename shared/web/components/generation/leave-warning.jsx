"use client";

/**
 * The one "you're leaving while something is generating" warning, for
 * Quick Chat, Agentic Chat and Tools. Mounted once (app/layout.js).
 * ------------------------------------------------------------------
 * Order (fixed by the brief): Octo, title, description, Cancel / It's Okay.
 * The title and description name the active kind only: image, video or text.
 *
 * Two ways in, one popup:
 *  - in-app LINKS: a capture-phase click listener stops the navigation
 *    before Next's <Link> (or a plain <a>) sees the click, asks, and on
 *    "It's Okay" navigates itself;
 *  - code that navigates (sidebar buttons, Log out) awaits confirmLeave()
 *    from lib/generation/leave-guard.js.
 * Either way the question goes through leave-guard, so it is asked once.
 *
 * ⚠️ NAVIGATION ASKS ONLY FOR TOOLS (2026-12-11). Quick Chat, Agentic
 * Chat and Compare generate in the background, so links and sidebar
 * buttons pass straight through for them; only a generation reported
 * with `holdsNavigation` (a Tools workspace) is asked about. Log out and
 * tab close / refresh still ask for every generation.
 *
 * Tab close, refresh, typing a new address: browsers allow NO custom
 * popup there, only their own generic "Leave site?" dialog. That dialog
 * is requested (beforeunload) while something is generating — its text is
 * the browser's, not ours. Added at the user's request, 2026-12-10.
 * After "It's Okay" in our popup it is skipped, so nobody is asked twice.
 */

import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { useTranslation } from "react-i18next";
import { currentGeneration, navigationGeneration } from "@/lib/generation/active-generations";
import { answerLeave, confirmLeave, leaveApproved, usePendingLeave } from "@/lib/generation/leave-guard";
import { SHEET_SCROLL, sheetOverlay, sheetPanel, useSheetExit } from "@/components/ui/sheet";

/** ⚠️ STAND-IN ART: swap for the sad Octo once it is supplied (one path). */
export const LEAVE_WARNING_ART = "/tools-hub/octo-mascot.webp";

/**
 * Is this click an in-app navigation we should ask about? Anything the
 * browser opens elsewhere (new tab, modifier keys, download, another
 * origin) or that stays on the same page (hash links) is left alone.
 */
export function leavingHref(event, doc = document) {
  if (event.defaultPrevented || event.button !== 0) return null;
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return null;
  const a = event.target?.closest?.("a[href]");
  if (!a || a.hasAttribute("download")) return null;
  const target = a.getAttribute("target");
  if (target && target !== "_self") return null;
  let url;
  try {
    url = new URL(a.getAttribute("href"), doc.location.href);
  } catch {
    return null;
  }
  if (url.origin !== doc.location.origin) return null;
  if (url.pathname === doc.location.pathname && url.search === doc.location.search) return null;
  return url.pathname + url.search + url.hash;
}

export function LeaveWarning() {
  const { t } = useTranslation("common");
  const router = useRouter();
  const pending = usePendingLeave();
  const routerRef = useRef(router);
  // A bottom sheet on a phone: Escape and the scrim slide it down before
  // answering "stay". The two buttons answer at once.
  const { closing, close: stay } = useSheetExit(() => answerLeave(false));
  useEffect(() => {
    routerRef.current = router;
  }, [router]);

  // Links: ask before Next's router (or the browser) acts on the click.
  useEffect(() => {
    const onClick = (event) => {
      if (!navigationGeneration()) return;
      const href = leavingHref(event);
      if (!href) return;
      event.preventDefault();
      event.stopPropagation();
      confirmLeave().then((ok) => {
        if (ok) routerRef.current.push(href);
      });
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, []);

  // Tab close / refresh: the browser's own dialog, only while generating.
  useEffect(() => {
    const onBeforeUnload = (event) => {
      if (!currentGeneration() || leaveApproved()) return;
      event.preventDefault();
      // Older Chrome/Safari need returnValue set; its text is ignored everywhere.
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, []);

  useEffect(() => {
    if (!pending) return undefined;
    const onKey = (e) => {
      if (e.key === "Escape") stay();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pending, stay]);

  if (!pending || typeof document === "undefined") return null;

  const kind = pending.kind;
  const title =
    kind === "image"
      ? t("leaveWarning.title.image", "Your image is still generating")
      : kind === "video"
        ? t("leaveWarning.title.video", "Your video is still generating")
        : t("leaveWarning.title.text", "Your text is still generating");
  const body =
    kind === "image"
      ? t("leaveWarning.body.image", "Currently, if you close the application while your image request is being processed or the image is still generating, the image rendering will stop, but the consumed credits will not be refunded.")
      : kind === "video"
        ? t("leaveWarning.body.video", "Currently, if you close the application while your video request is being processed or the video is still generating, the video rendering will stop, but the consumed credits will not be refunded.")
        : t("leaveWarning.body.text", "Currently, if you close the application while your text request is being processed or the text is still generating, the text rendering will stop, but the consumed credits will not be refunded.");

  return createPortal(
    <div className={`fixed inset-0 z-[450] flex items-center justify-center bg-overlay/60 p-4 backdrop-blur-sm ${sheetOverlay(closing)}`} onClick={stay} role="presentation" data-testid="leave-warning-backdrop">
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="leave-warning-title"
        aria-describedby="leave-warning-body"
        className={`relative flex w-full max-w-sm flex-col items-center rounded-2xl border border-line bg-surface p-6 text-center text-ink shadow-2xl ${sheetPanel(closing)} ${SHEET_SCROLL}`}
        onClick={(e) => e.stopPropagation()}
        data-testid="leave-warning"
        data-kind={kind}
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- small static mascot in a portal */}
        <img src={LEAVE_WARNING_ART} alt="" width={112} height={112} decoding="async" className="mb-4 h-28 w-28 object-contain" data-testid="leave-warning-art" />
        <h2 id="leave-warning-title" className="mb-2 text-lg font-semibold text-ink">
          {title}
        </h2>
        <p id="leave-warning-body" className="mb-6 text-sm leading-relaxed text-muted">
          {body}
        </p>
        <div className="flex w-full gap-3">
          <button type="button" autoFocus onClick={() => answerLeave(false)} className="flex-1 cursor-pointer rounded-lg border border-line bg-raised py-2.5 text-sm font-medium text-ink transition hover:bg-sunken" data-testid="leave-warning-cancel">
            {t("common:actions.cancel", "Cancel")}
          </button>
          <button type="button" onClick={() => answerLeave(true)} className="flex-1 cursor-pointer rounded-lg bg-accent py-2.5 text-sm font-semibold text-on-accent shadow-sm transition hover:opacity-90" data-testid="leave-warning-ok">
            {t("leaveWarning.ok", "It's Okay")}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
