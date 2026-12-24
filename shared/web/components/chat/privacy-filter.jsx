/**
 * Privacy filter — how much of the catalogue the reader will use.
 * ------------------------------------------------------------------
 * Sits in the chat header immediately after the Memory dropdown and
 * writes to lib/chat/privacy-store.js, which pushes the level into the
 * model store. The picker greys what the level excludes, in Classic and
 * in Consensus alike, and the composer refuses a send the level does
 * not allow — see isPrivacyBlocked in lib/ai/privacy.js.
 *
 * ⚠️ IT GATES, IT DOES NOT NARROW. Nothing leaves the catalogue when
 * the level rises: rows stay listed and go dim, naming the filter as
 * the reason. The alternative — removing them — moves the reader's
 * selection out from under them with nothing on screen to say why,
 * which is the exact behaviour the speed mode was redesigned to stop
 * doing (see rebuildCatalog in lib/chat/model-store.js).
 */

"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, Shield, ShieldCheck, ShieldOff } from "lucide-react";
import { PRIVACY_CHOICES, normalisePrivacy } from "@/lib/ai/privacy";
import { usePrivacyFilter } from "@/lib/chat/privacy-store";
import { StopSlider } from "@/components/ui/stop-slider";
import { useTranslation } from "react-i18next";
import { tm } from "@/lib/i18n/msg";
import { SheetBackdrop, SheetHeader, sheetAnchored, useSheetExit } from "@/components/ui/sheet";

/**
 * A face per level: an open shield, a shield, a verified shield.
 *
 * ⚠️ KEYED BY LEVEL ID, AND IT FALLS BACK, for the same reason
 * MODE_ICONS does — a level added to PRIVACY_LEVELS with no entry here
 * still renders rather than leaving a hole where an icon should be.
 */
const LEVEL_ICONS = {
  min: ShieldOff,
  mid: Shield,
  max: ShieldCheck,
};
const DEFAULT_ICON = Shield;

const iconFor = (stop) => LEVEL_ICONS[stop?.id] || DEFAULT_ICON;

export function PrivacyFilter() {
  const { t } = useTranslation("chat");
  const [level, setLevel] = usePrivacyFilter();
  /* The stops as displayed: same ids and order, translated words. */
  const stops = useMemo(
    () =>
      PRIVACY_CHOICES.map((c) => ({
        ...c,
        label: tm(t, c.labelMsg) || c.label,
        description: tm(t, c.descriptionMsg) || c.description,
      })),
    [t],
  );
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  /* Under 520px a bottom sheet (components/ui/sheet.jsx); the scrim and
     its X slide it down. The pinned max-sm panel below still serves
     521–640px. */
  const { closing, close } = useSheetExit(() => setOpen(false));

  useEffect(() => {
    function onClickOutside(e) {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false);
    }
    document.addEventListener("mousedown", onClickOutside);
    return () => document.removeEventListener("mousedown", onClickOutside);
  }, []);

  // A stored level this build does not know about falls back to the
  // default rather than leaving the track with nothing selected.
  const current = normalisePrivacy(level);
  const index = Math.max(0, PRIVACY_CHOICES.findIndex((c) => c.id === current));
  const choice = stops[index];
  /* ⚠️ THE TABLE, NOT iconFor(). Same component either way, but a
     CALL whose result is rendered counts as creating a component
     during render; a lookup does not. */
  const CurrentIcon = LEVEL_ICONS[choice.id] || DEFAULT_ICON;

  return (
    <div className="relative shrink-0" ref={ref}>
      <button
        type="button"
        data-privacy-trigger
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={t("privacy.triggerAria", "Privacy filter: {{level}}", { level: choice.label })}
        title={choice.description}
        className="flex items-center gap-1.5 rounded-lg px-1.5 py-1 text-sm text-muted transition-colors hover:bg-selected hover:text-ink"
      >
        <CurrentIcon className="h-4 w-4 shrink-0" aria-hidden />
        {/* The word "Privacy" rather than the level alone: "Min" beside
            a Memory dropdown says nothing about what it is the minimum
            OF. The level is carried by the icon and the panel.

            ⚠️ AND IT IS HIDDEN BELOW sm, which MemoryToggle has always
            done. Measured signed out at 390px, the header overflowed by
            21px with this label present — the sign-in control (then
            labelled "Connect Wallet") was clipped —
            and the two controls also disagreed about whether a label
            belongs on a phone. `sr-only` rather than `hidden`: the
            button keeps its accessible name, which aria-label above
            already carries for screen readers. */}
        <span className="whitespace-nowrap max-sm:sr-only">{t("privacy.label", "Privacy")}</span>
        <ChevronDown className="h-3 w-3 opacity-50 max-sm:hidden" aria-hidden />
      </button>

      {open && (<>
        <SheetBackdrop onClose={close} closing={closing} />
        <div
          role="dialog"
          aria-label={t("privacy.filter", "Privacy filter")}
          data-privacy-panel
          /*
            ⚠️ RIGHT-ANCHORED ON A PHONE. This control sits partway
            along the header, not at its edge like the composer's mode
            pill — measured at 390px the trigger starts at x=193, so a
            left-anchored 17rem panel ran to x=465 and 75px of it was
            off-screen. Anchoring the other way puts it at 20..292.
            Desktop keeps the left anchor, where the panel reads as
            hanging from the control (201..473 on a 1400px viewport).
          */
          /* ⚠️ `sm:left-0 sm:right-auto` IS GONE. It flipped the panel to
             left-aligned from sm up, which suited a trigger at the left
             of the header; under one at the right it pushed the panel
             off the window on desktop while mobile stayed correct — a
             break that only appears at the wider breakpoint. */
          /*
           * ⚠️ 521–640px ONLY NOW. At 520px and below the panel is the
           * shared bottom sheet (components/ui/sheet.jsx). Left as plain
           * `max-sm:`, these won the cascade over the sheet's `max-[520px]:`
           * and the sheet hung from the header — measured in the browser.
           */
          /**
           * ⚠️ PINNED TO THE VIEWPORT BELOW sm, AND THIS IS NOT COSMETIC.
           * Right-anchored under a trigger near the right edge, a panel
           * can only be as wide as the space to its left: at 390px the
           * trigger ends at x=223, so anything wider than ~211px starts
           * off the left of the screen. Measured before this line
           * existed, this panel opened at x=-49. Collapsing Privacy's
           * label to an icon is what exposed it — a narrower trigger
           * sits further right, so the panel hangs further off.
           *
           * `top-[65px]` is the header's 57px plus the same 8px gap
           * `mt-2` gives it everywhere else. It is a literal because
           * there is no header-height token to read; the suite asserts
           * the panel opens below the header, so a header that changes
           * height fails there rather than overlapping silently.
           */
          className={`absolute right-0 top-full z-50 mt-2 w-[17rem] max-w-[calc(100vw-1.5rem)] rounded-xl border border-line bg-surface p-2 shadow-2xl min-[521px]:max-sm:fixed min-[521px]:max-sm:inset-x-3 min-[521px]:max-sm:top-[65px] min-[521px]:max-sm:w-auto min-[521px]:max-sm:max-w-none ${sheetAnchored(closing)}`}
        >
          <SheetHeader title={t("privacy.filter", "Privacy filter")} onClose={close} closeLabel={t("common:actions.close", "Close")} />
          <StopSlider
            stops={stops}
            index={index}
            onPick={setLevel}
            ariaLabel={t("privacy.filter", "Privacy filter")}
            iconFor={iconFor}
          />
          {/* ⚠️ THIS LINE STAYS, unlike the mode panel's. A privacy
              control that does not say what it protects is a slider
              with three adjectives on it; the reader cannot consent to
              something unstated. One line, fixed height, so stepping
              along the track does not resize the panel under the
              cursor. */}
          <p className="mt-2 min-h-[2.5rem] px-1 text-[11.5px] leading-snug text-faint">
            {choice.description}
          </p>
        </div>
      </>)}
    </div>
  );
}
