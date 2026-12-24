/**
 * GenerationOptions — the generation controls in the composer.
 * ------------------------------------------------------------------
 * Renders one OptionMenu per option the SELECTED MODEL exposes (aspect
 * ratio, image count, video duration). Each selection is stored on the
 * shared model store and sent to the generator in the request body.
 *
 * Which options appear follows from the model's kind, so a text model
 * shows none and the row disappears entirely (see
 * lib/ai/generation-options.js).
 */

"use client";

import { useEffect, useRef, useState } from "react";
import {
  Check,
  ChevronDown,
  Clock,
  LayoutGrid,
  Monitor,
  RectangleHorizontal,
  RectangleVertical,
  Square,
} from "lucide-react";
import {
  aspectOrientation,
  facetsOfSize,
  optionsForModel,
  resolveSize,
  sizeFacets,
} from "@/lib/ai/generation-options";
import {
  modelStore,
  useGenerationOptions,
  useSelectedModelEntry,
} from "@/lib/chat/model-store";
import { useTranslation } from "react-i18next";
import { tm } from "@/lib/i18n/msg";

/**
 * The icon for ONE choice.
 *
 * ⚠️ PER CHOICE, NOT PER MENU, AND ONLY FOR SIZES. Every option used to
 * draw its single icon beside every row, so a list holding 16:9, 9:16
 * and 1:1 showed the same monitor three times — the one option where the
 * rows differ in a way a picture can express. Image count and duration
 * keep one icon each, because "2 images" and "8s" have no shape.
 *
 * ⚠️ EXPLICIT JSX PER CASE, NOT A LOOKUP TABLE. Resolving the component
 * into a capitalised local — `const Icon = TABLE[key]` — and rendering
 * `<Icon />` trips react-hooks' "Cannot create components during
 * render": a capitalised binding assigned inside render is
 * indistinguishable from defining a new component each pass, which would
 * remount the subtree every time. Naming each one is what makes that
 * impossible.
 */
function ChoiceIcon({ option, choice, className }) {
  // "ratio" carries "16:9" in both fields, which aspectOrientation reads
  // through its label branch — the same per-row icons, one level up.
  if (option.key === "size" || option.key === "ratio") {
    switch (aspectOrientation(choice?.value, choice?.label)) {
      case "landscape":
        return <RectangleHorizontal className={className} />;
      case "portrait":
        return <RectangleVertical className={className} />;
      default:
        return <Square className={className} />;
    }
  }
  switch (option.icon) {
    case "LayoutGrid":
      return <LayoutGrid className={className} />;
    case "Clock":
      return <Clock className={className} />;
    case "Monitor":
      return <Monitor className={className} />;
    default:
      return <Square className={className} />;
  }
}

function OptionMenu({ option, value, onSelect }) {
  const { t } = useTranslation("chat");
  /* A choice may carry a translatable form of its label (image counts). */
  const labelOf = (c) => (c?.labelMsg ? tm(t, c.labelMsg, { count: c.value }) : c?.label);
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    function onClickOutside(e) {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false);
    }
    document.addEventListener("mousedown", onClickOutside);
    return () => document.removeEventListener("mousedown", onClickOutside);
  }, []);

  const current = option.choices.find((c) => c.value === value) || option.choices[0];

  return (
    <div className="relative shrink-0" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex items-center gap-1.5 rounded-lg px-1.5 py-1 text-sm text-muted transition-colors hover:bg-selected hover:text-ink"
      >
        {/* The trigger shows the SELECTED choice's shape, so the composer
            pill says which way round the next generation will be. */}
        <ChoiceIcon option={option} choice={current} className="h-4 w-4" />
        <span className="whitespace-nowrap">{labelOf(current)}</span>
        <ChevronDown className="h-3 w-3 opacity-50" />
      </button>

      {open && (
        // max-h + scroll: durations are per model and some providers
        // publish a lot of them (seedance-2.5 accepts 4s through 30s),
        // so an unbounded menu runs off the top of the viewport.
        <div /**
         * ⚠️ THE WIDTH CAP HAS TO BE REACHABLE, OR `truncate` NEVER FIRES.
         * `calc(100vw-1.5rem)` bounds the panel's WIDTH but not its
         * POSITION: anchored left-0 to a trigger that sits mid-composer, a
         * long label simply pushed the panel off the right edge instead of
         * ellipsising. A fixed 14rem ceiling is comfortably wider than
         * every real choice ("4 images", "16:9", "10s") and narrow enough
         * that anything longer truncates on screen rather than beyond it.
         */
        className="absolute bottom-full left-0 z-50 mb-2 flex max-h-64 min-w-[8rem] max-w-[min(14rem,calc(100vw-1.5rem))] flex-col overflow-y-auto overscroll-contain rounded-xl border border-line bg-surface p-1 shadow-2xl">
          {option.choices.map((c) => {
            const isSelected = c.value === current.value;
            return (
              <button
                type="button"
                key={String(c.value)}
                onClick={() => {
                  onSelect(c.value);
                  setOpen(false);
                }}
                /**
                 * ⚠️ `whitespace-nowrap` IS THE FIX, AND ONLY THE SELECTED
                 * ROW EXPOSED ITS ABSENCE. That row is the one carrying a
                 * Check, so it needs the icon plus its gap more than the
                 * others — past the menu's `min-w-[8rem]` floor, which the
                 * unselected rows fit inside. With nothing preventing a
                 * break the label wrapped mid-phrase: "1" above "image",
                 * doubling that row's height and pulling the column out of
                 * alignment. The TRIGGER above already had nowrap, which is
                 * why the same text read correctly in the composer.
                 */
                className={`flex items-center justify-between gap-3 whitespace-nowrap rounded-lg px-3 py-1.5 text-left text-sm transition hover:bg-sunken/60 ${
                  isSelected ? "bg-sunken text-ink" : "text-muted"
                }`}
              >
                {/* min-w-0 lets the label truncate instead of pushing the
                    row past the menu's viewport cap — nowrap alone would
                    overflow horizontally on a narrow screen. */}
                <span className="flex min-w-0 items-center gap-2">
                  <ChoiceIcon option={option} choice={c} className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{labelOf(c)}</span>
                </span>
                {/* shrink-0: the check must not be squeezed to buy the
                    label room — that trades one misalignment for another. */}
                {isSelected && <Check className="h-3.5 w-3.5 shrink-0 text-ink" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

/**
 * A model's size, as the two questions it actually asks.
 *
 * ⚠️ TWO MENUS, ONE STORED VALUE. Both write `size` and nothing else, so
 * the request body, the store's reconcileOptions and the server are
 * untouched — this is a presentation of `sizes`, not a new option.
 *
 * Why it exists: a model publishes WxH strings, and only two of them
 * ever had curated labels, so Seedance 2.0's twenty-five sizes arrived
 * as a flat list of raw dimensions. The same list is seven shapes and
 * four sharpnesses. A menu is shown only where the model offers a real
 * choice, so a two-size model still shows one menu and a one-size model
 * shows none.
 *
 * ⚠️ IT WAS VideoSizeMenus, GATED ON `kind === "video"`. Nothing in it is
 * video-specific — it reads `model.sizes`, which image models carry too —
 * so the gate meant an image model publishing more than a handful of
 * sizes would have rendered a flat list of raw dimensions, the exact
 * problem this component exists to solve.
 *
 * Lifting it is additive, not a redesign: today's image sizes
 * (1024x1024, 1536x1024, 1024x1536) are three ratios at ONE resolution,
 * so they produce the same 1:1 / 3:2 / 2:3 menu as before and no second
 * control. Verified before the gate came off.
 */
function SizeMenus({ model, value }) {
  const facets = sizeFacets(model);
  if (facets.sizes.length === 0) return null;

  const current = facetsOfSize(facets, value);
  const choose = (next) => {
    const size = resolveSize(facets, { ...current, ...next });
    if (size) modelStore.setOption("size", size);
  };

  return (
    <>
      {facets.ratios.length > 1 ? (
        <OptionMenu
          option={{
            key: "ratio",
            icon: "Square",
            choices: facets.ratios.map((r) => ({ value: r, label: r })),
          }}
          value={current.ratio}
          onSelect={(r) => choose({ ratio: r })}
        />
      ) : null}
      {facets.resolutions.length > 1 ? (
        <OptionMenu
          option={{
            key: "resolution",
            icon: "Monitor",
            choices: facets.resolutions.map((r) => ({ value: r, label: r })),
          }}
          value={current.resolution}
          onSelect={(r) => choose({ resolution: r })}
        />
      ) : null}
    </>
  );
}

export function GenerationOptions() {
  const values = useGenerationOptions();
  // Choices come from the selected model, including its own limits where
  // it publishes them (video durations/sizes differ per provider).
  const model = useSelectedModelEntry();
  const options = optionsForModel(model);
  if (options.length === 0) return null;

  return (
    <>
      {options.map((option) =>
        // Any model's sizes split into shape + sharpness; the menus
        // collapse themselves when the model offers only one of either.
        option.key === "size" ? (
          <SizeMenus key="size" model={model} value={values.size} />
        ) : (
          <OptionMenu
            key={option.key}
            option={option}
            value={values[option.key]}
            onSelect={(v) => modelStore.setOption(option.key, v)}
          />
        ),
      )}
    </>
  );
}
