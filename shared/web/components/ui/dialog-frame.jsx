"use client";
/**
 * The app's popup frame: a centred card on desktop and tablet, a bottom sheet on a phone.
 * ------------------------------------------------------------------
 * The values are the ones the app's popups already share — the confirm
 * dialog (components/chat/confirm-dialog.jsx), sign-in, settings, upgrade:
 *
 *   above 520px  centred both ways over a dimmed, blurred page; a
 *                rounded card on `bg-surface`, its height capped to the
 *                screen and scrolling inside when longer.
 *   520px down   the bottom sheet of components/ui/sheet.jsx: full width,
 *                pinned to the bottom edge, rounded at the top only, up to
 *                85% of the screen and scrolling inside, sliding up on open
 *                and down on close.
 *
 * It owns the ways out (Escape, a press on the backdrop, the X), which on a
 * phone slide the sheet down first; a dialog's own buttons close at once.
 *
 * ⚠️ `testId` IS ON THE OVERLAY, as the dialogs built on it always had it
 * (tests press it to close). ⚠️ `layer` is the z-index class; the default is
 * the app's popup layer, and a caller with an established stacking order
 * (components/agentic-v2/modal.jsx: z-40) keeps its own. `tone` is the
 * card colour: the agentic dialogs sit on `bg-raised`, their inputs drawn for it.
 */
import { useEffect } from "react";
import { X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { SHEET_SCROLL, sheetOverlay, sheetPanel, useSheetExit } from "@/components/ui/sheet";

export const DIALOG_SIZES = Object.freeze({ sm: "max-w-sm", md: "max-w-lg", lg: "max-w-2xl" });

/** The overlay: everything centred above 520px (a phone's sheet classes come from sheetOverlay). */
export const dialogOverlay = (layer = "z-[400]", closing = false) =>
  `fixed inset-0 ${layer} flex items-center justify-center overflow-y-auto bg-overlay/60 p-4 backdrop-blur-sm ${sheetOverlay(closing)}`;

/** The card. Capped to the screen above 520px too, so a long dialog scrolls inside instead of running off. */
export const dialogPanel = (size = "md", closing = false, tone = "bg-surface") =>
  `relative my-auto w-full ${DIALOG_SIZES[size] ?? DIALOG_SIZES.md} max-h-[calc(100dvh-2rem)] overflow-y-auto overscroll-contain rounded-2xl border border-line ${tone} p-5 text-ink shadow-2xl sm:p-6 ${sheetPanel(closing)} ${SHEET_SCROLL}`;

/**
 * A popup's answer buttons, as the leave warning draws them
 * (components/generation/leave-warning.jsx): a full-width row of equal
 * halves, outlined secondary and solid primary (its border transparent, so
 * both halves size alike: 42px tall, the same width). They work on <button> and <a>.
 * Not the agentic `btn`/`btnPrimary` (components/agentic-v2/modal.jsx):
 * those are the small toolbar buttons and stay as they are.
 */
export const DIALOG_ACTIONS = "flex w-full gap-3";
export const DIALOG_BTN_SECONDARY =
  "inline-flex flex-1 cursor-pointer items-center justify-center rounded-lg border border-line bg-raised px-3 py-2.5 text-center text-sm font-medium text-ink transition hover:bg-sunken disabled:cursor-default disabled:opacity-50";
export const DIALOG_BTN_PRIMARY =
  "inline-flex flex-1 cursor-pointer items-center justify-center rounded-lg border border-transparent bg-accent px-3 py-2.5 text-center text-sm font-semibold text-on-accent shadow-sm transition hover:opacity-90 disabled:cursor-default disabled:opacity-50";

/**
 * For popups whose own overlay scrolls (the campaign dialogs: a flex
 * `min-h-full items-center` wrapper inside an `overflow-y-auto` overlay).
 * At 520px and down the wrapper drops the card to the bottom edge and the
 * card goes full width with square bottom corners — the bottom sheet — while
 * the overlay's own scroll still reaches a card taller than the screen.
 */
export const SHEET_PIN_WRAP = "max-[520px]:items-end max-[520px]:p-0";
export const SHEET_PIN_PANEL = "max-[520px]:mb-0 max-[520px]:max-w-none max-[520px]:rounded-b-none max-[520px]:border-b-0";
/** The same for an overlay that centres with `grid place-items-center`. */
export const SHEET_PIN_GRID = "max-[520px]:place-items-end max-[520px]:p-0";

/**
 * @param {{title: string, onClose: () => void, children: import("react").ReactNode,
 *          size?: "sm"|"md"|"lg", testId?: string, layer?: string, tone?: string}} props
 */
export function DialogFrame({ title, onClose, children, size = "md", testId, layer = "z-[400]", tone = "bg-surface" }) {
  const { t } = useTranslation("common");
  const { closing, close } = useSheetExit(onClose);
  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && close();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [close]);
  return (
    <div className={dialogOverlay(layer, closing)} onClick={close} data-testid={testId} data-dialog-frame="">
      <div role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()} className={dialogPanel(size, closing, tone)}>
        <div className="mb-5 flex items-start justify-between gap-3">
          {/* Sans, medium: the title labels the dialog, it is not the loudest thing in it. */}
          <h2 className="font-sans text-lg font-medium leading-7 text-ink">
            {title}
          </h2>
          <button
            type="button"
            aria-label={t("actions.close", "Close")}
            onClick={close}
            className="-mr-1.5 -mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-full text-muted transition-colors hover:bg-selected hover:text-ink"
          >
            <X className="h-[18px] w-[18px]" aria-hidden />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
