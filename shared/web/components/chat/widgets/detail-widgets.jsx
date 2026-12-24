/**
 * Detail widgets — weather, finance, location, map, profile, document.
 *
 * One shape: a headline the eye lands on, then attributes. What differs
 * is the headline and which attributes matter.
 */

"use client";

import { useEffect, useState } from "react";
import {
  ArrowDownRight,
  ArrowUpRight,
  Cloud,
  CloudDrizzle,
  CloudFog,
  CloudLightning,
  CloudRain,
  CloudSnow,
  CloudSun,
  ExternalLink,
  FileText,
  MapPin,
  Sun,
} from "lucide-react";
import { num, safeUrl, text } from "@/lib/chat/widgets/parse";
import { fromWmoCode, iconFromCondition } from "@/lib/chat/weather-codes";
import { WidgetFrame } from "./widget-frame";
import { useTranslation } from "react-i18next";
import { AttributeGrid, RemoteImage, SafeLink, SourceLine } from "./shared";

/* ------------------------------ weather ----------------------------- */

const ICONS = {
  clear: Sun,
  partly: CloudSun,
  cloud: Cloud,
  fog: CloudFog,
  drizzle: CloudDrizzle,
  rain: CloudRain,
  snow: CloudSnow,
  storm: CloudLightning,
};

/**
 * The picture for a condition, or nothing.
 *
 * ⚠️ THREE SOURCES, IN DESCENDING ORDER OF TRUST. An `icon` key or a WMO
 * `code` comes from the weather service and IS the condition. Free text
 * is a model's prose and is only guessed at. Anything unrecognised draws
 * nothing — an icon asserts a fact, and the wrong one asserts a false
 * one, which is worse than the text alone.
 */
/**
 * ⚠️ FULL CLASS NAMES, NOT BUILT FROM `text-wx-${key}`. Tailwind scans
 * source text, so an interpolated name is never generated and the icon
 * renders colourless — the failure looks like a theme problem and is a
 * build one.
 *
 * Cloud and fog stay on --text-secondary deliberately: grey IS cloud,
 * and colouring every state would spend the exception this system is
 * making for weather on the two conditions that need it least.
 */
const ICON_COLOR = {
  clear: "text-wx-sun",
  partly: "text-wx-sun",
  rain: "text-wx-rain",
  drizzle: "text-wx-rain",
  snow: "text-wx-snow",
  storm: "text-wx-storm",
  // ⚠️ NOT `text-muted`. The cloud's grey is its own class, because
  // .text-muted is a Tailwind utility the whole app leans on — giving
  // the cloud a different grey by editing it would repaint every caption
  // and label with it.
  cloud: "text-wx-cloud",
  fog: "text-wx-cloud",
};

function ConditionIcon({ item, className = "h-4 w-4" }) {
  const key =
    item?.icon || fromWmoCode(item?.code)?.icon || iconFromCondition(item?.condition);
  const Icon = key ? ICONS[key] : null;
  if (!Icon) return null;
  return (
    <Icon
      className={`${className} shrink-0 ${ICON_COLOR[key] || "text-muted"}`}
      /**
       * ⚠️ FILLED, THOUGH LUCIDE SHIPS OUTLINES. There is no filled
       * weather set in lucide 1.25; filling the stroke set is the same
       * trick the pinned-agents star already uses, and it survives
       * because of how these particular glyphs are drawn — the cloud is
       * a closed path that becomes a solid mass, while rain, snow and
       * the sun's rays are open strokes that stay as lines beneath and
       * around it. That IS the filled weather idiom.
       *
       * The one that suffers is the storm bolt: it is stroked OVER the
       * cloud in the same colour, so only the part hanging below the
       * cloud reads. Legible, and the weakest of the eight.
       *
       * `currentColor` keeps the .text-wx-* classes in charge of the
       * colour, so the fill follows whatever the condition resolves to.
       */
      fill="currentColor"
      // Thinner, because the fill now carries the weight — at the
      // default the rays and raindrops compete with the solid body.
      strokeWidth={1.25}
      aria-hidden
    />
  );
}

/**
 * Real readings for a card that only named a place.
 *
 * ⚠️ ONLY WHEN THERE IS NOTHING TO OVERWRITE. A payload carrying its own
 * numbers is the reader's own data — the "User-provided data" case —
 * and replacing it with a live forecast would answer a question nobody
 * asked. So this fires solely when a location arrived without readings,
 * which is what the model is now told to emit for a real place.
 */
function useEnriched(data) {
  const [live, setLive] = useState(null);
  const place = typeof data?.location === "string" ? data.location.trim() : "";
  const bare = Boolean(place) && !data?.current && !Array.isArray(data?.forecast);

  useEffect(() => {
    if (!bare) return undefined;
    const controller = new AbortController();
    fetch(`/api/weather?location=${encodeURIComponent(place)}`, { signal: controller.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        if (json && !json.error) setLive(json);
      })
      .catch((err) => {
        // A place we cannot resolve is not a broken card: it keeps the
        // name the model gave and says nothing it cannot support.
        if (!controller.signal.aborted) console.error("[weather] lookup failed:", err);
      });
    return () => controller.abort();
  }, [bare, place]);

  return { data: live || data, pending: bare && !live };
}

export function WeatherWidget({ data: raw }) {
  const { t } = useTranslation("chat");
  const { data, pending } = useEnriched(raw);
  const c = data.current || {};
  const forecast = Array.isArray(data.forecast) ? data.forecast.slice(0, 7) : [];

  return (
    <WidgetFrame
      title={text(data.location || c.location, 120) || t("chat:widgets.titles.weather", "Weather")}
      subtitle={data.source ? text(data.source, 80) : undefined}
      copyText={JSON.stringify(data, null, 2)}
    >
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 px-4 pt-4">
        <span className="text-4xl font-semibold tabular-nums text-ink">
          {text(c.temp ?? c.temperature, 12) || "—"}
          <span className="text-2xl text-muted">{text(c.unit || "°", 4)}</span>
        </span>
        <span className="inline-flex items-center gap-1.5 text-sm text-muted">
          <ConditionIcon item={c} />
          {text(c.condition, 60)}
        </span>
      </div>
      {pending ? (
        <p className="px-4 pt-1 text-xs text-muted">{t("chat:widgets.weather.fetching", "Fetching the current weather…")}</p>
      ) : null}
      <AttributeGrid
        items={[
          /* ⚠️ Dropped when it only repeats the temperature. Older
             payloads carry feelsLike because the schema asked for it
             whether or not the source had one, and "Feels like 34.5"
             beside "34.5" occupies a slot without adding a fact. */
          {
            label: t("chat:widgets.weather.feelsLike", "Feels like"),
            value: String(c.feelsLike) === String(c.temp ?? c.temperature) ? undefined : c.feelsLike,
          },
          { label: t("chat:widgets.weather.humidity", "Humidity"), value: c.humidity },
          { label: t("chat:widgets.weather.wind", "Wind"), value: c.wind },
          { label: t("chat:widgets.weather.precipitation", "Precipitation"), value: c.precipitation ?? c.precip },
        ].filter((i) => i.value !== undefined)}
      />
      {forecast.length ? (
        <ul className="flex gap-2 overflow-x-auto border-t border-line px-4 py-3">
          {forecast.map((d, i) => (
            <ForecastDay key={i} day={d} />
          ))}
        </ul>
      ) : null}
    </WidgetFrame>
  );
}

/**
 * One day of the forecast.
 *
 * ⚠️ ONE READING IS PRINTED ONCE. A high and a low stacked above each
 * other say "the day ranged between these"; printing 34.5 above 34.5
 * says it in a form that cannot be true. That is what a single-reading
 * source produced when the schema asked for both and the model filled
 * the gap by repeating itself — see the weather contract in
 * app/api/chat/route.js, which now asks for `temp` in that case.
 *
 * This side of it is for the payloads already sitting in conversations,
 * which cannot be re-asked. `temp` is accepted as the plain reading, and
 * two identical values are treated as the one measurement they are.
 */
function ForecastDay({ day }) {
  const high = text(day.high, 8);
  const low = text(day.low, 8);
  const single = text(day.temp, 8);
  // A lone reading, however it arrived: an explicit `temp`, only one of
  // the pair, or a pair that is really one number twice.
  const only = single || (high && low && high === low ? high : !low ? high : "");

  return (
    <li className="min-w-[68px] shrink-0 text-center">
      <div className="text-xs text-muted">{text(day.day || day.date, 12)}</div>
      {/*
        ⚠️ FIXED HEIGHT, BECAUSE THE ICON IS OPTIONAL. ConditionIcon
        renders nothing for a condition it cannot place ("Warm and
        humid"), and an empty wrapper collapses to zero — that one column
        then rides a row higher than every other, which is exactly what
        it looked like. The slot reserves the space whether or not it is
        filled.
      */}
      <div className="mt-1 flex h-4 items-center justify-center">
        <ConditionIcon item={day} className="h-4 w-4" />
      </div>
      {only ? (
        <div className="mt-1 text-sm font-medium text-ink">{only}</div>
      ) : (
        <>
          <div className="mt-1 text-sm font-medium text-ink">{high}</div>
          <div className="text-xs text-muted">{low}</div>
        </>
      )}
      <div className="mt-0.5 truncate text-[10px] text-muted">{text(day.condition, 20)}</div>
    </li>
  );
}

/* ------------------------------ finance ----------------------------- */

/**
 * ⚠️ Direction is an arrow AND a sign, never colour alone — the same
 * rule the stats tiles follow, and the reason a red/green-only ticker
 * fails for a colourblind reader.
 */
function Change({ value, percent }) {
  const n = num(value ?? percent);
  if (n === null) return <span className="text-xs text-muted">—</span>;
  const Icon = n > 0 ? ArrowUpRight : n < 0 ? ArrowDownRight : null;
  return (
    <span className="inline-flex items-center gap-0.5 text-xs font-medium tabular-nums text-ink">
      {Icon ? <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden /> : null}
      {n > 0 ? "+" : ""}
      {n}
      {percent !== undefined && value !== undefined ? "" : "%"}
    </span>
  );
}

export function FinanceWidget({ data }) {
  const { t } = useTranslation("chat");
  const items = data.items.filter((i) => i && typeof i === "object").slice(0, 10);
  return (
    <WidgetFrame
      title={data.title ? text(data.title, 120) : t("chat:widgets.titles.markets", "Markets")}
      subtitle={data.source ? text(data.source, 80) : undefined}
      copyText={items.map((i) => `${text(i.symbol || i.name)}: ${text(i.price)}`).join("\n")}
    >
      <ul className="divide-y divide-subtle">
        {items.map((item, i) => (
          <li key={i} className="flex items-center justify-between gap-4 px-4 py-3">
            <div className="min-w-0">
              <div className="truncate text-sm font-semibold text-ink">
                {text(item.symbol || item.name, 40)}
              </div>
              {item.name && item.symbol ? (
                <div className="truncate text-xs text-muted">{text(item.name, 60)}</div>
              ) : null}
            </div>
            <div className="shrink-0 text-right">
              <div className="text-sm font-medium tabular-nums text-ink">
                {text(item.price, 24) || "—"}
              </div>
              <Change value={item.change} percent={item.changePercent} />
            </div>
          </li>
        ))}
      </ul>
    </WidgetFrame>
  );
}

/* -------------------------- location & map -------------------------- */

/**
 * No tiles are drawn. A real map needs a provider, a key and a licence,
 * none of which exist here yet — so this renders the place, not a
 * picture of it, and links out to a map the reader already trusts. A
 * fake map is worse than none: it invites belief in coordinates nothing
 * verified.
 */
/**
 * The Google Maps URL for a place, or null if it cannot be trusted.
 *
 * Shared by the footer link and every marker row, so there is one place
 * that builds the query and one `safeUrl` guard over it — the rows would
 * otherwise be a second, unguarded copy.
 */
function mapsUrl(query) {
  if (!query) return null;
  return safeUrl(
    `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`,
  );
}

function MapLink({ query, label }) {
  const { t } = useTranslation("chat");
  const url = mapsUrl(query);
  if (!url) return null;
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center gap-1.5 px-4 pb-4 text-xs font-medium text-ink hover:underline"
    >
      <ExternalLink className="h-3.5 w-3.5" aria-hidden />
      {label || t("chat:widgets.map.openInMaps", "Open in Maps")}
    </a>
  );
}

export function LocationWidget({ data }) {
  const { t } = useTranslation("chat");
  const name = text(data.name || data.address, 140);
  return (
    <WidgetFrame title={name || t("chat:widgets.titles.location", "Location")} subtitle={data.source ? text(data.source, 80) : undefined}>
      <div className="flex items-start gap-3 px-4 pt-4">
        <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-muted" aria-hidden />
        <div className="min-w-0 text-sm text-ink">
          {data.address ? <div>{text(data.address, 200)}</div> : null}
          {data.coordinates ? (
            <div className="mt-0.5 text-xs tabular-nums text-muted">
              {text(data.coordinates, 60)}
            </div>
          ) : null}
        </div>
      </div>
      <AttributeGrid
        items={[
          { label: t("chat:widgets.location.hours", "Hours"), value: data.hours },
          { label: t("chat:widgets.location.phone", "Phone"), value: data.phone },
          { label: t("chat:widgets.location.category", "Category"), value: data.category },
        ].filter((i) => i.value !== undefined)}
      />
      <MapLink query={data.address || data.name} />
    </WidgetFrame>
  );
}

/**
 * ⚠️ EVERY PLACE IS ITS OWN DESTINATION. The list used to be inert, with
 * a single "Open in Maps" beneath it resolving to `center || markers[0]`
 * — so a card offering five cities silently opened the first one. Five
 * options shown, one reachable.
 *
 * Each row is now a link to the place on that row, which is both the fix
 * and the point of the card: choosing between the places is the whole
 * reason they are listed.
 *
 * Still no tiles, no route line between the pins and no coordinates —
 * see the note on MapLink. A line joining the markers would draw an
 * itinerary the model never claimed, which is exactly the kind of
 * invented confidence that rule exists to prevent.
 */
export function MapWidget({ data }) {
  const { t } = useTranslation("chat");
  const markers = Array.isArray(data.markers) ? data.markers.slice(0, 12) : [];

  return (
    <WidgetFrame
      title={data.title ? text(data.title, 120) : t("chat:widgets.titles.places", "Places")}
      subtitle={data.source ? text(data.source, 80) : undefined}
    >
      <ul className="divide-y divide-subtle">
        {markers.map((m, i) => {
          const name = text(m.name, 120);
          const address = m.address ? text(m.address, 160) : "";
          // The address is the better query when present — a bare
          // "Mumbai" is ambiguous in a way "Mumbai, Maharashtra, India"
          // is not.
          const href = mapsUrl(m.address || m.name);
          const inner = (
            <>
              {/* A pin rather than a numbered circle: it says "place"
                  before a word is read, and the number rides inside it so
                  the row still matches the order it was given in.

                  ⚠️ BUILT FROM TWO ELEMENTS, NOT THE MapPin GLYPH. The
                  lucide pin has its own inner circle exactly where the
                  numeral has to sit, so the two collided and neither was
                  legible. A round head with a rotated square for the tail
                  gives the number the whole head to live in, and takes
                  the theme's border and accent tokens directly. */}
              <span className="relative mt-0.5 shrink-0" aria-hidden>
                <span className="grid h-6 w-6 place-items-center rounded-full border border-line bg-raised text-[10px] font-semibold tabular-nums text-muted transition-colors group-hover:border-accent group-hover:text-accent">
                  {i + 1}
                </span>
                <span className="absolute -bottom-[3px] left-1/2 h-2 w-2 -translate-x-1/2 rotate-45 border-b border-r border-line bg-raised transition-colors group-hover:border-accent" />
              </span>

              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium text-ink">{name}</span>
                {address ? (
                  <span className="block truncate text-xs text-muted">{address}</span>
                ) : null}
              </span>

              {/* ALWAYS VISIBLE, never hover-only: on a touch screen
                  there is no hover, and an affordance that only appears
                  to a mouse is no affordance at all. It brightens on
                  hover instead of appearing. */}
              {href ? (
                <ExternalLink
                  className="mt-1 h-3.5 w-3.5 shrink-0 text-faint transition-colors group-hover:text-ink"
                  aria-hidden
                />
              ) : null}
            </>
          );

          return (
            <li key={i}>
              {href ? (
                <a
                  href={href}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={t("chat:widgets.map.openPlace", "Open {{name}} in Google Maps", { name })}
                  className="group flex w-full items-start gap-3 px-4 py-3 transition-colors hover:bg-raised focus-visible:bg-raised focus-visible:outline-none"
                >
                  {inner}
                </a>
              ) : (
                // No usable query — the row still reads, it just cannot
                // be followed. Better than a link that goes nowhere.
                <span className="group flex w-full items-start gap-3 px-4 py-3">{inner}</span>
              )}
            </li>
          );
        })}
      </ul>

      {/*
        ⚠️ ONLY WITH A REAL CENTRE. `center` names the whole set, so a
        link to it means something. Falling back to `markers[0]` — which
        is what this used to do — produces a footer that presents itself
        as "the map" and opens whichever place happened to be listed
        first. That was the bug; every row links now, so nothing is lost
        by leaving it out.
      */}
      {data.center ? <MapLink query={data.center} label={t("chat:widgets.map.openArea", "Open map area")} /> : null}
    </WidgetFrame>
  );
}

/* ---------------------------- profile ------------------------------- */

export function ProfileWidget({ data }) {
  return (
    <div className="ethos-widget my-3 overflow-hidden rounded-xl border border-line bg-sunken">
      <div className="flex items-start gap-3 p-4">
        {data.avatar ? (
          <RemoteImage
            src={data.avatar}
            alt={text(data.name, 80)}
            className="h-12 w-12 shrink-0 rounded-full border border-line object-cover"
          />
        ) : null}
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-semibold text-ink">{text(data.name, 100)}</div>
          {data.title ? (
            <div className="truncate text-xs text-muted">{text(data.title, 120)}</div>
          ) : null}
          {data.bio ? (
            <p className="mt-1 line-clamp-3 text-xs leading-relaxed text-muted">
              {text(data.bio, 400)}
            </p>
          ) : null}
          {data.url ? (
            <SafeLink href={data.url} className="mt-1 inline-block text-xs font-medium text-ink">
              {text(data.url, 60)}
            </SafeLink>
          ) : null}
        </div>
      </div>
    </div>
  );
}

/* ---------------------------- document ------------------------------ */

export function DocumentWidget({ data }) {
  const { t } = useTranslation("chat");
  return (
    <div className="ethos-widget my-3 overflow-hidden rounded-xl border border-line bg-sunken">
      <SafeLink href={data.url} className="flex items-center gap-3 p-4">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg border border-line bg-raised">
          <FileText className="h-5 w-5 text-muted" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-medium text-ink">{text(data.name, 140)}</div>
          <div className="truncate text-xs text-muted">
            {[text(data.type, 24), text(data.size, 24), data.pages ? t("chat:widgets.document.pages", "{{pages}} pages", { pages: text(data.pages, 8) }) : ""]
              .filter(Boolean)
              .join(" · ")}
          </div>
          <SourceLine source={data.source} />
        </div>
      </SafeLink>
    </div>
  );
}
