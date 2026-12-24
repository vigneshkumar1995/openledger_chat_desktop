/**
 * Request-mode pill — which vendor serves the next turn.
 * ------------------------------------------------------------------
 * Sits beside ModelPill in the composer's controls row and writes to
 * lib/chat/mode-store.js, which the transport reads at send time. The
 * same value narrows the picker, through forMode() in the model store.
 *
 * ⚠️ IT RENDERS NOTHING UNLESS MODES_ENABLED. The gateway routes on a
 * LiteLLM tag its deployments must carry. As of 2026-10-27 they do —
 * 517 records across 124 model names, one deployment per mode — so the
 * flag is on; it stays as the switch that takes the control back off if
 * the rollout is reverted. See lib/ai/modes.js.
 *
 * ⚠️ A SLIDER, NOT A MENU. The three stops are ORDERED —
 * cheapest to fastest — and that order is the whole meaning of the
 * control. A menu presents them as unrelated alternatives and hides the
 * current one until you open it; a track shows where you are on the
 * scale at a glance, which is what the reference design does too.
 */

"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, Leaf, Scale, Sparkles, Zap } from "lucide-react";
import { DEFAULT_MODE, MODE_CHOICES, MODES_ENABLED } from "@/lib/ai/modes";
import { useRequestMode } from "@/lib/chat/mode-store";
import { StopSlider } from "@/components/ui/stop-slider";
import { useTranslation } from "react-i18next";
import { tm } from "@/lib/i18n/msg";
import { SheetBackdrop, SheetHeader, sheetAnchored, useSheetExit } from "@/components/ui/sheet";

/* MODE_CHOICES as displayed: same ids and order, translated words. */
function useModeStops() {
  const { t } = useTranslation("chat");
  return useMemo(
    () =>
      MODE_CHOICES.map((c) => ({
        ...c,
        label: tm(t, c.labelMsg) || c.label,
        description: tm(t, c.descriptionMsg) || c.description,
      })),
    [t],
  );
}

/**
 * A face per stop, so the scale is readable before the labels are.
 *
 * ⚠️ KEYED BY MODE ID, AND IT FALLS BACK. A mode added to MODE_IDS with
 * no entry here still renders — with the Default mark rather than a gap
 * where an icon should be — which is what keeps lib/ai/modes.js the one
 * place a mode is declared.
 */
const MODE_ICONS = {
  lazy: Leaf, // spends least
  mid: Scale, // balances the two
  boost: Zap, // spends most, answers soonest
};
const DEFAULT_ICON = Sparkles;

/**
 * The track itself now lives in components/ui/stop-slider.jsx, shared
 * with the privacy filter. What stays here is only what is specific to
 * MODES: which stops exist, and which face each one wears.
 */
function ModeTrack({ index, onPick }) {
  const { t } = useTranslation("chat");
  const stops = useModeStops();
  return (
    <StopSlider
      stops={stops}
      index={index}
      onPick={onPick}
      ariaLabel={t("modePill.label", "Request mode")}
      iconFor={(stop) => MODE_ICONS[stop.id] || DEFAULT_ICON}
    />
  );
}

export function ModePill() {
  const { t } = useTranslation("chat");
  const stops = useModeStops();
  const [mode, setMode] = useRequestMode();
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  /* A bottom sheet on a phone (components/ui/sheet.jsx); the scrim and its
     X slide it down. Desktop closes at once, as before. */
  const { closing, close } = useSheetExit(() => setOpen(false));

  useEffect(() => {
    function onClickOutside(e) {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false);
    }
    document.addEventListener("mousedown", onClickOutside);
    return () => document.removeEventListener("mousedown", onClickOutside);
  }, []);

  if (!MODES_ENABLED) return null;

  /**
   * A stored mode this build does not know about falls back to the
   * DEFAULT MODE rather than leaving the track with nothing selected.
   *
   * ⚠️ NOT INDEX 0 ANY MORE. Index 0 used to be "Default", which was
   * a safe place to land. With that stop removed index 0 is SAVER —
   * cheapest-providers-first — so the old line would have quietly
   * re-routed every reader with an unrecognised value onto the
   * cheapest chain. Same code, opposite meaning, purely because the
   * list in front of it changed.
   */
  const found = MODE_CHOICES.findIndex((c) => c.id === mode);
  const fallback = Math.max(0, MODE_CHOICES.findIndex((c) => c.id === DEFAULT_MODE));
  const index = found === -1 ? fallback : found;
  const current = stops[index];
  const CurrentIcon = MODE_ICONS[current.id] || DEFAULT_ICON;

  return (
    <div className="relative shrink-0" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={t("modePill.triggerAria", "Request mode: {{mode}}", { mode: current.label })}
        title={current.description}
        className="flex items-center gap-1.5 rounded-lg px-1.5 py-1 text-sm text-muted transition-colors hover:bg-selected hover:text-ink"
      >
        {/* The active mode's own icon, not a generic gauge: the setting
            is then legible from the composer row without opening it. */}
        <CurrentIcon className="h-4 w-4 shrink-0" aria-hidden />
        <span className="whitespace-nowrap">{current.label}</span>
        <ChevronDown className="h-3 w-3 opacity-50" aria-hidden />
      </button>

      {open && (<>
        <SheetBackdrop onClose={close} closing={closing} />
        {/* Width is set by the three labels, which do not wrap; the cap
           keeps it on screen on a narrow phone.

           ⚠️ THE DESCRIPTION LINE AND MODEL COUNT USED TO LIVE HERE and
           were removed on request. The descriptions survive as `title`
           on this button and on each label, which is the only remaining
           hint of what Saver and Boost actually do — so if those go
           too, the modes become four names and an order. */}
        <div
          role="dialog"
          aria-label={t("modePill.label", "Request mode")}
          className={`absolute bottom-full left-0 z-50 mb-2 w-[17rem] max-w-[calc(100vw-1.5rem)] rounded-xl border border-line bg-surface p-2 shadow-2xl ${sheetAnchored(closing)}`}
        >
          <SheetHeader title={t("modePill.label", "Request mode")} onClose={close} closeLabel={t("common:actions.close", "Close")} />
          <ModeTrack index={index} onPick={setMode} />
        </div>
      </>)}
    </div>
  );
}
