/**
 * ModelPill — the composer's model picker.
 * ------------------------------------------------------------------
 * Brand icons from sample `/public/Models` SVGs (or letter badge) +
 * the gateway's own visibility pills next to each model name.
 */

"use client";

import { useCallback, useEffect, useMemo, useRef, useState, Fragment } from "react";
import { useSelector } from "react-redux";
import {
  ArrowDownUp,
  Check,
  ChevronDown,
  Cpu,
  Lock,
  Globe,
  Search,
  Sparkles,
  Star,
  VenetianMask,
  X,
} from "lucide-react";
import {
  loadCatalog,
  modelStore,
  reloadCatalog,
  useCatalogMode,
  useCatalogPrivacy,
  useCatalogStatus,
  useModelCatalog,
  useSelectedModel,
} from "@/lib/chat/model-store";
import { MODE_LABEL_MSGS, isModeBlocked } from "@/lib/ai/modes";
import { PRIVACY_LABEL_MSGS, isPrivacyBlocked } from "@/lib/ai/privacy";
import {
  DEFAULT_CAPABILITY_FILTER,
  MODEL_TABS,
  PLACEHOLDER_MESSAGE_MSG,
  directionIdsForKind,
  filterLabelMsg,
  tabLabelMsg,
  filtersForTab,
  getTab,
  tabForModel,
  tabHasModel,
  tabKinds,
} from "@/lib/ai/model-tabs";
import { capabilityRank, hasCapability } from "@/lib/ai/capabilities";
import {
  VISIBILITY_ALL,
  isUnfilteredModel,
  matchesVisibility,
  visibilityFiltersFor,
  visibilityValuesOf,
} from "@/lib/ai/model-visibility";
import { isAutoModel } from "@/lib/ai/auto-model-client";
import { isAudioKind } from "@/lib/ai/registry";
import { clearCreditBlock } from "@/lib/billing/credit-block-store";
import { audioUnavailableReason, isAudioModelSendable } from "@/lib/ai/audio-inputs";
import { isModelLocked, requiredPlanFor, tierPriority } from "@/lib/ai/model-access";
import { useSendGate } from "@/lib/chat/send-gate";
import { useUserPlan } from "@/lib/chat/plan-store";
import { clearModelLockAlert, setModelLockAlert } from "@/lib/chat/model-lock-store";
import { buildModelLockAlert } from "@/lib/chat/model-lock-message";
import { useAgentChat } from "./agent-context";
import { favouritesStore, useFavourites } from "@/lib/chat/favourites-store";
import { useRecentModels } from "@/lib/chat/recent-models-store";
import { getGuestId } from "@/lib/chat/store";
import { ModelIcon, modelHaystack } from "./model-icon";
import { BRAND_NAMES, brandIconSrc, isColorModelIcon, modelProviderKey } from "@/lib/ai/model-display";
import { ModelInfoCard } from "./model-info-card";
import { HoverTooltip } from "./hover-tooltip";
import { VISIBILITY_ALL_LABEL_MSG, visibilityDescriptionMsg, visibilityLabelMsg } from "@/lib/ai/model-visibility";
import { useTranslation } from "react-i18next";
import { msg, tm } from "@/lib/i18n/msg";
import { formatCreditAmount } from "@/lib/agentic-v2/money";
import { useCreditsRate } from "@/lib/billing/usage-store";
import { priceSummary } from "@/lib/chat/model-price-summary";
import { modelPromo, promoOriginalCredits } from "@/lib/billing/model-promo";
import { ModelPromoBadge, PromoWasPrice } from "./model-promo-price";
import { latestRank } from "@/lib/ai/latest-models";
import { isMatureOn, requestMatureConsent } from "@/lib/chat/mature-store";

const SMALLEST_SHOWN_CREDITS = 0.01;

/** A picker row's price line in credits, or null when the price or rate is unknown. */
function priceWords(summary, t) {
  if (!summary) return null;
  switch (summary.kind) {
    case "image": {
      const price = formatCreditAmount(summary.credits);
      return summary.from
        ? t("chat:picker.price.imageFrom", "from {{price}} / image", { price })
        : t("chat:picker.price.image", "{{price}} / image", { price });
    }
    case "video": {
      const price = formatCreditAmount(summary.credits);
      return summary.resolution
        ? t("chat:picker.price.videoAt", "{{price}} / sec at {{resolution}}", { price, resolution: summary.resolution })
        : t("chat:picker.pricePerSecond", "{{price}} per second", { price });
    }
    case "perSecond":
      return t("chat:picker.pricePerSecond", "{{price}} per second", { price: formatCreditAmount(summary.credits) });
    case "perMessage":
      return summary.credits < SMALLEST_SHOWN_CREDITS
        ? t("chat:picker.price.perMessageUnder", "Under {{price}} per message", {
            price: formatCreditAmount(SMALLEST_SHOWN_CREDITS),
          })
        : t("chat:picker.price.perMessage", "About {{price}} per message", {
            price: formatCreditAmount(summary.credits),
          });
    default:
      return null;
  }
}

/* ------------------------------------------------------------------ */
/*  Brand icon + visibility pills — /Models assets + letter badges    */
/* ------------------------------------------------------------------ */

/**
 * The info card's minimum height, mirroring the `min-h` it renders with
 * (components/chat/model-info-card.jsx). Kept in step so the clamp that
 * keeps the card inside the panel is exact rather than approximate.
 */
const MIN_CARD_RESERVE = 168;

/**
 * How long the card survives after the pointer leaves the row or the
 * card. Long enough to cross between them without a steady hand, short
 * enough that moving away feels immediate.
 */
const HOVER_GRACE_MS = 160;

/** Letter badge when no brand asset exists for that model. */
/** `className` is the token-based path (preferred); `style` carries the
 *  per-visibility palettes below. */
function TagPill({ label, title, style, className = "" }) {
  return (
    <span
      title={title}
      className={`inline-flex shrink-0 items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold leading-none whitespace-nowrap ${className}`}
      style={style}
    >
      {label}
    </span>
  );
}

/*
 * The "this model needs a picture" pill USED TO LIVE HERE, and it was
 * removed on purpose rather than hidden.
 *
 * It existed to flag the models that take a picture as input —
 * image editors (IMAGE_TO_IMAGE without TEXT_TO_IMAGE) and
 * image-to-video models. Both of those now have a tab of their own in
 * the strip above the list, so on the only tabs where the pill could
 * appear, every row carried it: a badge that is true of everything
 * present says nothing. `requiresImage` is still set by
 * lib/ai/image-models.js and lib/ai/video-models.js and is still what
 * the composer uses to demand an attachment — only the badge is gone.
 */


/**
 * Palettes for the values the gateway publishes today, reusing the
 * colours these pills already had. An UNKNOWN value falls back to the
 * neutral swatch rather than being dropped, so a value the backend adds
 * later still renders without a code change.
 */
const VISIBILITY_STYLES = {
  tee: { color: "#059669", backgroundColor: "#D1FAE5", borderColor: "#A7F3D0" },
  incognito: { color: "#7C3AED", backgroundColor: "#F3E8FF", borderColor: "#DDD6FE" },
};
const VISIBILITY_FALLBACK = {
  color: "#475569",
  backgroundColor: "#E2E8F0",
  borderColor: "#CBD5E1",
};

/**
 * The model's visibility values, cleaned up for rendering.
 *
 * Accepts the array the API sends (["TEE","uncensored"]) and a comma
 * string, since one deployment sending the other shape should not blank
 * the pills. Blanks and duplicates are dropped.
 *
 * @returns {string[]} empty when the field is missing or has no values
 */
/* ⚠️ MOVED TO lib/ai/model-visibility.js, not copied: the pills and the
   visibility FILTER have to read `visibility` the same way, or a filter
   could hide a model whose own row shows the tag being filtered on. */
const visibilityValues = visibilityValuesOf;

/**
 * Visibility pills, straight from the API.
 *
 * Labels are shown exactly as sent, so the card always reflects what the
 * gateway currently reports. No values -> no pills, and the row simply
 * takes no space.
 */
/**
 * The icon form of a visibility tag.
 *
 * ⚠️ ICONS ONLY WHERE THE ROW IS ALREADY CROWDED. Council's row carries
 * a judge radio and a council switch as well as the name, and two word
 * pills pushed those columns out of line. Chat's row has the space, so
 * it keeps the words — the tooltip carries the meaning in both.
 */
function TagIcon({ value, className }) {
  const key = String(value).toLowerCase();
  if (key === "web") return <Globe className={className} />;
  if (key === "incognito") return <VenetianMask className={className} />;
  return <Cpu className={className} />;
}

function ModelTags({ model, compact = false }) {
  const { t } = useTranslation("chat");
  /* The tooltip stays null (no tooltip) when there is no description. */
  const descriptionOf = (value) => {
    const description = visibilityDescriptionMsg(value);
    return description ? tm(t, description) : null;
  };
  const values = visibilityValues(model);
  if (values.length === 0) return null;

  if (compact) {
    return (
      <div className="flex shrink-0 items-center gap-1">
        {values.map((value) => (
          <HoverTooltip key={value} content={descriptionOf(value)}>
            <span
              aria-label={tm(t, visibilityLabelMsg(value))}
              className={`grid h-6 w-6 place-items-center rounded-full border ${
                VISIBILITY_STYLES[value.toLowerCase()] || VISIBILITY_FALLBACK
              }`}
            >
              <TagIcon value={value} className="h-3.5 w-3.5" />
            </span>
          </HoverTooltip>
        ))}
      </div>
    );
  }

  return (
    <div className="flex shrink-0 items-center gap-1">
      {values.map((value) => (
        /*
         * The label alone ("Incognito") says nothing about what happens
         * to the prompt, which is the only reason these tags exist. The
         * copy lives in lib/ai/model-visibility.js so the pill and the
         * info card can never describe the same tag differently.
         */
        <HoverTooltip key={value} content={descriptionOf(value)}>
          <TagPill
            label={tm(t, visibilityLabelMsg(value))}
            style={VISIBILITY_STYLES[value.toLowerCase()] || VISIBILITY_FALLBACK}
          />
        </HoverTooltip>
      ))}
    </div>
  );
}

/**
 * Which plan unlocks a locked model, as one badge: the lock and the plan
 * name belong together, and a colour per tier makes Pro+ and Enterprise
 * tell apart at a glance rather than by reading.
 *
 * An unrecognised plan still renders, in neutral grey — a tier the
 * backend adds later needs no change here.
 */
const LOCK_STYLES = {
  pro: "border-sky-500/30 bg-sky-500/10 text-sky-500",
  pro_plus: "border-info/30 bg-info/10 text-info",
  enterprise: "border-indigo-500/30 bg-indigo-500/10 text-indigo-500",
};

/**
 * The signed-out lock. Not a plan — no upgrade unlocks these, signing in
 * does — so it carries its own label and title instead of a plan name.
 */
const SIGN_IN_LOCK = {
  id: "signin",
  name: msg("chat:picker.lock.signIn", "Sign in"),
  title: msg("chat:picker.lock.signInTitle", "Sign in to use this model"),
};

function LockBadge({ plan }) {
  const { t } = useTranslation("chat");
  const name = tm(t, plan.name);
  return (
    <span
      title={plan.title ? tm(t, plan.title) : t("picker.lock.planTitle", "Available on the {{plan}} plan", { plan: name })}
      className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold leading-none whitespace-nowrap ${
        LOCK_STYLES[plan.id] || "border-line bg-sunken text-muted"
      }`}
    >
      <Lock className="h-2.5 w-2.5 shrink-0" aria-hidden />
      {name}
    </span>
  );
}

/* ------------------------------------------------------------------ */

/**
 * Generation-direction filter, shown at the right of the tab strip on
 * any tab that has a dropdown of directions to choose between — today
 * just Image (All / Text-to-Image / Image-to-Image). Video's directions
 * are tabs instead (see lib/ai/model-tabs.js), so it never reaches this
 * menu. `filters` comes from the active tab, so Text and Video render no
 * menu at all.
 *
 * A capability with no models is DISABLED rather than hidden — it tells
 * the user the capability exists and is simply not served yet, which a
 * missing row would not. Defined at module scope so it isn't re-created (and the
 * menu re-mounted) on every render of the picker.
 */
/**
 * Narrow the list to models carrying a visibility tag.
 *
 * ⚠️ A SEPARATE MENU FROM THE CAPABILITY ONE, DELIBERATELY. That one
 * answers "what does this model make"; this answers "what happens to my
 * prompt". Folding them together would put two unrelated questions
 * behind one control whose label could only describe one of them.
 *
 * `filters` arrives as a prop for the same reason the capability menu's
 * does: the options are DERIVED from the catalogue, so this component
 * cannot know them — see visibilityFiltersFor.
 */
function VisibilityFilterMenu({ filters, value, counts, open, onToggle, onSelect }) {
  const { t } = useTranslation("chat");
  const labelOf = (filter) =>
    filter.id === VISIBILITY_ALL ? tm(t, VISIBILITY_ALL_LABEL_MSG) : tm(t, visibilityLabelMsg(filter.id, filter.label));
  const current = filters.find((f) => f.id === value) || filters[0];

  return (
    /* The TRIGGER AND THE PANEL TOGETHER — see the outside-click effect
       in ModelPickerPanel for why both have to be inside the marked
       element rather than just the dropdown. */
    <div data-filter-menu className="relative shrink-0">
      <button
        type="button"
        onClick={onToggle}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={t("picker.visibility.aria", "Visibility: {{filter}}", { filter: labelOf(current) })}
        title={t("picker.visibility.title", "Filter by visibility")}
        className="flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-1.5 text-[12px] font-medium text-muted transition hover:text-ink"
      >
        {labelOf(current)}
        <ChevronDown className={`h-3.5 w-3.5 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>

      {open && (
        <div
          role="menu"
          className="absolute right-0 top-full z-50 mt-2 flex w-56 flex-col overflow-hidden rounded-xl border border-line bg-surface p-1 shadow-2xl"
        >
          {filters.map((filter) => {
            const count = counts[filter.id] ?? 0;
            const unavailable = count === 0 && filter.id !== VISIBILITY_ALL;
            const isSelected = filter.id === value;
            return (
              <button
                key={filter.id}
                type="button"
                role="menuitem"
                disabled={unavailable}
                onClick={() => onSelect(filter.id)}
                className={`flex items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-[13px] transition ${
                  isSelected ? "bg-selected text-ink" : "text-muted hover:bg-selected hover:text-ink"
                } disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent`}
              >
                <span className="truncate">{labelOf(filter)}</span>
                <span className="shrink-0 text-xs tabular-nums text-faint">{count}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

function CapabilityFilterMenu({ filters, value, counts, open, onToggle, onSelect, kind }) {
  const { t } = useTranslation("chat");
  const labelOf = (filter) => tm(t, filterLabelMsg(filter, kind));
  const current = filters.find((f) => f.id === value) || filters[0];

  return (
    /* Trigger + panel; see VisibilityFilterMenu above. */
    <div data-filter-menu className="relative shrink-0">
      <button
        type="button"
        onClick={onToggle}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={t("picker.capability.aria", "Generation type: {{filter}}", { filter: labelOf(current) })}
        title={t("picker.capability.title", "Filter by type")}
        className="flex items-center gap-1 whitespace-nowrap rounded-full  px-2.5 py-1.5 text-[12px] font-medium text-muted transition hover:text-ink"
      >
        {labelOf(current)}
        <ChevronDown className={`h-3.5 w-3.5 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>

      {open && (
        <div
          role="menu"
          className="absolute right-0 top-full z-50 mt-2 flex w-56 flex-col overflow-hidden rounded-xl border border-line bg-surface p-1 shadow-2xl"
        >
          {filters.map((filter) => {
            const count = counts[filter.id] ?? 0;
            const unavailable = count === 0 && filter.id !== DEFAULT_CAPABILITY_FILTER;
            const isSelected = filter.id === value;
            return (
              <button
                key={filter.id}
                type="button"
                role="menuitem"
                disabled={unavailable}
                onClick={() => onSelect(filter.id)}
                className={`flex items-center justify-between gap-3 rounded-lg px-3 py-1.5 text-left text-sm transition ${
                  unavailable
                    ? "cursor-not-allowed text-faint"
                    : isSelected
                      ? "bg-sunken text-ink"
                      : "text-muted hover:bg-sunken/60"
                }`}
              >
                <span className="whitespace-nowrap">{labelOf(filter)}</span>
                {unavailable ? (
                  <span className="whitespace-nowrap text-[10px] uppercase tracking-wide">
                    {t("picker.capability.notYet", "Not available yet")}
                  </span>
                ) : (
                  /*
                    ⚠️ THE COUNT IS WHAT MAKES THIS MENU READABLE. Every
                    video model the gateway offers advertises both
                    directions, so choosing one returns the same list in
                    the same order — which reads as a control that does
                    nothing. The number says why: all of them qualify.
                    It also turns informative the day the catalogue
                    stops being uniform.
                  */
                  <span className="flex shrink-0 items-center gap-2">
                    <span className="tabular-nums text-[11px] text-faint">{count}</span>
                    {isSelected && <Check className="h-3.5 w-3.5 shrink-0" />}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Provider row — All + featured providers + More                    */
/* ------------------------------------------------------------------ */

/** The provider row's "no filter" and "no known brand" values. */
const PROVIDER_ALL = "all";
const PROVIDER_OTHER = "other";
/**
 * These lead the row, in this order, whenever the tab has a model of
 * theirs; every other provider follows A–Z, "Other" last. The order is the
 * product's call (the reference design), not a ranking by count.
 */
const FEATURED_PROVIDERS = ["chatgpt", "claude", "gemini", "kimi"];

const providerOf = (m) => modelProviderKey(m) ?? PROVIDER_OTHER;

/**
 * GPT models lead the default order (after the selection, Auto, the
 * latest models, recents and favourites — see the comparator). "GPT" means the NAME starts with
 * it (GPT 5.6 Sol, GPT OSS 120B, GPT Image 2), not every OpenAI model.
 */
const isGptModel = (m) => /^gpt\b/i.test(m?.label || "");

function ProviderMark({ provider }) {
  if (provider === PROVIDER_OTHER) return <Sparkles className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden />;
  const src = brandIconSrc(provider);
  if (!src) return null;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt="" className={`h-3.5 w-3.5 shrink-0 ${isColorModelIcon(src) ? "" : "dark:invert"}`} />
  );
}

const PROVIDER_PILL =
  "inline-flex h-7 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 text-[12px] transition-colors";
const pillState = (active) =>
  active ? "border-line-strong bg-selected font-semibold text-ink" : "border-line font-medium text-muted hover:bg-selected/50 hover:text-ink";

/**
 * Let a plain mouse wheel scroll a sideways strip — the same rule as the
 * tab strip's own effect in ModelPickerPanel (see there for why it is a
 * native, non-passive listener and why it only intercepts when the strip
 * can actually move).
 */
function useSidewaysWheel(ref) {
  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const onWheel = (e) => {
      const max = el.scrollWidth - el.clientWidth;
      if (max <= 0) return;
      const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      if (!delta) return;
      const next = Math.min(max, Math.max(0, el.scrollLeft + delta));
      if (next === el.scrollLeft) return;
      e.preventDefault();
      el.scrollLeft = next;
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [ref]);
}

/**
 * The provider row: All, then EVERY provider on this tab as a pill, on one
 * line that scrolls sideways like the type tabs (no More menu — the user
 * asked for every provider in view). It CUTS the list, like the visibility
 * menu (a provider is a requirement, not a preference) — and never cuts
 * Auto.
 *
 * `trailing` is pinned at the right end, OUTSIDE the scrolling strip: a
 * tabless picker (Compare) puts its All models / type menus there, and a
 * dropdown inside an overflow strip would be clipped.
 */
function ProviderRow({ providers, value, onSelect, trailing = null }) {
  const { t } = useTranslation("chat");
  const stripRef = useRef(null);
  const nameOf = (p) => (p === PROVIDER_OTHER ? t("picker.provider.other", "Other") : BRAND_NAMES[p] || p);
  useSidewaysWheel(stripRef);
  // The chosen pill in view on open and on every change — `block:
  // "nearest"` so the popup itself never scrolls (see the tab strip).
  useEffect(() => {
    stripRef.current?.querySelector('[aria-pressed="true"]')?.scrollIntoView?.({ block: "nearest", inline: "center" });
  }, [value]);
  const pills = [PROVIDER_ALL, ...providers];
  return (
    <div
      role="group"
      aria-label={t("picker.provider.aria", "Filter by provider")}
      className="flex shrink-0 items-center gap-2 border-b border-line px-2.5 py-2"
      data-testid="provider-row"
    >
      <div ref={stripRef} className="scrollbar-none flex min-w-0 flex-1 flex-nowrap items-center gap-1.5 overflow-x-auto" data-testid="provider-strip">
        {pills.map((p) => (
          <button key={p} type="button" onClick={() => onSelect(p)} aria-pressed={value === p} className={`${PROVIDER_PILL} ${pillState(value === p)}`} data-provider={p}>
            {p === PROVIDER_ALL ? null : <ProviderMark provider={p} />}
            {p === PROVIDER_ALL ? t("picker.tabs.all", "All") : nameOf(p)}
          </button>
        ))}
      </div>
      {trailing}
    </div>
  );
}

const SORTS = [
  // `short` is what the closed control shows, so the active sort is
  // readable without opening the menu or hovering for a tooltip.
  //
  // `aria` is the control's spoken name, and it is written out per entry
  // rather than composed from `label`. "Sort by " + label gives "Sort by
  // Name (A to Z)" — a capital on a word mid-sentence — and lowercasing
  // the label to fix that also lowercases the "A to Z" it is there to
  // announce.
  {
    id: "name-asc",
    label: msg("chat:picker.sort.nameAsc.label", "Name (A to Z)"),
    short: msg("chat:picker.sort.nameAsc.short", "A to Z"),
    aria: msg("chat:picker.sort.nameAsc.aria", "Sort by name (A to Z)"),
  },
  {
    id: "name-desc",
    label: msg("chat:picker.sort.nameDesc.label", "Name (Z to A)"),
    short: msg("chat:picker.sort.nameDesc.short", "Z to A"),
    aria: msg("chat:picker.sort.nameDesc.aria", "Sort by name (Z to A)"),
  },
  { id: "cost", label: msg("chat:picker.sort.cost.label", "Cost"), soon: true, aria: msg("chat:picker.sort.cost.aria", "Sort by cost") },
  { id: "time", label: msg("chat:picker.sort.time.label", "Time"), soon: true, aria: msg("chat:picker.sort.time.aria", "Sort by time") },
  { id: "rating", label: msg("chat:picker.sort.rating.label", "Rating"), soon: true, aria: msg("chat:picker.sort.rating.aria", "Sort by rating") },
];


/**
 * The picker is a MODAL, not a drop-up.
 *
 * ⚠️ z-[200] IS DELIBERATE. The composer takes z-[100] while maximised
 * (composer-shell.jsx), and the picker opens from inside it — anything
 * lower would put the list behind the box that launched it.
 */
/*
 * ⚠️ `items-center`, NOT `items-start` + `pt-[12vh]`. A panel asked to be
 * 90% of the viewport cannot also start 12% down it — the two fight and
 * the bottom falls off screen. Centring lets the height rule alone.
 *
 * Under 520px WIDE it becomes a bottom sheet: pinned to the bottom edge,
 * full width, no padding around it.
 */
const MODAL_WRAPPER =
  "fixed inset-0 z-[200] flex items-center justify-center p-4 max-[520px]:items-end max-[520px]:p-0";

/**
 * Selectable = servable today, and not blocked by the speed mode or the
 * privacy filter.
 *
 * ⚠️ THE PLAN IS NO LONGER CHECKED HERE, AND THAT IS THE POINT. Premium
 * models used to be dimmed and unclickable for anyone whose plan did not
 * cover them. They are now listed AND clickable for everyone; the
 * subscription is validated when a model is actually CHOSEN, and the
 * refusal explains itself above the composer instead of the row simply
 * being dead. Lock badges stay on the rows, so the catalogue still shows
 * which plan unlocks what.
 *
 * ⚠️ THE OTHER FOUR CLAUSES ARE UNTOUCHED, DELIBERATELY. `isModeBlocked`
 * is the Boost / speed-mode range and `isPrivacyBlocked` is the Privacy
 * range — both were explicitly to be preserved, and both are separate
 * predicates, which is what made removing only the plan clause safe.
 * `available` and `isAudioModelSendable` are facts about the model, not
 * about the viewer, and no subscription changes them.
 *
 * ⚠️ MODULE SCOPE, so the panel and the pill share ONE definition.
 */
function isSelectable(model, plan, access, mode, privacy) {
  return (
    model.available !== false &&
    /* A listed audio model the app cannot send to yet — speech, whose
       voice ids the backend has not published. See
       isAudioModelSendable(); the row carries its own badge saying so. */
    isAudioModelSendable(model) &&
    !isModeBlocked(model, mode) &&
    !isPrivacyBlocked(model, privacy)
  );
}

/**
 * The model picker popup: search, sort, tabs, the list and the info card.
 * ------------------------------------------------------------------
 * Lifted out of ModelPill so Council can show the SAME picker rather
 * than a second, plainer one of its own. ModelPill keeps the composer
 * pill and the single-selection store; everything inside the panel —
 * which tab is open, what is typed, how it is sorted, which row the
 * pointer is on — belongs here.
 *
 * ⚠️ MOUNTED ONLY WHILE OPEN, which is what makes that state safe to
 * own: closing the picker unmounts it, so the next open starts clean
 * without anyone having to remember to reset four things.
 *
 * `selection` is `{mode, value}`. Today only "single" is used, by
 * chat; Council's multi-select lands on top of this without the chat
 * path changing shape.
 *
 * @param {object} props
 * @param {object[]} props.catalog      models to list
 * @param {object[]} props.tabs         tab strip entries
 * @param {string} props.initialTabId   tab to open on
 * @param {string} props.plan           for lock badges + selectability
 * @param {{signedIn: boolean}} props.access
 * @param {boolean} props.signedIn      signed out locks read differently
 * @param {Set<string>} props.favs
 * @param {{mode: string, value: string|null}} props.selection
 * @param {(model: object) => void} props.onPick
 * @param {(tabId: string) => void} [props.onTabChange]
 *   Fired ONLY when the reader clicks a tab in the strip — not when the
 *   panel adopts `initialTabId`, and not when a selection happens to
 *   belong somewhere else. See the caller in ModelPill: that difference
 *   is what lets it tell an explicit switch from an incidental one.
 */
export function ModelPickerPanel({
  catalog,
  tabs,
  initialTabId,
  plan,
  access,
  signedIn,
  favs,
  selection,
  onPick,
  onClose,
  onTabChange,
  header = null,
  rowTrailing = null,
  /** Council has no favourites and shows a toggle instead of a tick. */
  showFavourite = true,
  showCheck = true,
  /**
   * Whether a chosen row is also drawn as chosen. Chat needs it — the
   * tick is the only other signal. Council carries the state in a switch
   * that is legible in BOTH positions, so the border and fill there just
   * repeat it.
   */
  highlightSelected = true,
  /** The panel's own background, so Council can sit lighter than chat. */
  surfaceClass = "bg-surface",
  /**
   * Rows that stay usable when a multi-select lineup is already FULL.
   *
   * ⚠️ THIS IS WHY COUNCIL'S JUDGE LOOKED BROKEN. At 4/4 members every
   * row that is not a member is disabled, and the judge does not have to
   * be a member — so the model named in the header as the judge was
   * drawn greyed out like the models that simply did not fit.
   *
   * Deliberately an id list rather than a `judge` prop: this panel is
   * also chat's, and "a row the cap does not apply to" is the general
   * shape of it. `isSelectable` still gates plan locks and availability,
   * so this lifts the cap and nothing else.
   */
  alwaysEnabledIds = null,
  /** Rows ordered above the current selection — Council's judge leads. */
  leadIds = null,
  /** A fixed row of column captions, pinned directly above the list. */
  listHeader = null,
  /** A bar under the list — Council's judge/lineup summary and Start. */
  footer = null,
  /** Visibility tags as icons instead of words; see ModelTags. */
  compactTags = false,
  /** False when a control inside the row (Council's switch) is the only thing that picks. */
  rowPicks = true,
}) {
  const { t } = useTranslation("chat");
  const creditsRate = useCreditsRate();
  /**
   * "single" (chat) keeps one id; "multi" (Council) keeps an array and a
   * cap. Held as one object so a caller cannot express half a mode —
   * an array with no cap, or a cap with a single id.
   */
  /**
   * Recently used, read straight from the store rather than drilled in:
   * both pickers want the same list, and it changes from the SEND path,
   * not from here.
   *
   * CAPTURED AT OPEN, like `pinnedIds` below and for the same reason —
   * a live list would reorder rows under the reader's pointer the
   * moment a request went out.
   */
  const liveRecents = useRecentModels();
  const [recents] = useState(liveRecents);
  /**
   * The active request mode. Read from the store rather than taken as a
   * prop so EVERY caller of this panel — chat's pill and Council's
   * picker — applies the rule without having to know about it.
   *
   * ⚠️ NOT CAPTURED AT OPEN, unlike `recents` and `pinnedIds`. Those are
   * frozen so rows do not reorder under the pointer; this one must stay
   * live, because the mode slider sits in the composer behind this panel
   * and a change there has to grey the rows it just invalidated.
   */
  const mode = useCatalogMode();
  const privacy = useCatalogPrivacy();

  const multi = selection?.mode === "multi";
  const picked = multi
    ? new Set(Array.isArray(selection?.value) ? selection.value : [])
    : null;
  const selected = multi ? null : (selection?.value ?? null);
  /** At the cap, rows that are not already picked stop being selectable. */
  const full = multi && typeof selection?.max === "number" && picked.size >= selection.max;
  /**
   * What sits at the top of the list — CAPTURED AT OPEN, not live.
   *
   * ⚠️ NOT `picked`. Council chooses up to four, and a live pin sends
   * each row to the top the instant its switch goes on: the row leaves
   * from under the pointer and everything below it shifts, so the next
   * model the reader was aiming at has moved by the time they get there.
   * Taken once, the order holds still for the whole visit and catches up
   * the next time the popup opens.
   *
   * A lazy initialiser is enough because both callers render this panel
   * behind `{open ? … : null}` — it mounts fresh on every open.
   */
  const [pinnedIds] = useState(
    () =>
      new Set(
        multi
          ? Array.isArray(selection?.value)
            ? selection.value
            : []
          : selection?.value
            ? [selection.value]
            : [],
      ),
  );
  /**
   * Snapshotted for the same reason as pinnedIds above: re-sorting the
   * instant the judge changes would slide every row under the cursor
   * mid-click. It catches up the next time the popup opens.
   */
  const [leadSet] = useState(() => new Set(Array.isArray(leadIds) ? leadIds : leadIds ? [leadIds] : []));
  const alwaysEnabled = useMemo(
    () => new Set(Array.isArray(alwaysEnabledIds) ? alwaysEnabledIds : alwaysEnabledIds ? [alwaysEnabledIds] : []),
    [alwaysEnabledIds],
  );

  const [activeTabId, setActiveTabId] = useState(initialTabId);
  /**
   * The tab strip, so the selected tab can be brought into view.
   *
   * The strip is one scrolling line and the eight tabs are wider than
   * it, so "which tab is active" and "which tabs you can see" came
   * apart — see the effect that uses this, and the comment on the strip
   * itself.
   */
  const stripRef = useRef(null);
  const [search, setSearch] = useState("");
  /**
   * Follow the caller's tab when the CALLER changes it.
   * ------------------------------------------------------------------
   * Council hides the tab strip and drives the kind from its own
   * Text/Image switch, so nothing inside this panel would ever move the
   * tab: switching to Image left it on "text" and an image catalogue
   * came back filtered by kind "chat" — empty.
   *
   * That used to be solved with `key={kind}` on this component, which
   * does not re-render it but DESTROYS and rebuilds it. On a phone the
   * rebuilt panel is a new element, so it replayed the sheet's slide-in
   * from off-screen: the popup vanished for ~150ms on every switch and
   * the page showed through behind it.
   *
   * ⚠️ DURING RENDER, NOT IN AN EFFECT. React re-runs this component
   * immediately and before committing, so the corrected tab is what
   * paints — an effect would commit the wrong list first and then fix
   * it, which is the flash back again, and `set-state-in-effect` is a
   * lint error in this repo besides.
   */
  const [lastInitialTabId, setLastInitialTabId] = useState(initialTabId);
  if (initialTabId !== lastInitialTabId) {
    setLastInitialTabId(initialTabId);
    setActiveTabId(initialTabId);
    // The query was written against the list that is going away.
    setSearch("");
  }
  const [sortId, setSortId] = useState("name-asc");
  /**
   * WHICH dropdown is open — `null`, `"sort"` or `"capability"` — rather
   * than one boolean per menu.
   *
   * ⚠️ THE SHAPE IS THE FIX. Two independent booleans let the sort menu
   * and the direction filter be open at once, overlapping each other,
   * because neither toggle knew about the other. Closing the sibling in
   * every handler would work until the next dropdown is added and has to
   * remember all of them; one value makes two-open-at-once impossible to
   * represent, so "only one at a time" cannot regress.
   */
  const [openMenu, setOpenMenu] = useState(null);
  /**
   * Leaving takes time, so the panel has to outlive the decision.
   * ------------------------------------------------------------------
   * Both callers render this panel behind `{open ? … : null}`, so
   * whatever they do to close it takes the element off screen in the
   * same frame — there is nothing left to animate out. `closing` keeps
   * it mounted for the length of the exit and THEN tells the caller.
   *
   * ⚠️ EVERY DISMISSAL GOES THROUGH requestClose(). The X, the backdrop,
   * Escape and (in chat) picking a model all used to reach the caller by
   * different routes; three of them bypassed this component entirely, so
   * animating only the X would have left the other three snapping shut.
   */
  const [closing, setClosing] = useState(false);
  const closingRef = useRef(false);
  const closeTimer = useRef(null);

  const requestClose = useCallback(() => {
    if (closingRef.current) return; // a second Escape must not re-arm it
    /*
      Only the bottom sheet animates. Above 520px this is a centred
      modal that never slid in, so it must not slide out — and anyone
      who asked for less movement gets the instant path too.
    */
    const isSheet =
      typeof window !== "undefined" && window.matchMedia("(max-width: 520px)").matches;
    const wantsMotion =
      typeof window !== "undefined" &&
      !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!isSheet || !wantsMotion) {
      onClose?.();
      return;
    }
    closingRef.current = true;
    setClosing(true);
    // Must match picker-sheet-down in globals.css, or it snaps at the end.
    closeTimer.current = setTimeout(() => onClose?.(), 280);
  }, [onClose]);

  // A pending close must not outlive the component.
  useEffect(() => () => clearTimeout(closeTimer.current), []);

  // Escape belongs here now: the callers used to own it and closed
  // instantly, which skipped the animation entirely.
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "Escape") requestClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [requestClose]);
  // Generation-direction filter inside the Video / Image tabs.
  const [capabilityFilter, setCapabilityFilter] = useState(DEFAULT_CAPABILITY_FILTER);
  /* Which visibility tag the list is narrowed to, or VISIBILITY_ALL. */
  const [visibilityFilter, setVisibilityFilter] = useState(VISIBILITY_ALL);
  /* Which provider the list is narrowed to, or PROVIDER_ALL (see ProviderRow). */
  const [providerFilter, setProviderFilter] = useState(PROVIDER_ALL);
  /**
   * ⚠️ A TOGGLE, NOT A TAB. Favourites used to be a tab, which made them
   * a KIND of model rather than a mark on one — picking it dropped you
   * out of Text or Image and showed favourites of every sort mixed
   * together. As a switch it narrows whatever tab you are on, which is
   * what starring a model was always for.
   */
  const [favouritesOnly, setFavouritesOnly] = useState(false);
  /**
   * The row the pointer is over, for the info card. Held as an ID rather
   * than the model object so a catalogue refresh cannot leave the card
   * showing a stale copy of an entry.
   */
  const [hoveredId, setHoveredId] = useState(null);
  /** Where the card sits, measured from the top of the panel. */
  const [cardTop, setCardTop] = useState(0);
  const panelRef = useRef(null);
  const listRef = useRef(null);
  const cardRef = useRef(null);
  /**
   * Hiding is DEFERRED, never immediate. The card sits outside the
   * panel, so travelling from a row onto it necessarily leaves the list
   * — an instant hide made the card impossible to reach, and impossible
   * to select text from. The delay is the window in which the pointer
   * can cross; entering the card cancels it.
   */
  const hideTimer = useRef(null);

  /** Open this menu, or close it if it is already the open one. */
  const toggleMenu = useCallback(
    (id) => setOpenMenu((current) => (current === id ? null : id)),
    [],
  );
  const closeMenus = useCallback(() => setOpenMenu(null), []);

  /**
   * A filter dropdown closes when the next click is not in one.
   * ------------------------------------------------------------------
   * ⚠️ THE PANEL HAD NO OUTSIDE-CLICK DISMISSAL AT ALL, which is why
   * this read as a Compare bug when it was never Compare's. Both layers
   * ABOVE this one have it — the chat pill's wrapper below, and
   * council-model-picker.jsx — so the picker itself closes on an outside
   * click while the sort, visibility and capability menus inside it
   * stayed open until you picked something or hit their trigger again.
   *
   * ⚠️ IT MATCHES ON THE WRAPPER, NOT THE DROPDOWN, AND THAT IS THE
   * WHOLE TRICK. The trigger has to count as INSIDE: closing here on
   * mousedown and letting the trigger's own onClick run would re-open
   * the menu a moment later (openMenu is null again by then), so its own
   * button would never be able to shut it. `data-filter-menu` therefore
   * sits on the element that holds the button AND the panel.
   *
   * ⚠️ ONE LISTENER FOR ALL THREE MENUS, for the same reason `openMenu`
   * is one value rather than three booleans (see above): a fourth
   * dropdown needs the attribute and nothing else. Clicking from one
   * filter straight to another still works — the click is inside a
   * wrapper so this ignores it, and the sibling closes because only one
   * menu can be open at a time.
   *
   * mousedown, like every other dismissal in this app (privacy-filter,
   * mode-pill, account-menu, sidebar, council-model-picker), so the
   * click that dismisses still lands: picking a model with a filter open
   * both closes the filter and selects the model. Nothing reflows when a
   * menu goes — they are absolutely positioned — so this cannot eat the
   * click the way a dismissal that unmounts a row would.
   *
   * The backdrop keeps its own onClick={requestClose}: a click out there
   * closes the menu and the picker together, exactly as it did before.
   */
  useEffect(() => {
    if (!openMenu) return undefined;
    const onDown = (e) => {
      const el = e.target;
      // Not `instanceof Element`: a target from another realm would fail
      // that check and dismiss a menu the reader is clicking inside.
      if (el && typeof el.closest === "function" && el.closest("[data-filter-menu]")) return;
      closeMenus();
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [openMenu, closeMenus]);

  // A pending hide must not fire into an unmounted picker.
  useEffect(() => () => clearTimeout(hideTimer.current), []);

  /**
   * The strip is the KINDS only: All · Text · Image · Video. Each
   * generation kind's directions are in the dropdown at its right.
   *
   * The star owns favourites now, and "All" is gone because searching
   * already spans the whole catalogue whatever tab is open — see `cards`
   * below, which ignores the tab entirely once there is a query. A tab
   * that only did what typing does was a fourth way to say the same
   * thing.
   */
  /*
   * Favourites are reached by the ★ toggle beside the search box, so that
   * tab stays hidden — but "All" is the only way to see every kind at
   * once without typing something into the search box first.
   */
  /* `hidden` is a direction switched off at the source — see
     VIDEO_TO_VIDEO_ENABLED in lib/ai/model-tabs.js. The tab row still
     exists (getTab and the direction set both need it); it just does not
     appear in the strip. */
  /* Offers (the promo's models, lib/billing/model-promo.js) is in the
     strip only while the catalogue has a model on promo: with the switch
     off, or none of its models listed, it would be an empty tab. */
  const offersOffered = useMemo(() => catalog.some((m) => modelPromo(m) != null), [catalog]);
  const visibleTabs = tabs.filter((t) => !t.favourite && !t.hidden && (!t.offers || offersOffered));
  /**
   * Does this picker offer an Audio tab at all?
   *
   * A BOOLEAN rather than the tab array, because the list memo below
   * depends on it: `visibleTabs` is rebuilt every render and would make
   * that memo recompute on each one. Derived from `tabs`, which is the
   * caller's own prop — Council passes none, agent chats pass only the
   * chat tabs, and both must stay audio-free.
   */
  const audioOffered = useMemo(
    () => (tabs || []).some((t) => tabKinds(t).some(isAudioKind)),
    [tabs],
  );
  const activeTab = getTab(activeTabId);
  const searching = search.trim().length > 0;

  /**
   * Keep the selected tab on screen.
   *
   * ⚠️ `inline: "center"` AND `block: "nearest"`, NOT a bare
   * scrollIntoView(). The default scrolls the BLOCK axis too, and this
   * strip lives inside a popup that is itself inside the page — a
   * vertical scroll here drags the whole conversation behind the panel.
   * "nearest" on the block axis means "already visible, leave it".
   *
   * Runs on open as well as on every switch, because opening is the
   * case that needs it: the picker opens on the tab holding the current
   * model, which for a video model is one of the tabs past the right
   * edge.
   */
  useEffect(() => {
    const el = stripRef.current?.querySelector('[data-tab-active="true"]');
    el?.scrollIntoView({ block: "nearest", inline: "center" });
  }, [activeTabId, searching]);


  /**
   * Is the tab strip in the row?
   *
   * ⚠️ IT IS WHAT PUSHES THE FILTERS RIGHT, and that makes it the right
   * question to ask about their margin. The strip is `flex-1`, so when
   * it is there the menus end up at the right end on their own; when it
   * is not — Consensus passes no tabs, and a search hides the buttons —
   * nothing pushes them and the first one has to pin itself.
   */
  const tabStrip = !searching && visibleTabs.length > 0;

  /**
   * Let a plain mouse wheel scroll the strip sideways.
   *
   * ⚠️ A VERTICAL WHEEL DOES NOT SCROLL A HORIZONTAL BOX. Trackpads
   * send a horizontal deltaX for a two-finger sideways swipe and touch
   * drags work by themselves, but a wheel mouse — the common case on
   * Windows and on any desktop without a trackpad — only ever sends
   * deltaY. Over a strip with no visible scrollbar that leaves no way
   * at all to reach the tabs past the right edge.
   *
   * Takes whichever axis moved further, so a trackpad's own horizontal
   * gesture is not doubled, and only intercepts the event when the
   * strip can actually move in that direction — otherwise it would
   * swallow the wheel at the ends of the strip and the list under the
   * pointer would stop scrolling.
   *
   * ⚠️ A NATIVE LISTENER, NOT React's `onWheel`, AND THAT IS THE WHOLE
   * REASON THIS IS AN EFFECT. React registers wheel at the root as a
   * PASSIVE listener, so preventDefault() inside onWheel does nothing
   * except log "Unable to preventDefault inside passive event
   * listener" — the strip would scroll sideways and the panel would
   * scroll vertically at the same time. `{ passive: false }` is only
   * available on a listener we attach ourselves.
   *
   * ⚠️ AND IT MUST SIT BELOW `tabStrip`, WHICH IS A `const`. Reading it
   * from an effect declared earlier in the body is a temporal-dead-zone
   * ReferenceError thrown during render — the whole picker, and the
   * page with it, rendered the error boundary instead.
   */
  useEffect(() => {
    const el = stripRef.current;
    if (!el) return undefined;
    const onWheel = (e) => {
      const max = el.scrollWidth - el.clientWidth;
      if (max <= 0) return;
      const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      if (!delta) return;
      const next = Math.min(max, Math.max(0, el.scrollLeft + delta));
      if (next === el.scrollLeft) return;
      e.preventDefault();
      el.scrollLeft = next;
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [tabStrip]);

  // The direction filters the ACTIVE tab offers, or null on a tab with
  // no directions (Text). Drives whether the menu renders at all.
  /*
    ⚠️ DERIVED, SO IT HAS TO BE MEMOISED. The options are read off the
    catalogue rather than written down, and `cards` below depends on this
    — a new array each render would rebuild the whole list every time.
  */
  /* Whether the list is empty because it is still arriving, failed to
     arrive, or arrived with nothing matching — see the empty state. */
  const catalogStatus = useCatalogStatus();

  const tabFilters = useMemo(
    () => filtersForTab(activeTab, catalog),
    [activeTab, catalog],
  );

  // How many models of this kind back each filter. Drives both the
  // disabled state in the dropdown and the async fallback below.
  const capabilityCounts = useMemo(() => {
    if (!tabFilters) return {};
    const kindModels = catalog.filter((m) => m.kind === activeTab.kind);
    const counts = {};
    for (const filter of tabFilters) {
      counts[filter.id] =
        filter.id === DEFAULT_CAPABILITY_FILTER
          ? kindModels.length
          : kindModels.filter((m) => hasCapability(m, filter.id)).length;
    }
    return counts;
  }, [activeTab.kind, catalog, tabFilters]);

  /**
   * Which visibility tags this catalogue publishes at all.
   *
   * ⚠️ THE WHOLE CATALOGUE, NOT THE ACTIVE TAB — the counts below are
   * per tab, this is not. Deriving the OPTIONS per tab too would change
   * the control's contents on every Text/Image/Video switch; a tag that
   * no model on this tab carries is better shown at 0 and disabled,
   * which is the rule the capability menu already states. Consensus
   * passes a catalogue already narrowed to one kind, so there it lists
   * exactly that kind's tags with nothing to disable.
   */
  const visibilityFilters = useMemo(() => visibilityFiltersFor(catalog), [catalog]);

  /**
   * How many models on this tab carry each visibility tag. Drives the
   * disabled state below, so the menu never offers a filter that can
   * only return an empty list — the same rule the capability menu uses.
   */
  const visibilityCounts = useMemo(() => {
    const pool = catalog.filter((m) => activeTab.all || tabHasModel(activeTab, m));
    const counts = { [VISIBILITY_ALL]: pool.length };
    for (const filter of visibilityFilters) {
      if (filter.id === VISIBILITY_ALL) continue;
      counts[filter.id] = pool.filter((m) => matchesVisibility(m, filter.id)).length;
    }
    return counts;
  }, [catalog, activeTab, visibilityFilters]);

  /**
   * ⚠️ A TAB SWITCH MUST NOT CARRY A FILTER THAT NOW MATCHES NOTHING.
   * Image models rarely carry Web; leaving the filter set after moving
   * there would show an empty panel with no hint why. Falling back to
   * "All" is what the capability filter already does.
   */
  const effectiveVisibilityFilter =
    visibilityCounts[visibilityFilter] > 0 ? visibilityFilter : VISIBILITY_ALL;

  /**
   * Is any visibility tag actually present on this tab?
   *
   * ⚠️ A TAB WITHOUT TAGS MUST NOT GAIN AN EMPTY CONTROL, which is why
   * this asks about the COUNTS and not about visibilityFilters. A
   * deployment whose image models carry no visibility at all would
   * otherwise get a menu whose every row is disabled — and in
   * Consensus, which passes no tabs, that would be the only thing left
   * in the row.
   */
  const hasVisibilityOptions = visibilityFilters.some(
    (f) => f.id !== VISIBILITY_ALL && (visibilityCounts[f.id] ?? 0) > 0,
  );

  /**
   * How many models on this tab each provider has (Auto is nobody's, and
   * stays visible under every filter). Drives which pills exist, the
   * counts in More, and the fall-back below.
   */
  const providerCounts = useMemo(() => {
    const counts = {};
    for (const m of catalog) {
      if (isAutoModel(m.id)) continue;
      if (!audioOffered && isAudioKind(m.kind)) continue;
      if (!(activeTab.all || tabHasModel(activeTab, m))) continue;
      const p = providerOf(m);
      counts[p] = (counts[p] ?? 0) + 1;
    }
    return counts;
  }, [catalog, activeTab, audioOffered]);
  const featuredProviders = FEATURED_PROVIDERS.filter((p) => providerCounts[p] > 0);
  const moreProviders = Object.keys(providerCounts)
    .filter((p) => !FEATURED_PROVIDERS.includes(p))
    .sort((a, b) => (a === PROVIDER_OTHER) - (b === PROVIDER_OTHER) || (BRAND_NAMES[a] || a).localeCompare(BRAND_NAMES[b] || b));
  const providerPills = [...featuredProviders, ...moreProviders];
  /* One provider (or none) is nothing to choose between. */
  const hasProviderOptions = providerPills.length > 1;
  /* Same rule as visibility: a tab switch never carries a provider that has nothing here. */
  const effectiveProviderFilter =
    providerFilter !== PROVIDER_ALL && hasProviderOptions && providerCounts[providerFilter] > 0 ? providerFilter : PROVIDER_ALL;

  // The catalog loads async, and switching tabs carries the filter over
  // to a list that may not back it, so a filter with no models falls
  // back to "All" rather than showing an empty panel.
  const effectiveCapabilityFilter =
    capabilityCounts[capabilityFilter] > 0 ? capabilityFilter : DEFAULT_CAPABILITY_FILTER;

  const cards = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q && activeTab.placeholder) return [];

    /**
     * id -> position in the recently-used list, or null to rank by none.
     *
     * ⚠️ OFF WHILE SEARCHING OR FILTERING. A "Recently used" group above
     * a set of search hits reads as a claim about the hits, not about
     * history — and the divider below would be drawn across a list the
     * reader has already narrowed to something else.
     */
    const recentRank =
      q || favouritesOnly || activeTab.favourite
        ? null
        : new Map(recents.map((id, i) => [id, i]));

    /**
     * The direction in play right now, whichever way it was chosen — a
     * tab with a fixed `capability` (Video) or the in-tab dropdown
     * (Image) — plus every sibling direction of that KIND, the set the
     * relevance rank asks "does it do anything else?" against. Null when
     * no direction is pinned, which is what switches ranking off.
     */
    const activeDirection =
      !q && tabFilters && effectiveCapabilityFilter !== DEFAULT_CAPABILITY_FILTER
        ? effectiveCapabilityFilter
        : null;
    /*
      The siblings come from the SAME derivation the menu was built
      from, so ranking can never rank against a direction the reader was
      never offered.
    */
    const directionIds =
      !q && activeDirection ? directionIdsForKind(activeTab.kind, catalog) : null;

    /**
     * ⚠️ AUDIO IS SHOWN ONLY WHERE THERE IS AN AUDIO TAB TO SHOW IT ON.
     * This used to be an unconditional `!isAudioKind(m.kind)`, because
     * the composer could not send to an audio model at all. It can now
     * — transcription is wired through /api/chat — so the four audio
     * deployments belong in the picker.
     *
     * But not in EVERY picker. The same panel serves Council (which
     * passes no tabs) and agent sessions (which narrow the strip to
     * chat models, see `tabs` below), and neither can use audio. Tying
     * this to the tab strip means one question decides it: if there is
     * no Audio tab, there are no audio rows, including in "All" and in
     * search results, which both span every kind.
     *
     * Speech models are listed but NOT selectable — see
     * audioUnavailableReason() and the badge it drives. Listing them
     * disabled rather than hiding them is the same choice the picker
     * already makes for plan-locked models: the catalogue is the
     * catalogue, and a reason beats an absence.
     */
    const sendable = audioOffered
      ? catalog
      : catalog.filter((m) => !isAudioKind(m.kind));

    let list;
    if (q || activeTab.all) list = sendable;
    else if (activeTab.favourite) list = sendable.filter((m) => favs.has(m.id));
    else list = sendable.filter((m) => tabHasModel(activeTab, m));

    /*
      ⚠️ THE DIRECTION ORDERS THE LIST, IT DOES NOT CUT IT DOWN. Choosing
      "Image to Video" used to filter the kind down to the models that do
      it — one row, and no sign that the tab held three more. It now
      ranks instead (capabilityRank, in the comparator below): the models
      that serve the chosen direction lead, the rest of the kind follow.
      Nothing is hidden, so the reader can still see what else is there.
    */

    if (q) list = list.filter((m) => m.label.toLowerCase().includes(q));

    // The star narrows whatever is already on screen.
    if (favouritesOnly) list = list.filter((m) => favs.has(m.id));

    /*
      ⚠️ VISIBILITY CUTS THE LIST, UNLIKE THE DIRECTION ABOVE — and the
      difference is deliberate. A direction is a preference ("show me
      image-to-video first"), so hiding the rest of the kind would lose
      the reader models they could still pick. A visibility tag is a
      requirement: someone filtering to Incognito is asking which models
      they may send a prompt to, and ranking non-Incognito ones lower
      while still offering them would answer a different question.
    */
    if (effectiveVisibilityFilter !== VISIBILITY_ALL) {
      list = list.filter((m) => matchesVisibility(m, effectiveVisibilityFilter));
    }

    /* The provider row cuts the list too — but never Auto, the entry point. */
    if (effectiveProviderFilter !== PROVIDER_ALL) {
      list = list.filter((m) => isAutoModel(m.id) || providerOf(m) === effectiveProviderFilter);
    }

    const desc = sortId === "name-desc";
    return [...list].sort((a, b) => {
      /**
       * What is already chosen leads the list. Scattered through an
       * alphabet the current lineup is the one thing the reader has to
       * hunt for, and it is the thing they are deciding against.
       *
       * Above Auto on purpose: asked for the selection at the top, a
       * selection sitting second is not that. When Auto IS the
       * selection this rule and the next agree anyway.
       */
      /* The judge leads even the lineup: it is one row, named in the
         header, and the reader is looking for it specifically. */
      const la = leadSet.has(a.id);
      const lb = leadSet.has(b.id);
      if (la !== lb) return la ? -1 : 1;

      const sa = pinnedIds.has(a.id);
      const sb = pinnedIds.has(b.id);
      if (sa !== sb) return sa ? -1 : 1;

      /**
       * Everything the user can actually run, then everything they
       * cannot. The single highest-ranking rule below the two above.
       *
       * ⚠️ tierPriority (further down) ALREADY DEMOTES PLAN-LOCKED
       * MODELS AND THAT IS NOT THE SAME THING. It says nothing about
       * `available === false`, so a model the gateway cannot serve
       * today sorted on its TIER — an unavailable model on the user's
       * own tier scored 0 and sat near the TOP, above models that work.
       * This is the same predicate the row itself greys on, so the
       * order and the greying cannot drift apart.
       *
       * ⚠️ BELOW lead AND pinned, DELIBERATELY. Those two are the
       * Consensus judge and the current selection — rows the reader is
       * looking for by name. Sending the model you already have
       * selected to the bottom of sixty rows is a worse fault than the
       * one being fixed here.
       *
       * Everything below still applies, within each of the two blocks:
       * recents, favourites, direction and tier order the runnable
       * models and then order the unrunnable ones the same way.
       */
      const ea = isSelectable(a, plan, access, mode, privacy);
      const eb = isSelectable(b, plan, access, mode, privacy);
      if (ea !== eb) return ea ? -1 : 1;

      // Auto outranks everything, favourites included: it is the default
      // and the entry point, not one model competing with the rest.
      const aa = isAutoModel(a.id);
      const ab = isAutoModel(b.id);
      if (aa !== ab) return aa ? -1 : 1;

      /**
       * Recently used, directly under Auto, most recent first.
       *
       * ⚠️ RANK, NOT A SEPARATE LIST. Ordering within the list the tab
       * has already filtered means a recent model that is not in this
       * kind — or that Consensus does not accept, or that the plan
       * locks — simply is not here to rank. A second list would have to
       * re-apply every one of those filters and stay in step with them.
       */
      /**
       * The latest models (lib/ai/latest-models.js), in that list's own
       * order (user, 2026-12-18): Auto -> Latest -> GPT -> the rest.
       * Directly under Auto and ABOVE Recently used (moved there the same
       * day, at the user's request), so the block is the same for every
       * reader; a recent model that is also on the list sits here, in its
       * list position, and recentEnd skips it. Within the runnable /
       * unrunnable split above, so a locked latest model is never offered
       * over one that works. Not flipped by the Z–A sort.
       */
      const xa = latestRank(a.id);
      const xb = latestRank(b.id);
      if (xa !== undefined || xb !== undefined) {
        if (xa === undefined) return 1;
        if (xb === undefined) return -1;
        if (xa !== xb) return xa - xb;
      }

      if (recentRank) {
        const ra = recentRank.get(a.id);
        const rb = recentRank.get(b.id);
        if (ra !== undefined || rb !== undefined) {
          if (ra === undefined) return 1;
          if (rb === undefined) return -1;
          if (ra !== rb) return ra - rb;
        }
      }

      // Favourites stay pinned: starring a model is an explicit choice
      // and should outrank the plan's own ordering.
      const fa = favs.has(a.id);
      const fb = favs.has(b.id);
      if (fa !== fb) return fa ? -1 : 1;

      /**
       * GPT models next, in either sort direction: the direction only
       * orders within this block and the one below it. Below favourites
       * (and recents, Auto, the selection) on purpose — those are the
       * user's own choices.
       */
      const ga = isGptModel(a);
      const gb = isGptModel(b);
      if (ga !== gb) return ga ? -1 : 1;

      /**
       * Then how squarely the model answers the DIRECTION that is
       * selected: a model built only for it leads, one that also does
       * another direction follows.
       *
       * ⚠️ ORDER, NOT MEMBERSHIP. A model that does both text-to-video
       * and image-to-video belongs in both lists and stays in both; all
       * that changes is where it sits. Below favourites on purpose —
       * starring a model is an explicit choice and outranks a guess at
       * relevance.
       *
       * Skipped on "All", which names no direction to be relevant to.
       */
      if (directionIds) {
        const ra = capabilityRank(a, activeDirection, directionIds);
        const rb = capabilityRank(b, activeDirection, directionIds);
        if (ra !== rb) return ra - rb;
      }

      // Then the user's own tier, then anything else they can run, then
      // what their plan does not cover.
      const pa = tierPriority(a, plan, access);
      const pb = tierPriority(b, plan, access);
      if (pa !== pb) return pa - pb;

      const cmp = a.label.localeCompare(b.label);
      return desc ? -cmp : cmp;
    });
  }, [access, activeTab, audioOffered, catalog, effectiveCapabilityFilter, favouritesOnly, favs, leadSet, mode, privacy, pinnedIds, plan, recents, search, sortId, tabFilters, effectiveVisibilityFilter, effectiveProviderFilter]);

  /**
   * The index just past the recently-used block, or 0 when there is none.
   *
   * Read off the SORTED list rather than from `recents`, so it can never
   * claim a row the filters removed. The leading run before the block is
   * whatever outranks it — lead ids, the current selection, Auto — so
   * the scan skips those and stops at the first non-recent row after the
   * block begins. 0 means no divider and no section: the empty fallback.
   */
  const recentEnd = useMemo(() => {
    if (!recents.length || search.trim() || favouritesOnly || activeTab.favourite) return 0;
    let end = 0;
    for (let i = 0; i < cards.length; i += 1) {
      // A recent model that is also a latest one sits in the latest block
      // above (see the comparator), so it is not part of this run.
      if (recents.includes(cards[i].id) && latestRank(cards[i].id) === undefined) end = i + 1;
      else if (end > 0) break;
    }
    return end;
  }, [activeTab.favourite, cards, favouritesOnly, recents, search]);

  /**
   * Where the block of models the user cannot run begins. 0 means no
   * rule is drawn — either nothing is disabled, or everything is.
   *
   * ⚠️ THE TRAILING RUN, NOT THE FIRST UNSELECTABLE ROW. The
   * comparator puts the lead ids and the current selection ABOVE the
   * enabled/disabled split on purpose, so a plan-locked Consensus
   * judge can legitimately sit at row 0. A forward `findIndex` would
   * answer 0 for that and the real boundary — twenty rows down — would
   * get no rule at all. Scanning back from the end stops at the last
   * row that IS runnable, which is the boundary by construction.
   */
  const disabledStart = useMemo(() => {
    let i = cards.length;
    while (i > 0 && !isSelectable(cards[i - 1], plan, access, mode, privacy)) i -= 1;
    return i === cards.length ? 0 : i;
  }, [access, cards, mode, privacy, plan]);




  /**
   * The All models (visibility) and type (capability) menus. They sit at
   * the right of the tab row; a TABLESS picker (Compare) has no tab row to
   * hold them, so there they join the provider row instead of taking a
   * row of their own — see menusInProviderRow.
   */
  const filterMenus = (
    <>
      {hasVisibilityOptions ? (
      <div className={`${tabStrip ? "" : "ml-auto "}shrink-0`}>
        <VisibilityFilterMenu
          filters={visibilityFilters}
          value={effectiveVisibilityFilter}
          counts={visibilityCounts}
          open={openMenu === "visibility"}
          onToggle={() => toggleMenu("visibility")}
          onSelect={(id) => {
            setVisibilityFilter(id);
            closeMenus();
          }}
        />
      </div>
      ) : null}
      {tabFilters ? (
        /* Last in the row, so it pins only when it is also
           first — a tabless panel whose models carry no
           visibility at all. */
        <div className={`${!tabStrip && !hasVisibilityOptions ? "ml-auto " : ""}shrink-0`}>
          <CapabilityFilterMenu
            filters={tabFilters}
            kind={activeTab.kind}
            value={effectiveCapabilityFilter}
            counts={capabilityCounts}
            open={openMenu === "capability"}
            onToggle={() => toggleMenu("capability")}
            onSelect={(id) => {
              setCapabilityFilter(id);
              closeMenus();
            }}
          />
        </div>
      ) : null}
    </>
  );
  /* Only where there are no tabs at all — a SEARCH hiding the tabs in
     Quick Chat does not move them. */
  const menusInProviderRow = visibleTabs.length === 0 && hasProviderOptions && Boolean(tabFilters || hasVisibilityOptions);

  const activeSort = SORTS.find((s) => s.id === sortId) || SORTS[0];

  /**
   * Falls back to the SELECTED model so the card is never blank — an
   * empty panel beside the list reads as broken, and before the pointer
   * has touched a row there is nothing else to show.
   */
  /**
   * Only what the pointer is on. No fallback to the selected model: the
   * card is meant to be absent until a row is hovered.
   */

  const hoveredModel = hoveredId ? catalog.find((m) => m.id === hoveredId) : null;

  /**
   * Line the card up with the row and reveal it.
   *
   * The offset is measured from the ROW rather than derived from its
   * index — rows are not a fixed height once their tags wrap onto a
   * second line, so an index would drift down a long list.
   */
  /** Cancel a pending hide — the pointer is still somewhere it counts. */
  function keepCard() {
    clearTimeout(hideTimer.current);
  }

  /** Leave the row or the card: hide, unless the other one takes over. */
  function scheduleHide() {
    clearTimeout(hideTimer.current);
    hideTimer.current = setTimeout(() => setHoveredId(null), HOVER_GRACE_MS);
  }

  function showCard(id, row) {
    keepCard();
    const panel = panelRef.current;
    const list = listRef.current;
    if (panel && list && row) {
      /**
       * Clamped so the card cannot hang below the panel.
       *
       * ⚠️ MEASURED WITH A FLOOR, and the floor is the point. The height
       * read here belongs to the card currently on screen — the OUTGOING
       * one — because the incoming model has not rendered yet. Going
       * from a short card to a taller one therefore clamped against a
       * height that was too small and let the new card hang past the
       * bottom edge. Reserving at least a typical card's height makes
       * that direction safe; a card taller than the floor still clamps
       * on its own measurement.
       */
      const cardHeight = Math.max(cardRef.current?.offsetHeight || 0, MIN_CARD_RESERVE);
      const maxTop = Math.max(0, panel.offsetHeight - cardHeight);

      /**
       * ⚠️ PROPORTIONAL, NOT PIXEL-FOR-PIXEL, and the geometry forces
       * it. The rows span the list's full height (~223px) while the card
       * can only travel `panel − card` (~171px), because the search box
       * and tabs occupy the top of the panel. Matching row offsets
       * one-to-one therefore pinned everything below the first row
       * against the clamp — the card stopped moving after one step.
       *
       * Mapping the row's position through the list instead spends the
       * whole travel across the whole list, so every row moves the card
       * and it still cannot leave the panel. Give the list more height
       * and this converges on exact alignment on its own.
       */
      const listBox = list.getBoundingClientRect();
      const rowBox = row.getBoundingClientRect();
      const centre = rowBox.top + rowBox.height / 2 - listBox.top;
      const ratio = listBox.height > 0 ? centre / listBox.height : 0;
      setCardTop(Math.round(Math.min(Math.max(ratio, 0), 1) * maxTop));
    }
    setHoveredId(id);
  }

  return (
        /*
          The POSITIONING moved to this wrapper so the panel and the info
          card can sit side by side; the panel below is now a plain
          column. `items-end` bottoms-aligns them, which is what keeps the
          card level with the list however tall the list gets.
        */
        <div className={MODAL_WRAPPER}>
        {/*
          ⚠️ THE BACKDROP NEEDS ITS OWN onClose. It renders inside the
          trigger's wrapper, so the callers' outside-click test —
          "is the click inside my ref?" — counts a backdrop click as
          INSIDE and would never close the picker.
        */}
        <div
          className={`fixed inset-0 bg-black/50 ${
            closing
              ? "animate-[picker-fade-out_.28s_ease-in_forwards]"
              : "motion-safe:animate-[picker-fade_.28s_ease-out]"
          }`}
          onClick={requestClose}
          role="presentation"
        />
        <div className="relative w-full max-w-[38rem] max-[38rem]:max-w-none">
        <div
          ref={panelRef}
          /*
            ⚠️ A FIXED HEIGHT, AND `dvh` NOT `vh`. Sized to its content the
            panel grew and shrank on every keystroke; a fixed height keeps
            it still while the list filters underneath. `dvh` is the
            height actually left by mobile browser chrome, which `vh` is
            not — with `vh` the bottom of the sheet sits under the URL bar.
            Below 520px of height there is nothing to spare, so it takes
            the lot; below 520px of width it is a bottom sheet and gives up
            its lower corners to the screen edge.
          */
          /*
            ⚠️ THE SLIDE IS SCOPED TO THE SHEET. Above 520px the panel is
            a centred modal that is already on screen where it belongs —
            sliding it up from the bottom edge there would be a long,
            pointless journey. `motion-safe:` leaves it out entirely for
            anyone who asked for less movement.
          */
          className={`flex h-[90dvh] w-full flex-col overflow-hidden rounded-2xl border border-line ${surfaceClass} shadow-2xl [@media(max-height:520px)]:h-dvh max-[520px]:h-[85dvh] max-[520px]:rounded-b-none max-[520px]:border-b-0 ${
            closing
              ? "animate-[picker-sheet-down_.28s_cubic-bezier(.4,0,1,1)_forwards] pointer-events-none"
              : "motion-safe:max-[520px]:animate-[picker-sheet-up_.28s_cubic-bezier(.32,.72,0,1)]"
          }`}
        >
          {/*
            Caller-owned strip above the search box. Council puts the
            chosen models, the Text/Image switch and the judge here, so
            everything about the lineup is in one surface instead of a
            bar under the composer. Chat passes nothing and renders as
            it always has.

            OUTSIDE the scrolling list on purpose: it states what is
            currently chosen, which is exactly what must stay on screen
            while the reader scrolls for the next pick.
          */}
          {/*
            ⚠️ ITS OWN BAR, NOT AN X FLOATED OVER THE CORNER. Council
            renders its own header at the top of this panel — the
            "Pick at least 2 models" warning — and an absolutely
            positioned button would sit on top of it. A bar of its own
            cannot collide with either caller's header, and it exists
            only at the sheet breakpoint, where there is no click-outside
            to dismiss with.
          */}
          <div className="hidden shrink-0 items-center justify-end px-2 pt-2 max-[520px]:flex">
            <button
              type="button"
              onClick={requestClose}
              aria-label={t("picker.close", "Close model picker")}
              className="grid h-8 w-8 place-items-center rounded-full text-muted transition hover:bg-selected hover:text-ink"
            >
              <X className="h-4.5 w-4.5" />
            </button>
          </div>

          {header ? <div className="shrink-0 border-b border-line">{header}</div> : null}

          {/* Search + sort */}
          <div className="flex items-center gap-2 border-b border-line p-2.5">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
              <input
                type="text"
                autoFocus
                placeholder={t("picker.search.placeholder", "Search models…")}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-full rounded-full border border-line bg-selected py-1.5 pl-9 pr-9 text-sm text-ink placeholder-muted outline-none focus:border-line-strong"
              />
              {searching && (
                <button
                  type="button"
                  aria-label={t("picker.search.clear", "Clear search")}
                  onClick={() => setSearch("")}
                  className="absolute right-2 top-1/2 grid h-6 w-6 -translate-y-1/2 place-items-center rounded-full text-muted transition hover:bg-surface hover:text-ink"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
            {/*
              ⚠️ HIDDEN WHERE ROWS HAVE NO STARS. Council opts out of
              favourites (showFavourite={false}), so offering to filter by
              them there is a trap: switch it on, get an empty list, and
              there is no star in reach to put anything back.
            */}
            {showFavourite ? (
            <button
              type="button"
              onClick={() => setFavouritesOnly((v) => !v)}
              aria-pressed={favouritesOnly}
              aria-label={favouritesOnly ? t("picker.favourites.showingOnly", "Showing favorites only") : t("picker.favourites.showOnly", "Show favorites only")}
              title={favouritesOnly ? t("picker.favourites.showingOnly", "Showing favorites only") : t("picker.favourites.showOnly", "Show favorites only")}
              className={`grid h-8 w-8 shrink-0 place-items-center rounded-full border transition ${
                favouritesOnly
                  ? "border-accent bg-accent/10 text-accent"
                  : "border-transparent bg-selected text-muted hover:border-line hover:text-ink"
              }`}
            >
              <Star className={`h-4 w-4 ${favouritesOnly ? "fill-accent" : ""}`} />
            </button>
            ) : null}

            {/* Trigger + panel; see VisibilityFilterMenu. */}
            <div data-filter-menu className="relative">
              <button
                type="button"
                onClick={() => toggleMenu("sort")}
                aria-haspopup="menu"
                aria-expanded={openMenu === "sort"}
                aria-label={tm(t, activeSort.aria)}
                title={tm(t, activeSort.aria)}
                className="flex h-8 shrink-0 items-center gap-1.5 rounded-full border border-transparent bg-selected px-2.5 text-muted transition hover:border-line hover:text-ink"
              >
                <ArrowDownUp className="h-4 w-4 shrink-0" />
                {activeSort.short && (
                  <span className="text-[12px] font-medium leading-none">
                    {tm(t, activeSort.short)}
                  </span>
                )}
              </button>
              {openMenu === "sort" && (
                <div className="absolute right-0 top-full z-50 mt-2 flex w-44 flex-col overflow-hidden rounded-xl border border-line bg-surface p-1 shadow-2xl">
                  {SORTS.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      disabled={s.soon}
                      onClick={() => {
                        setSortId(s.id);
                        closeMenus();
                      }}
                      className={`flex items-center justify-between rounded-lg px-3 py-1.5 text-left text-sm transition ${
                        s.soon
                          ? "cursor-not-allowed text-faint"
                          : sortId === s.id
                            ? "bg-sunken text-ink"
                            : "text-muted hover:bg-sunken/60"
                      }`}
                    >
                      {tm(t, s.label)}
                      {s.soon && <span className="text-[10px] uppercase tracking-wide">{t("picker.sort.soon", "soon")}</span>}
                      {!s.soon && sortId === s.id && <Check className="h-3.5 w-3.5" />}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/*
            ⚠️ THE ROW OUTLIVES THE TABS. The kind filter sits at its right
            end now, and searching hides the TAB BUTTONS — not the row. Tied
            to the same `!searching` the buttons use, the filter would
            vanish the moment anyone typed, which is exactly when a list is
            long enough to want narrowing.
          */}
          {(tabStrip || (!menusInProviderRow && (tabFilters || hasVisibilityOptions))) && (
            <div className="flex items-center gap-2 border-b border-line px-2.5 py-1.5">
              {/*
                ⚠️ ONE LINE THAT SCROLLS — AND THE ACTIVE TAB IS SCROLLED
                INTO VIEW, WHICH IS NOT OPTIONAL. With a tab per
                direction the eight labels measure 678px against a 586px
                strip (~367px on a phone), so the right-hand tabs sit
                off-screen behind a scrollbar `scrollbar-none` hides.
                That is tolerable for browsing — you drag to reach them —
                but NOT for opening: the picker opens on the tab holding
                the current model, and with a video model selected that
                tab is one of the ones off-screen. Without the effect
                below the panel opens looking like Text is active and
                showing video models. See stripRef.
              */}
              {tabStrip ? (
              <div
                ref={stripRef}
                className="scrollbar-none flex min-w-0 flex-1 flex-nowrap items-center gap-1.5 overflow-x-auto"
              >
                {visibleTabs.map((tab) => {
                  const isActive = tab.id === activeTabId;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => {
                        setActiveTabId(tab.id);
                        /* The ONLY explicit tab switch there is. Every
                           other way activeTabId moves is the panel
                           following its prop, which is exactly what the
                           caller must not mistake for a choice. */
                        onTabChange?.(tab.id);
                        closeMenus();
                      }}
                      aria-label={tab.favourite ? t("picker.tabs.favoriteAria", "Favorite") : undefined}
                      title={tab.favourite ? t("picker.tabs.favoriteAria", "Favorite") : undefined}
                      data-tab-active={isActive ? "true" : undefined}
                      className={`flex items-center gap-1 whitespace-nowrap rounded-full px-3 py-1.5 text-[13px] font-medium transition-colors ${
                        /* `sunken` (#09090b) is DARKER than the panel
                           (#18181b), so the selected tab read as a black
                           hole rather than a raised pill. `selected`
                           (#27272a) is the one surface token above it. */
                        isActive ? "bg-selected font-semibold text-ink" : "text-muted hover:bg-selected/50 hover:text-ink"
                      }`}
                    >
                      {tm(t, tabLabelMsg(tab))}
                    </button>
                  );
                })}
              </div>
              ) : null}

              {/*
                ⚠️ PINNED BY THE TAB STRIP, NOT BY THE CAPABILITY MENU.
                This asked `tabFilters ? "" : "ml-auto"`, on the reading
                that the capability menu would carry the pair — it does
                not, it only follows. On an image council (no tabs, but
                directions) both menus therefore sat at the LEFT edge,
                and the dropdown — which opens `right-0`, i.e. leftward —
                ran off the panel, whose `overflow-hidden` then clipped
                the labels away. Measured: elementsFromPoint on an option
                returned the backdrop, so clicking one closed the picker
                instead of filtering. The strip is what pushes these
                right, so its absence is what has to pin them.
              */}
              {filterMenus}
            </div>
          )}

          {hasProviderOptions ? (
            <ProviderRow
              providers={providerPills}
              value={effectiveProviderFilter}
              onSelect={(p) => {
                setProviderFilter(p);
                closeMenus();
              }}
              trailing={menusInProviderRow ? filterMenus : null}
            />
          ) : null}

          {listHeader ? (
            /* px-4 = the list's own p-1.5 plus a row's px-2.5, so the
               captions land over the controls instead of 4px right. */
            <div className="shrink-0 border-b border-line px-4 py-2">{listHeader}</div>
          ) : null}

          <div
            ref={listRef}
            // Leaving the list — in any direction — puts the card away.
            // The card sits OUTSIDE the panel, so there is no path from
            // the list onto it to protect.
            onMouseLeave={scheduleHide}
            /*
              ⚠️ NO FIXED LIST HEIGHT. `sm:max-h-[230px] sm:flex-none` was
              the real ceiling on desktop — the panel's own max-height
              never got a say, so raising it changed nothing. The list now
              takes whatever the panel has left; `min-h-0` is what lets a
              flex child actually scroll instead of growing past its box.
            */
            className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto p-1.5"
          >
            {!searching && activeTab.placeholder ? (
              <div className="flex flex-1 items-center justify-center px-6 py-16 text-center">
                <p className="text-sm text-muted">{tm(t, PLACEHOLDER_MESSAGE_MSG)}</p>
              </div>
            ) : cards.length === 0 ? (
              <div className="flex flex-1 flex-col items-center justify-center px-6 py-16 text-center">
                <p className="text-sm text-muted">
                  {/*
                    ⚠️ THREE DIFFERENT SITUATIONS USED TO SHARE ONE
                    SENTENCE. "No models available." was shown whether
                    the catalogue was still loading, had failed to load,
                    or had loaded fine and simply held nothing matching.
                    A gateway that could not answer therefore looked
                    identical to an empty filter — and because the
                    static fallback is a single chat model with no image
                    models, that is precisely what a failed load looks
                    like in Compare. Naming the case is what makes it
                    diagnosable from the screen.
                  */}
                  {favouritesOnly
                    ? t("picker.empty.favourites", "No favorites here yet. Tap a star to add one.")
                    : searching
                      ? t("picker.empty.search", "No models match your search.")
                      : catalogStatus === "loading"
                        ? t("picker.empty.loading", "Loading models…")
                        : catalogStatus === "error"
                          ? t("picker.empty.error", "Couldn't load the model list. Check your connection and try again.")
                          : t("picker.empty.none", "No models available.")}
                </p>
                {!favouritesOnly && !searching && catalogStatus === "error" ? (
                  <button
                    type="button"
                    onClick={() => reloadCatalog()}
                    className="mt-3 rounded-full border border-line px-4 py-1.5 text-xs font-semibold text-ink transition hover:bg-sunken"
                  >
                    {t("picker.empty.retry", "Try Again")}
                  </button>
                ) : null}
              </div>
            ) : (
              cards.map((m, rowIndex) => {
                /*
                  The rule that closes the recently-used block. Drawn
                  BETWEEN rows rather than wrapping them in a section, so
                  the list stays one scrollable run and every row keeps
                  the same keyboard and hover behaviour.
                */
                const divider =
                  recentEnd > 0 && rowIndex === recentEnd ? (
                    <div key="recent-divider" data-recent-divider className="my-1.5 border-t border-line" aria-hidden />
                  ) : null;
                /*
                  Where the runnable models end. The rows below are
                  already dimmed individually; the rule is what says the
                  dimming is a BLOCK, so a reader scrolling a sixty-row
                  list knows they have left the part they can pick from
                  rather than meeting greyed rows one at a time.

                  ⚠️ NOT DRAWN ON TOP OF THE RECENT RULE. Both are a
                  border-t on the same row when the two boundaries
                  coincide, which renders as one thick, darker line that
                  matches neither. `recentEnd` wins: it is the older
                  meaning, and the greying below carries this one anyway.
                */
                const disabledDivider =
                  disabledStart > 0 &&
                  rowIndex === disabledStart &&
                  rowIndex !== recentEnd ? (
                    <div
                      key="disabled-divider"
                      data-disabled-divider
                      className="my-1.5 border-t border-line"
                      aria-hidden
                    />
                  ) : null;
                const isPicked = multi ? picked.has(m.id) : m.id === selected;
                /**
                 * ⚠️ THE CAP DISABLES, IT DOES NOT HIDE. A model dropped
                 * out of the list at four picks would read as "no longer
                 * available" rather than "you already have four" — and
                 * the row the reader was about to click would vanish
                 * under the pointer. An already-picked row stays live so
                 * it can be un-picked.
                 */
                const selectable = isSelectable(m, plan, access, mode, privacy);
                /*
                 * ⚠️ TWO DIFFERENT REASONS A ROW CANNOT BE PICKED, AND THEY
                 * MUST NOT LOOK THE SAME. "Unavailable or plan-locked" is
                 * about the MODEL and greys the row. "You already have
                 * four" is about the LINEUP — and greying the whole row
                 * for it also greyed the judge radio living inside that
                 * row, so Consensus looked like it refused a judge once
                 * four members were chosen. The cap still refuses
                 * membership (`isEnabled` below, and the caller's own
                 * guard); it just no longer dims everything beside it.
                 */
                const cappedOut = full && !isPicked && !alwaysEnabled.has(m.id);
                const isEnabled = selectable && !cappedOut;
                const dimmed = !selectable;
                const isUnavailable = m.available === false;
                /*
                  Blocked by the SPEED MODE, which is a third reason a
                  row is dead and must not be confused with the other
                  two. "Not available" is the gateway's problem and
                  nothing the reader can do; a plan lock wants an
                  upgrade; this one is fixed by moving a slider the
                  reader already has. So it names the mode.
                */
                const modeBlocked = isModeBlocked(m, mode);
                /*
                  Blocked by the PRIVACY FILTER — a fourth reason a row
                  is dead, and like the mode it is one the reader can
                  undo from a control they already have. It must not be
                  confused with a plan lock (which wants money) or an
                  unavailable model (which wants nothing), so it names
                  the filter and the level.
                */
                const privacyBlocked = isPrivacyBlocked(m, privacy);
                /*
                  A fifth reason, and the only one the reader can do
                  NOTHING about — not with money, not with a slider.
                  The model is real and listed; what is missing is a
                  voice list the backend has not published. It says so
                  rather than borrowing "Not available", whose tooltip
                  promises "temporarily" and would be a guess.
                */
                const audioPending = audioUnavailableReason(m);
                const locked = isModelLocked(m, plan, access);
                // Signed out, a plan name is the wrong answer: no upgrade
                // unlocks this, signing in does.
                const unlockedBy = locked
                  ? signedIn
                    ? requiredPlanFor(m)
                    : SIGN_IN_LOCK
                  : null;
                const isSelected = isPicked;
                const isFav = favs.has(m.id);
                return (
                  <Fragment key={m.id}>
                  {divider}
                  {disabledDivider}
                  <div
                    role={rowPicks ? "button" : undefined}
                    /*
                     * ⚠️ `dimmed`, NOT `!isEnabled`. aria-disabled on this
                     * row PROPAGATES to the controls inside it, so marking
                     * a merely capped-out row as disabled also disabled
                     * the judge radio it contains — for assistive tech and
                     * for real clicks. The cap is enforced by the caller's
                     * own onPick guard, not by these attributes, so a
                     * capped row stays focusable and its judge stays live;
                     * only a genuinely unusable model is announced
                     * disabled. The switch carries the cap (see below).
                     */
                    /* A stable handle for this row. The label is the
                       only other way to find one, and labels are copy
                       that changes; the id is the thing the picker is
                       actually about. */
                    data-model-id={m.id}
                    tabIndex={!rowPicks || dimmed ? -1 : 0}
                    aria-disabled={dimmed}
                    onMouseEnter={(e) => showCard(m.id, e.currentTarget)}
                    // Keyboard users arrow through the list and would
                    // otherwise never see the card at all.
                    onFocus={(e) => showCard(m.id, e.currentTarget)}
                    /*
                      ⚠️ THE PANEL CLOSES ITSELF IN SINGLE MODE. Chat used
                      to close from its own `choose()`, which unmounted
                      this component in the same frame and skipped the
                      exit animation. Council picks up to four, so it
                      stays open — and `isEnabled` is checked because a
                      locked row is a no-op that must not dismiss
                      anything.
                    */
                    onClick={() => {
                      if (!rowPicks) return;
                      onPick(m);
                      if (!multi && isEnabled) requestClose();
                    }}
                    onKeyDown={(e) => {
                      if (!rowPicks) return;
                      if ((e.key === "Enter" || e.key === " ") && isEnabled) {
                        e.preventDefault();
                        onPick(m);
                        if (!multi) requestClose();
                      }
                    }}
                    className={`flex items-center gap-2.5 rounded-xl border px-2.5 py-2 transition-colors ${
                      isSelected && highlightSelected
                        /* `sunken` is the DARKEST token, so the selected
                           row used to read as a hole in the list. One step
                           lighter than the panel, with a neutral border
                           in place of the accent, marks it without
                           shouting. */
                        ? "border-line-strong bg-raised"
                        : "border-transparent"
                    } ${
                      !rowPicks ? "hover:border-[#434343]" : isEnabled ? "cursor-pointer hover:border-[#434343]" : "cursor-not-allowed"
                    } ${dimmed ? "opacity-40" : ""}`}
                  >
                    {/* Brand icon */}
                    <div className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-line bg-surface text-ink">
                      <ModelIcon model={m} />
                    </div>

                    {/*
                      ⚠️ THE NAME LINE HOLDS THE NAME. Tags used to sit
                      beside it and wrap, so a model with three of them
                      pushed its own name onto a second line and the list
                      lost its left-hand rhythm. They are right-aligned
                      now, in their own column, where every row's tags
                      start at the same place.
                    */}
                    <div className="min-w-0 flex-1">
                      <div className="flex min-w-0 items-center gap-1.5">
                        <span className="min-w-0 truncate text-[13.5px] font-semibold text-ink">
                          {m.label}
                        </span>
                        {/* The model promo's badge (lib/billing/model-promo.js): only
                            for its models, only while the switch is on. */}
                        {(() => {
                          const promo = modelPromo(m);
                          return promo ? <ModelPromoBadge percent={promo.percent} /> : null;
                        })()}
                        {showCheck && isSelected && (
                          <Check className="h-3.5 w-3.5 shrink-0 text-ink" />
                        )}
                      </div>
                      {/*
                        What the row still says under the name: what a
                        video minute costs, and what unlocks the model.

                        ⚠️ THE WHOLE LINE GOES WHEN IT WOULD BE EMPTY. The
                        provider used to live here and always filled it;
                        without it a plain text model has nothing to put
                        on this line, and an empty 11.5px strip under
                        every name is a ragged list rather than a tidy
                        one.
                      */}
                      {/* One truncated line, so a description adds at most one line to the row. */}
                      {m.description ? (
                        <div className="truncate text-[11.5px] text-muted">{m.description}</div>
                      ) : null}

                      {(() => {
                        const summary = priceSummary(m, creditsRate);
                        const price = priceWords(summary, t);
                        if (price == null && !(locked && unlockedBy)) return null;
                        /* Model promo: the live price (what is charged) stays as
                           it is; the struck "original" before it is that price
                           times the promo's multiplier. Display only. */
                        const was = price != null && summary ? promoOriginalCredits(summary.credits, modelPromo(m)) : null;
                        const lock = locked && unlockedBy && (
                          <>
                            {/* The divider belongs to the PAIR, so it
                                goes when the price does — otherwise a
                                locked video row opened with a stray
                                "|" before the badge. */}
                            {price != null ? (
                              <span aria-hidden className="shrink-0 text-line-strong">
                                |
                              </span>
                            ) : null}
                            <LockBadge plan={unlockedBy} />
                          </>
                        );
                        const priceSpan = (
                          <span className="truncate" data-model-price>
                            {price}
                          </span>
                        );
                        if (was == null) {
                          return (
                            <div className="flex min-w-0 items-center gap-1.5 text-[11.5px] text-muted">
                              {priceSpan}
                              {lock}
                            </div>
                          );
                        }
                        return (
                          <div className="flex min-w-0 items-center gap-1.5 text-[11.5px] text-muted">
                            {/*
                              The live price (what is charged) and the lock badge keep the
                              line; the struck "original" shows WHOLE before them or not at
                              all. They are one group, laid out first (order-first) in a
                              reversed, wrapping row one line tall, so a struck amount that
                              does not fit wraps to a second line, which is clipped — and
                              leaves no gap behind, as the group sits packed left on its own.
                              Shrinking the struck amount instead left "~~1…~~" slivers and
                              still trimmed the live price by a fraction of a pixel (an
                              ellipsis). DOM order stays struck first, so screen readers hear
                              "was 16 credits" before the price.
                            */}
                            <span
                              className="flex h-[1lh] min-w-0 flex-row-reverse flex-wrap content-start items-center justify-end gap-x-1 overflow-hidden"
                              data-model-price-promo
                            >
                              <PromoWasPrice credits={was} className="shrink-0 whitespace-nowrap" />
                              <span className="order-first flex min-w-0 items-center gap-1.5">
                                {priceSpan}
                                {lock}
                              </span>
                            </span>
                          </div>
                        );
                      })()}
                    </div>

                    {/*
                      Favouriting is only offered for a model the user can
                      actually use. `stopPropagation` stays regardless: the
                      row itself selects a model, and without it every star
                      click would also change the selection.
                    */}
                    {/*
                      The right-hand column: what the model IS (tags),
                      then what you can do to the row. Right-aligned so
                      tags line up down the list instead of trailing each
                      name at a different offset.
                    */}
                    <div className="flex shrink-0 items-center gap-1.5">
                      <ModelTags model={m} compact={compactTags} />
                      {isUnavailable && (
                        <TagPill
                          label={t("picker.row.unavailable.label", "Not available")}
                          title={t("picker.row.unavailable.title", "This model is temporarily unavailable.")}
                          className="border-info-line bg-info-surface text-info"
                        />
                      )}
                      {audioPending && !isUnavailable && (
                        <TagPill
                          label={audioPending.label}
                          title={audioPending.title}
                          className="border-line bg-sunken text-faint"
                        />
                      )}
                      {modeBlocked && !isUnavailable && (
                        <TagPill
                          label={t("picker.row.modeBlocked.label", "Not in {{mode}}", { mode: tm(t, MODE_LABEL_MSGS[mode]) })}
                          title={t(
                            "picker.row.modeBlocked.title",
                            "This model does not serve the {{mode}} speed mode. Switch to Default, or pick another model.",
                            { mode: tm(t, MODE_LABEL_MSGS[mode]) },
                          )}
                          className="border-line bg-sunken text-faint"
                        />
                      )}
                      {/*
                        ⚠️ AFTER the mode pill and suppressed by the same
                        `isUnavailable` guard, so a dead row never stacks
                        three explanations. A row can genuinely be both
                        mode- and privacy-blocked; showing both is right,
                        because fixing one of them still leaves the row
                        dead and a reader who saw only one would think
                        the control was broken.
                      */}
                      {privacyBlocked && !isUnavailable && (
                        <TagPill
                          label={t("picker.row.privacyBlocked.label", "Not in {{filter}} privacy", { filter: tm(t, PRIVACY_LABEL_MSGS[privacy]) })}
                          title={t(
                            "picker.row.privacyBlocked.title",
                            "This model is not tagged for the {{filter}} privacy filter. Lower the filter in the chat header, or pick another model.",
                            { filter: tm(t, PRIVACY_LABEL_MSGS[privacy]) },
                          )}
                          className="border-line bg-sunken text-faint"
                        />
                      )}
                    </div>

                    {/* Caller-owned per-row action — Council's judge mark. */}
                    {rowTrailing ? rowTrailing(m, { enabled: isEnabled }) : null}

                    {showFavourite ? (
                    <button
                      type="button"
                      disabled={!isEnabled}
                      aria-label={
                        !isEnabled
                          ? t("picker.favourites.unavailable", "This model is unavailable and can’t be added to favorites.")
                          : isFav
                            ? t("picker.favourites.remove", "Remove from favorites")
                            : t("picker.favourites.add", "Add to favorites")
                      }
                      title={!isEnabled ? t("picker.favourites.unavailable", "This model is unavailable and can’t be added to favorites.") : undefined}
                      onClick={
                        isEnabled
                          ? (e) => {
                              e.stopPropagation();
                              favouritesStore.toggle(m.id);
                            }
                          : (e) => e.stopPropagation()
                      }
                      className={`grid h-7 w-7 shrink-0 place-items-center rounded-full text-muted transition ${
                        isEnabled
                          ? "hover:bg-sunken hover:text-ink"
                          : "cursor-not-allowed"
                      }`}
                    >
                      <Star className={`h-4 w-4 ${isFav ? "fill-accent text-accent" : ""}`} />
                    </button>
                    ) : null}
                  </div>
                  </Fragment>
                );
              })
            )}
          </div>

          {footer ? (
            <div className="shrink-0 border-t border-line p-3">{footer}</div>
          ) : null}
        </div>

        {/*
          DESKTOP ONLY. The card needs ~288px beside the panel and a
          phone has none — there the panel is already full-width and
          bottom-anchored, so the card is hidden rather than stacked.
        */}
        {/*
          ABSOLUTE, and that is load-bearing: the panel is anchored to
          this container's BOTTOM (sm:bottom-full), so a card in the flex
          flow pushed the panel UP by exactly as much as the card moved
          DOWN — it looked pinned however far the pointer travelled.
          Out of the flow, only the card moves.

          Mounted only while a row is hovered, so it is absent by default
          rather than hidden — nothing to mis-measure, and no stale model
          showing when the pointer is elsewhere.
        */}
        {hoveredModel ? (
          <div
            ref={cardRef}
            style={{ top: cardTop }}
            onMouseEnter={keepCard}
            onMouseLeave={scheduleHide}
            /*
              `pl-3`, NOT `ml-3`. A margin left a 12px dead strip between
              the panel and the card: the pointer left the list, entered
              nothing, and the card vanished mid-journey. Padding puts
              that strip INSIDE this element, so the gap is part of the
              hover target and the trip across is unbroken.
            */
            className="hidden transition-[top] duration-150 ease-out sm:absolute sm:left-full sm:block sm:pl-3"
          >
            <ModelInfoCard
              model={hoveredModel}
              visibilityStyles={VISIBILITY_STYLES}
              visibilityValues={visibilityValues}
            />
          </div>
        ) : null}
        </div>
        </div>
  );
}

export function ModelPill() {
  const { t } = useTranslation("chat");
  const [selected, setSelected] = useSelectedModel();
  const fullCatalog = useModelCatalog();
  const favs = useFavourites();
  const { plan, status: planStatus } = useUserPlan();
  // The pill re-checks before committing a selection, so it needs the
  // same mode the panel greyed the row with.
  const mode = useCatalogMode();
  const privacy = useCatalogPrivacy();
  // Agent chat is text-only: agents run tools through MCP and reply in
  // text, so image and video models have nothing to do there.
  const agent = useAgentChat();
  const catalog = useMemo(
    () => (agent ? fullCatalog.filter((m) => m.kind === "chat") : fullCatalog),
    [agent, fullCatalog],
  );
  const tabs = useMemo(
    () => (agent ? MODEL_TABS.filter((t) => t.favourite || t.all || t.kind === "chat") : MODEL_TABS),
    [agent],
  );

  // Same source the composer's send gate uses, so what the picker offers
  // and what a send will actually allow can never disagree.
  const { signedIn } = useSendGate();
  const access = useMemo(() => ({ signedIn }), [signedIn]);

  const userInfo = useSelector((s) => s.auth.userInfo);
  const web3 = useSelector((s) => s.auth.web3UserInfo);
  const userApiKey = useSelector((s) => s.auth.userApiKey);

  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  /* The catalogue is server-rendered; this only re-renders it if the
     session changed under it (see loadCatalog in lib/chat/model-store.js). */
  useEffect(() => {
    loadCatalog();
  }, [userApiKey]);


  // The store reconciles the selection outside React, so it needs the
  // plan too — otherwise a downgrade leaves a locked model selected.
  useEffect(() => {
    // "ready" is the only status where `plan` came from the API. On
    // "error" the plan store reports DEFAULT_PLAN_ID, which reads as Pro
    // and would hide a Free user's only runnable model — see planKnown
    // in lib/chat/model-store.js.
    modelStore.setPlan(plan, { known: planStatus === "ready" });
  }, [plan, planStatus]);

  useEffect(() => {
    favouritesStore.setUser(userInfo?.id || userInfo?.username || web3?.address || getGuestId());
  }, [userInfo?.id, userInfo?.username, web3?.address]);

  useEffect(() => {
    function onDown(e) {
      if (ref.current && !ref.current.contains(e.target)) {
        setOpen(false);
      }
    }
    // Escape is handled inside ModelPickerPanel, which needs to animate
    // out before telling us to unmount it.
    document.addEventListener("mousedown", onDown);
    return () => {
      document.removeEventListener("mousedown", onDown);
    };
  }, []);

  /* Read here too: ModelPill is a separate component from the panel,
     and the pill is the surface the flicker was reported on. */
  const catalogStatus = useCatalogStatus();
  const current = catalog.find((m) => m.id === selected);
  /**
   * ⚠️ "STILL LOADING" IS NOT "NOTHING SELECTED". Until /api/models
   * answers there is no honest name to show: the default is Auto on a
   * paid plan and the free-tier model on Free, and committing to either
   * would just move the flicker to a smaller audience. The skeleton
   * keeps the pill's shape so the composer does not reflow when the
   * name arrives.
   *
   * "Select model" is kept for the GENUINE empty selection — a loaded
   * catalogue with nothing usable in it — which is a different state
   * and already has CatalogFailureNotice explaining it.
   */
  const pillLoading =
    !current && (catalogStatus === "idle" || catalogStatus === "loading");
  /**
   * The tab the reader last clicked, remembered across opens.
   *
   * ⚠️ IT EXISTS BECAUSE `initialTabId` IS RECOMPUTED FROM THE
   * SELECTION, AND THE PANEL FOLLOWS IT. Picking a model that belongs
   * to two tabs changed this value, so the panel jumped to whichever
   * tab comes first in MODEL_TABS — Image-Image to Text-Image,
   * Image-Video to Text-Video — and cleared the search box on the way.
   * The reader had not touched the strip.
   *
   * ⚠️ THE SYNC ITSELF STAYS, because Compare needs it: it keeps the
   * panel mounted and switches kind by changing `initialTabId`. The fix
   * is to stop THIS caller changing the prop behind the reader's back,
   * not to stop the panel listening.
   *
   * Set only from the strip's own onClick (see onTabChange), so it can
   * never record a tab the reader did not choose. Component state, so
   * it lasts the session rather than the page's lifetime.
   *
   * ⚠️ IT IS RE-DERIVED ONLY WHEN THE SELECTION CHANGED WHILE THE
   * PICKER WAS CLOSED, AND THAT CONDITION IS THE WHOLE DESIGN. Two
   * weaker rules were measured and both broke the reader's tab:
   *
   *   - Checking it on every render dragged them back the moment they
   *     clicked a tab of another kind. Browsing Image-Video while a
   *     chat model is selected is the normal case, not an error.
   *   - Checking it on every OPEN was no better: browse to Image-Image,
   *     close without picking, reopen — and they were on Text, because
   *     the selection (Auto) does not live on Image-Image.
   *
   * A selection that changes while the panel is OPEN is the reader's
   * own pick, so their tab stands. A selection that changes while it is
   * CLOSED came from somewhere else — a conversation opening on a video
   * model, a quick action — and only then is "open where the current
   * model lives" the right answer again. `lastSeenSelection` is what
   * tells the two apart; `choose` below keeps it level with a pick.
   */
  const [chosenTab, setChosenTab] = useState(null);
  const lastSeenSelection = useRef(selected);
  // While open this always equals the panel's own active tab, so the
  // prop cannot move under the reader; openPanel() below is what
  // re-derives it against the current selection.
  const selectedTab = chosenTab ?? tabForModel(current);

  function openPanel() {
    /**
     * ⚠️ NO MANUAL RESET ANY MORE. This used to clear the tab, the
     * search box, the direction filter and the hover card by hand.
     * That state now lives in ModelPickerPanel, which is mounted only
     * while the picker is open — so closing it unmounts the state and
     * reopening initialises it fresh. Same behaviour, one owner.
     *
     * ⚠️ THE TAB IS THE ONE EXCEPTION — AND ONLY WHEN THE SELECTION
     * MOVED WITHOUT THE READER. Re-deriving on every open throws away a
     * tab they browsed to and left; re-deriving never means a
     * conversation that loads a video model still opens on Text. See
     * `chosenTab` above for both measurements.
     */
    if (!open) {
      const movedElsewhere = lastSeenSelection.current !== selected;
      lastSeenSelection.current = selected;
      if (movedElsewhere) setChosenTab((prev) => tabForModel(current, prev));
    }
    setOpen((v) => !v);
  }


  function choose(model) {
    if (!isSelectable(model, plan, access, mode, privacy)) return;

    /**
     * ⚠️ THE SUBSCRIPTION IS CHECKED HERE, NOT IN THE LIST. isSelectable
     * no longer consults the plan, so a premium row is clickable for
     * everyone — and this is what stops the click from actually taking
     * effect. The selection is NOT changed.
     *
     * ⚠️ THE PICKER IS CLOSED ON PURPOSE. It is a modal at z-[200] and
     * the notice renders beside the composer, so leaving it open would
     * put the explanation underneath the thing that caused it, where no
     * one would see it.
     */
    if (isModelLocked(model, plan, access)) {
      setModelLockAlert(buildModelLockAlert({ model, signedIn, catalog }));
      setOpen(false);
      return;
    }

    /* Not selected until Mature content is on: "Not now" keeps the previous model. The panel closes itself. */
    if (isUnfilteredModel(model) && !isMatureOn()) {
      requestMatureConsent({ model, onAllowed: () => select(model) });
      return;
    }
    select(model);
  }

  function select(model) {
    /* An allowed pick answers the notice, so it comes down. */
    clearModelLockAlert();
    /* ⚠️ AND SO DOES THE CREDIT REFUSAL. It was raised against the
       model that was selected at the time; a different model has a
       different price, so leaving it up would be a refusal about a
       send nobody is making any more. Same rule as the lock above. */
    clearCreditBlock();
    /* ⚠️ KEPT LEVEL WITH THE PICK, so the next open does not read the
       reader's own choice as "the selection moved without them" and
       throw away the tab they picked it from. See chosenTab above. */
    lastSeenSelection.current = model.id;
    setSelected(model.id);
    // ⚠️ NO setOpen(false). The panel closes itself now, after its exit
    // animation has run — closing here unmounted it mid-slide.
  }

  return (
    <div className="relative shrink-0" ref={ref}>
      <button
        type="button"
        onClick={openPanel}
        className="flex items-center gap-1.5 rounded-lg px-1.5 py-1 text-sm text-ink transition-colors hover:bg-selected"
      >
        {current ? (
          <span className="grid h-4 w-4 place-items-center">
            <ModelIcon model={current} />
          </span>
        ) : (
          <Cpu className={`h-4 w-4 text-muted${pillLoading ? " opacity-40" : ""}`} />
        )}
        {pillLoading ? (
          <span
            data-model-pill-loading="true"
            aria-label={t("picker.pill.loading", "Loading models")}
            className="h-3.5 w-20 animate-pulse rounded bg-muted/25"
          />
        ) : (
          <span className="max-w-[9rem] truncate">{current?.label ?? t("picker.pill.select", "Select model")}</span>
        )}
        <ChevronDown className="h-3.5 w-3.5 text-muted" />
      </button>

      {open && (
        <ModelPickerPanel
          catalog={catalog}
          tabs={tabs}
          initialTabId={selectedTab}
          onTabChange={setChosenTab}
          plan={plan}
          access={access}
          signedIn={signedIn}
          favs={favs}
          selection={{ mode: "single", value: selected }}
          onPick={choose}
          onClose={() => setOpen(false)}
        />
      )}
    </div>
  );
}