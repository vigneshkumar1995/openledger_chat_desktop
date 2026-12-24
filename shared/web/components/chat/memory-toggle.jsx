/**
 * Memory, in the chat header.
 * ------------------------------------------------------------------
 * A shortcut to the two switches people actually change — "Save
 * memories from chats" and "Use memory" — for the trips to Settings
 * that were not worth making.
 *
 * ⚠️ NO STATE OF ITS OWN. Both rows read and write the same store the
 * Settings panel does, so flipping one there moves it here and the
 * other way round, in this tab and in any other. That is what
 * lib/memory/settings-store.js is for — see the note at the top of it.
 * Nothing about synchronisation lives in this file.
 *
 * ⚠️ IT DOES NOT CARRY "Share memory with external models". That one
 * decides whether your memory leaves the machine, which is not a thing
 * to flip in passing from a header; it stays in Settings → Memory.
 */

"use client";

import { useEffect, useRef, useState } from "react";
import { Brain, ChevronDown } from "lucide-react";
import {
  loadMemorySettings,
  patchMemorySetting,
  useMemorySettings,
} from "@/lib/memory/settings-store";
import { Toggle } from "@/components/modals/memory-modal";
import { useTranslation } from "react-i18next";
import { SheetBackdrop, SheetHeader, sheetAnchored, useSheetExit } from "@/components/ui/sheet";

/**
 * One labelled switch.
 *
 * Declared at module level, not inside MemoryToggle: a component built
 * during render trips react-compiler's "Cannot create components during
 * render" and remounts its subtree on every parent render.
 */
function SettingRow({ title, description, note, checked, dimmed, onChange }) {
  return (
    <div
      className={`flex items-start justify-between gap-3 rounded-lg px-2 py-2 transition-opacity ${
        dimmed ? "opacity-55" : ""
      }`}
    >
      <div className="min-w-0">
        <h3 className="text-[13px] font-medium text-ink">{title}</h3>
        <p className="mt-0.5 text-[11.5px] leading-snug text-faint">
          {description}
        </p>
        {/*
          ⚠️ SHOWN, NOT ENFORCED. policy.js gates extraction on
          `memoryEnabled && extractionEnabled`, so this row genuinely
          does nothing while Use memory is off. The switch stays live
          anyway: disabling it would throw away the setting the moment
          memory was turned off, and the value has to survive so that
          turning memory back on restores what the user chose.
        */}
        {note && (
          <p className="mt-1 text-[11px] font-medium leading-snug text-muted">
            {note}
          </p>
        )}
      </div>
      <Toggle checked={checked} onChange={onChange} aria-label={title} />
    </div>
  );
}

export function MemoryToggle() {
  const { t } = useTranslation("chat");
  const settings = useMemorySettings();
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  /* Under 520px a bottom sheet (components/ui/sheet.jsx); Escape, the
     scrim and its X slide it down. The pinned max-sm panel below still
     serves 521–640px. */
  const { closing, close } = useSheetExit(() => setOpen(false));

  useEffect(() => {
    loadMemorySettings();
  }, []);

  // Same dismissal contract as the composer's mode pill: a click
  // anywhere outside closes it, and so does Escape.
  useEffect(() => {
    function onClickOutside(e) {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false);
    }
    function onKeyDown(e) {
      if (e.key === "Escape") close();
    }
    document.addEventListener("mousedown", onClickOutside);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onClickOutside);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [close]);

  /**
   * ⚠️ A PLACEHOLDER WHILE IT LOADS, NOT A DEFAULT. Both of these
   * default to true, so rendering the defaults would show ON to someone
   * who has turned them OFF — for as long as IndexedDB takes to answer,
   * on every page load. The trigger is inert until the real values
   * arrive, so the panel can never open onto a guess.
   */
  const loading = settings === null;
  const useMemory = Boolean(settings?.memoryEnabled);
  const saveFromChats = Boolean(settings?.extractionEnabled);

  return (
    <div className="relative shrink-0" ref={ref}>
      <button
        type="button"
        /* Matches data-privacy-trigger on the sibling control. Without
           it the only handle is aria-label, and a suite that reaches
           for a data attribute silently finds nothing. */
        data-memory-trigger
        onClick={() => !loading && setOpen((v) => !v)}
        disabled={loading}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={t("memoryToggle.settings", "Memory settings")}
        title={
          loading
            ? t("memoryToggle.label", "Memory")
            : useMemory
              ? t("memoryToggle.on", "Memory is on — the assistant can use your saved memories.")
              : t("memoryToggle.off", "Memory is off — saved memories are not used, and no new ones are saved.")
        }
        className="flex items-center gap-1.5 rounded-lg px-1.5 py-1 text-sm text-muted transition-colors hover:bg-selected hover:text-ink disabled:cursor-default disabled:opacity-60 disabled:hover:bg-transparent"
      >
        {/* Accent while memory is in use, so the state is legible from
            the header without opening the panel. */}
        <Brain
          className={`h-4 w-4 shrink-0 transition-colors ${
            !loading && useMemory ? "text-accent" : "text-faint"
          }`}
          aria-hidden
        />
        <span className="whitespace-nowrap max-sm:sr-only">{t("memoryToggle.label", "Memory")}</span>
        <ChevronDown className="h-3 w-3 opacity-50 max-sm:hidden" aria-hidden />
      </button>

      {open && !loading && (<>
        <SheetBackdrop onClose={close} closing={closing} />
        {/* Opens downward: this sits in the header, and nothing in the
           header chain clips it. The cap keeps it on screen on a phone. */}
        <div
          role="dialog"
          aria-label={t("memoryToggle.settings", "Memory settings")}
          /* ⚠️ RIGHT-ALIGNED BECAUSE THE TRIGGER IS AT THE RIGHT EDGE.
             This was `left-0`, which was correct while Memory sat at the
             left of the header. From the right end a left-aligned 20rem
             panel starts at the trigger and runs off the window — it is
             the kind of break that is invisible until someone opens it,
             so header-controls-placement.mjs measures the panel's box
             rather than its presence. */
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
          className={`absolute right-0 top-full z-50 mt-2 w-[20rem] max-w-[calc(100vw-1.5rem)] rounded-xl border border-line bg-surface p-1.5 shadow-2xl min-[521px]:max-sm:fixed min-[521px]:max-sm:inset-x-3 min-[521px]:max-sm:top-[65px] min-[521px]:max-sm:w-auto min-[521px]:max-sm:max-w-none ${sheetAnchored(closing)}`}
        >
          <SheetHeader title={t("memoryToggle.settings", "Memory settings")} onClose={close} closeLabel={t("common:actions.close", "Close")} />
          {/* Same order as Settings → Memory, so the two surfaces read
              alike and neither has to be learned twice. */}
          <SettingRow
            title={t("memoryToggle.extraction.title", "Save memories from chats")}
            description={t("memoryToggle.extraction.description", "Automatically save useful details about you as you chat.")}
            note={useMemory ? null : t("memoryToggle.extraction.needsMemory", "Needs Use memory")}
            dimmed={!useMemory}
            checked={saveFromChats}
            onChange={(next) => patchMemorySetting("extractionEnabled", next)}
          />

          <div className="mx-2 h-px bg-line/50" />

          <SettingRow
            title={t("memoryToggle.use.title", "Use memory")}
            description={t("memoryToggle.use.description", "Allow the assistant to use your saved memories in new chats.")}
            checked={useMemory}
            onChange={(next) => patchMemorySetting("memoryEnabled", next)}
          />
        </div>
      </>)}
    </div>
  );
}
