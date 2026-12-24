/**
 * The detail card beside the model picker.
 * ------------------------------------------------------------------
 * Shows whichever model the pointer is over, falling back to the
 * selected one so the panel is never blank.
 *
 * The description is the gateway's (`model_info.description`); a model
 * without one simply omits the slot, never a placeholder of our own.
 *
 * DESKTOP ONLY. It needs ~300px beside the panel, which a phone does not
 * have; the caller hides it below `sm`.
 */

"use client";

import { ModelIcon } from "./model-icon";
import { HoverTooltip } from "./hover-tooltip";
import { visibilityDescriptionMsg, visibilityLabelMsg } from "@/lib/ai/model-visibility";
import { useTranslation } from "react-i18next";
import { tm } from "@/lib/i18n/msg";
// One ratio parser for the app: the composer's menus and this card
// must name a shape the same way (see lib/ai/generation-options.js).
import { ratioOf } from "@/lib/ai/generation-options";
import { formatCreditAmount } from "@/lib/agentic-v2/money";
import { useCreditsRate } from "@/lib/billing/usage-store";
import { priceSummary, tokenRates, videoSecondRows } from "@/lib/chat/model-price-summary";
import { modelPromo, promoOriginalCredits } from "@/lib/billing/model-promo";
import { PromoWasPrice } from "./model-promo-price";

/**
 * Cost rows in credits; none for a price or rate that is unknown.
 * Model promo (lib/billing/model-promo.js): each row of a promo model
 * also gets the struck "original" (live price × multiplier) before the
 * live price, which is still what is charged. Display only.
 */
function costFacts(model, rate, t) {
  const promo = modelPromo(model);
  if (model.kind === "image") {
    const summary = priceSummary(model, rate);
    if (!summary) return [];
    const price = formatCreditAmount(summary.credits);
    const value = summary.from ? t("chat:modelInfo.costFrom", "from {{price}}", { price }) : price;
    return [
      <Fact
        key="cost-image"
        label={t("chat:modelInfo.costPerImage", "Cost / image")}
        value={value}
        was={promoOriginalCredits(summary.credits, promo)}
      />,
    ];
  }
  if (model.kind === "video") {
    return videoSecondRows(model, rate).map(({ resolution, credits }) => (
      <Fact
        key={`cost-${resolution || "flat"}`}
        label={
          resolution
            ? t("chat:modelInfo.costPerSecondAt", "Cost / sec at {{resolution}}", { resolution })
            : t("chat:modelInfo.costPerSecond", "Cost / second")
        }
        value={formatCreditAmount(credits)}
        was={promoOriginalCredits(credits, promo)}
      />
    ));
  }
  const tokens = tokenRates(model, rate);
  return [
    <Fact key="cost-in" label={t("chat:modelInfo.inputCost", "Input / 1M tokens")} value={formatCreditAmount(tokens.input)} />,
    <Fact key="cost-out" label={t("chat:modelInfo.outputCost", "Output / 1M tokens")} value={formatCreditAmount(tokens.output)} />,
  ].filter((node) => node.props.value);
}

function describeSizes(values) {
  const parsed = (Array.isArray(values) ? values : [])
    .map((v) => String(v).toLowerCase().split("x").map(Number))
    .filter(([w, h]) => Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0);
  if (parsed.length === 0) return null;

  // Sharpest by pixel count, which is what "up to" means to a reader.
  const best = parsed.reduce((a, b) => (a[0] * a[1] >= b[0] * b[1] ? a : b));

  // Insertion-ordered so the ratios read in the order the model lists
  // them — its own preferred shape first.
  const ratios = [...new Set(parsed.map(([w, h]) => ratioOf(w, h)))];

  return {
    max: `${best[0]}\u00d7${best[1]}`,
    ratios,
    all: parsed.map(([w, h]) => `${w}\u00d7${h}`).join(" · "),
    count: parsed.length,
  };
}

/** "1024x1024" -> "1024x1024"; a list -> "1024x1024 · 1536x1024". */
function joinList(values, limit = 3) {
  const list = (Array.isArray(values) ? values : []).map((v) => String(v).trim()).filter(Boolean);
  if (list.length === 0) return null;
  const shown = list.slice(0, limit).join(" · ");
  return list.length > limit ? `${shown} +${list.length - limit}` : shown;
}

/**
 * ["4","8","12"] -> "4 · 8 · 12s"; a run of sixteen -> "5–20s".
 *
 * ⚠️ A PLAIN LIST IS UNREADABLE HERE. Some models offer every second
 * from 5 to 20, which truncated rendered as "5 · 6 · 7 · 8 +12s" — where
 * "+12" means twelve MORE VALUES but reads as twelve seconds. A
 * consecutive run is a range, and saying so is both shorter and true.
 */
function formatDurations(values) {
  const list = (Array.isArray(values) ? values : []).map(Number).filter(Number.isFinite);
  if (list.length === 0) return null;
  if (list.length === 1) return `${list[0]}s`;

  const sorted = [...list].sort((a, b) => a - b);
  const min = sorted[0];
  const max = sorted[sorted.length - 1];
  const isRun = sorted.every((n, i) => i === 0 || n === sorted[i - 1] + 1);
  if (isRun && sorted.length > 3) return `${min}–${max}s`;

  const joined = joinList(sorted, 4);
  return joined ? `${joined}s` : null;
}

/** "text-to-image" -> "Text to image". */
function formatCapabilities(values) {
  const pretty = (Array.isArray(values) ? values : []).map((v) =>
    String(v).replace(/[-_]/g, " ").replace(/^\w/, (c) => c.toUpperCase()),
  );
  return joinList(pretty, 2);
}

/**
 * The size row: how sharp, and what shapes.
 *
 * The full list stays one hover away, so nothing the API published is
 * actually lost — it is just not the headline.
 */
function SizeFact({ sizes }) {
  const { t } = useTranslation("chat");
  const info = describeSizes(sizes);
  if (!info) return null;

  const row = (
    <div className="flex w-full flex-col gap-1">
      <div className="flex items-baseline justify-between gap-3">
        <span className="shrink-0 text-[11px] text-muted">{t("modelInfo.size", "Size")}</span>
        <span className="min-w-0 truncate text-right text-[11px] font-medium tabular-nums text-ink">
          {info.count > 1 ? t("modelInfo.upTo", "Up to {{max}}", { max: info.max }) : info.max}
        </span>
      </div>
      {info.ratios.length > 0 ? (
        <div className="flex flex-wrap justify-end gap-1">
          {info.ratios.map((r) => (
            <span
              key={r}
              className="rounded border border-line bg-surface px-1.5 py-px text-[10px] leading-relaxed tabular-nums text-muted"
            >
              {r}
            </span>
          ))}
        </div>
      ) : null}
    </div>
  );

  // Only worth a tooltip when there is more to see than the headline.
  return info.count > 1 ? (
    <HoverTooltip content={t("modelInfo.sizes", "Sizes: {{sizes}}", { sizes: info.all })} className="w-full">
      {row}
    </HoverTooltip>
  ) : (
    row
  );
}

/**
 * One fact. Rendered ONLY when there is a value — the gateway publishes
 * a per-image cost for 9 of 17 image models and a per-second cost for 12
 * of 21 video models, and an empty row reads as a broken card rather
 * than as missing upstream data.
 */
/** `was`: the model promo's struck "original" in credits, shown before the value (cost rows only). */
function Fact({ label, value, was = null }) {
  if (!value) return null;
  return (
    <div className="flex items-baseline justify-between gap-3">
      <span className="shrink-0 text-[11px] text-muted">{label}</span>
      <span className="min-w-0 truncate text-right text-[11px] font-medium text-ink" title={value}>
        {was != null ? <PromoWasPrice credits={was} /> : null}
        {value}
      </span>
    </div>
  );
}

function Chip({ children, style }) {
  return (
    <span
      className="inline-flex shrink-0 items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold leading-none whitespace-nowrap"
      style={style}
    >
      {children}
    </span>
  );
}

const NEUTRAL = { color: "#475569", backgroundColor: "#E2E8F0", borderColor: "#CBD5E1" };

export function ModelInfoCard({ model, visibilityStyles, visibilityValues }) {
  const { t } = useTranslation("chat");
  const creditsRate = useCreditsRate();
  if (!model) return null;

  const tags = visibilityValues(model);

  const isVideo = model.kind === "video";
  const isMedia = isVideo || model.kind === "image";

  /**
   * Built from the catalogue as published — sizes, durations and
   * capabilities already reach the client for the composer's dropdowns,
   * so nothing here is a second source of truth for them.
   */
  const facts = isMedia
    ? [
        <SizeFact key="size" sizes={model.sizes} />,
        isVideo ? (
          <Fact key="dur" label={t("modelInfo.duration", "Duration")} value={formatDurations(model.durations)} />
        ) : null,
        <Fact key="cap" label={t("modelInfo.capabilities", "Capabilities")} value={formatCapabilities(model.capabilities)} />,
        ...costFacts(model, creditsRate, t),
        <Fact key="tier" label={t("modelInfo.plan", "Plan")} value={model.subscriptionTier || null} />,
      ].filter((node) => node && (node.type !== Fact || node.props.value))
    : costFacts(model, creditsRate, t);

  return (
    <aside
      /**
       * A FIXED MINIMUM HEIGHT, so every card is the same size whatever
       * the model carries. Two reasons: the card stops resizing as the
       * pointer moves down the list, and — because the picker positions
       * it by measuring the card currently on screen — a uniform height
       * makes that measurement exact instead of one hover behind.
       */
      className="flex w-72 min-h-[168px] shrink-0 flex-col self-start rounded-2xl border border-line bg-raised p-3.5"
      aria-label={t("modelInfo.about", "About {{model}}", { model: model.label })}
    >
      {/*
        ⚠️ `items-center`. Top-aligned, a one-line name sat against the top
        edge of a 40px icon and read as knocked upwards out of line with it.
        Centring holds the two together; the name still wraps, and a wrapped
        name centres against the icon as a block.
      */}
      <div className="flex items-center gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-line bg-surface">
          <ModelIcon model={model} size="h-5 w-5" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-sm font-semibold break-words text-ink">{model.label}</div>
        </div>
      </div>

      {/*
        VISIBILITY ONLY. Vision and Tools used to sit here too; they say
        what the model can do, which the capability rows below now cover
        for media models and which nothing was asking of a chat model.
        The fields stay in the data — the composer's attach button reads
        `model.vision` — this is a display change alone.
      */}
      {tags.length > 0 && (
        <div className="mt-2.5 flex flex-wrap gap-1">
          {tags.map((value) => (
            <HoverTooltip
              key={value}
              content={visibilityDescriptionMsg(value) ? tm(t, visibilityDescriptionMsg(value)) : null}
            >
              <Chip style={visibilityStyles[value.toLowerCase()] || NEUTRAL}>{tm(t, visibilityLabelMsg(value))}</Chip>
            </HoverTooltip>
          ))}
        </div>
      )}

      {model.description ? (
        <p className="mt-3 text-xs leading-relaxed text-muted">{model.description}</p>
      ) : null}

      {/* A text model's strip is its token prices alone, so it goes when neither is known. */}
      {facts.length > 0 && (
        <div className="mt-3 flex flex-col gap-1.5 border-t border-line pt-2.5">
          {facts}
        </div>
      )}
    </aside>
  );
}
