/**
 * Card-list widgets — news, search, products, restaurants, hotels,
 * vehicles and a single link preview.
 *
 * All six lists are the same component with different meta lines. A
 * hotel is a title, a picture, a price and a rating; so is a product.
 * Writing them separately would only guarantee they drifted apart.
 */

"use client";

import { text } from "@/lib/chat/widgets/parse";
import { WidgetFrame } from "./widget-frame";
import { useTranslation } from "react-i18next";
import { CardList, RemoteImage, Rating, SafeLink, SourceLine } from "./shared";

function listFrame(t, data, title, meta) {
  const items = data.items.filter((i) => i && typeof i === "object");
  return (
    <WidgetFrame
      title={data.title ? text(data.title, 120) : title}
      subtitle={
        data.source
          ? text(data.source, 80)
          : t("chat:widgets.cards.resultCount", {
            count: items.length,
            defaultValue_one: "{{count}} result",
            defaultValue_other: "{{count}} results",
          })
      }
      copyText={items.map((i) => `${text(i.title || i.name)}${i.url ? ` — ${i.url}` : ""}`).join("\n")}
    >
      <CardList items={items} meta={meta} />
    </WidgetFrame>
  );
}

export function NewsWidget({ data }) {
  const { t } = useTranslation("chat");
  return listFrame(t, data, t("chat:widgets.titles.news", "News"), (i) => [text(i.source, 40), text(i.date, 40)]);
}

export function SearchWidget({ data }) {
  const { t } = useTranslation("chat");
  return listFrame(t, data, t("chat:widgets.titles.searchResults", "Search results"), (i) => [text(i.site || i.source, 60)]);
}

export function ProductsWidget({ data }) {
  const { t } = useTranslation("chat");
  return listFrame(t, data, t("chat:widgets.titles.products", "Products"), (i) => [
    i.price ? <strong key="p" className="text-ink">{text(i.price, 24)}</strong> : null,
    i.rating ? <Rating key="r" value={i.rating} count={i.reviews} /> : null,
    text(i.brand, 40),
  ]);
}

export function RestaurantsWidget({ data }) {
  const { t } = useTranslation("chat");
  return listFrame(t, data, t("chat:widgets.titles.restaurants", "Restaurants"), (i) => [
    text(i.cuisine, 40),
    text(i.priceRange, 12),
    i.rating ? <Rating key="r" value={i.rating} count={i.reviews} /> : null,
    text(i.address, 80),
  ]);
}

export function HotelsWidget({ data }) {
  const { t } = useTranslation("chat");
  return listFrame(t, data, t("chat:widgets.titles.hotels", "Hotels"), (i) => [
    i.price ? <strong key="p" className="text-ink">{text(i.price, 24)}</strong> : null,
    i.rating ? <Rating key="r" value={i.rating} count={i.reviews} /> : null,
    text(i.location, 80),
  ]);
}

export function VehiclesWidget({ data }) {
  const { t } = useTranslation("chat");
  return listFrame(t, data, t("chat:widgets.titles.vehicles", "Vehicles"), (i) => [
    i.price ? <strong key="p" className="text-ink">{text(i.price, 24)}</strong> : null,
    text(i.year, 8),
    text(i.mileage, 24),
    text(i.fuel, 24),
  ]);
}

/** A single link, previewed. */
export function LinkWidget({ data }) {
  return (
    <div className="ethos-widget my-3 overflow-hidden rounded-xl border border-line bg-sunken">
      <SafeLink href={data.url} className="flex gap-3 p-4">
        {data.image ? (
          <RemoteImage
            src={data.image}
            alt={text(data.title, 120)}
            className="h-16 w-16 shrink-0 rounded-lg border border-line object-cover"
          />
        ) : null}
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-semibold text-ink">
            {text(data.title || data.url, 140)}
          </div>
          {data.description ? (
            <p className="mt-0.5 line-clamp-2 text-xs leading-relaxed text-muted">
              {text(data.description, 300)}
            </p>
          ) : null}
          <div className="mt-1 flex items-center gap-2">
            <SourceLine source={data.site || data.url} />
          </div>
        </div>
      </SafeLink>
    </div>
  );
}
