/**
 * Pieces every widget past the first four is built from.
 * ------------------------------------------------------------------
 * Twenty-odd widgets are not twenty-odd designs. Most are one of three
 * shapes — a list of cards, a headline value with attributes, or a list
 * of rows — so those shapes live here once and each widget supplies its
 * own fields and chrome. That is what keeps a hotel card and a news card
 * looking like the same product.
 */

"use client";

import { ExternalLink } from "lucide-react";
import { safeUrl, text } from "@/lib/chat/widgets/parse";

/**
 * ⚠️ PROVENANCE. Until the backend wires real providers, the values in
 * these widgets come from the MODEL, and a card is a more confident
 * frame than a sentence — it reads as fetched. `source` is how a widget
 * says where its numbers came from; when a provider fills it in the line
 * becomes a real attribution, and until then its absence is at least not
 * a false claim.
 */
export function SourceLine({ source }) {
  if (!source) return null;
  return <span className="truncate text-xs text-muted">{text(source, 80)}</span>;
}

/** A model-supplied link, or plain text when the URL is not safe. */
export function SafeLink({ href, children, className = "" }) {
  const url = safeUrl(href);
  if (!url) return <span className={className}>{children}</span>;
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      className={`hover:underline ${className}`}
    >
      {children}
    </a>
  );
}

/**
 * A remote image from model output.
 *
 * `referrerPolicy="no-referrer"` so a made-up host cannot learn which
 * conversation loaded it, and a failed load collapses rather than
 * leaving a broken-image glyph in the card.
 */
export function RemoteImage({ src, alt, className }) {
  const url = safeUrl(src);
  if (!url) return null;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={url}
      alt={text(alt, 120)}
      loading="lazy"
      referrerPolicy="no-referrer"
      className={className}
      onError={(e) => {
        e.currentTarget.style.display = "none";
      }}
    />
  );
}

/** label / value pairs — the body of every "detail" widget. */
export function AttributeGrid({ items }) {
  const rows = (items || []).filter((i) => i && (i.label || i.value)).slice(0, 12);
  if (rows.length === 0) return null;
  return (
    <dl className="grid grid-cols-[repeat(auto-fit,minmax(140px,1fr))] gap-x-6 gap-y-3 px-4 py-4">
      {rows.map((item, i) => (
        <div key={i} className="min-w-0">
          <dt className="truncate text-xs text-muted">{text(item.label, 60)}</dt>
          <dd className="mt-0.5 truncate text-sm font-medium text-ink">
            {text(item.value, 80) || "—"}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * The card list behind News, Search, Products, Restaurants, Hotels and
 * Vehicles. They differ only in which fields they show, so they pass
 * `meta` rather than each re-implementing a card.
 */
export function CardList({ items, meta }) {
  return (
    <ul className="divide-y divide-subtle">
      {items.slice(0, 12).map((item, i) => {
        const title = text(item.title || item.name, 140);
        const url = safeUrl(item.url);
        return (
          <li key={i} className="flex gap-3 px-4 py-3">
            {item.image ? (
              <RemoteImage
                src={item.image}
                alt={title}
                className="h-14 w-14 shrink-0 rounded-lg border border-line object-cover"
              />
            ) : null}
            <div className="min-w-0 flex-1">
              <div className="flex items-start gap-1.5">
                <SafeLink href={item.url} className="min-w-0 text-sm font-semibold text-ink">
                  <span className="line-clamp-2">{title}</span>
                </SafeLink>
                {url ? (
                  <ExternalLink className="mt-0.5 h-3 w-3 shrink-0 text-muted" aria-hidden />
                ) : null}
              </div>
              {item.description ? (
                <p className="mt-0.5 line-clamp-2 text-xs leading-relaxed text-muted">
                  {text(item.description, 300)}
                </p>
              ) : null}
              <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted">
                {meta(item).map((bit, b) =>
                  bit ? (
                    <span key={b} className="truncate">
                      {bit}
                    </span>
                  ) : null,
                )}
              </div>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * A rating as stars AND a number.
 *
 * Never the stars alone: a glyph count is hard to read at a glance and
 * impossible to read at all for a screen reader, so the figure carries
 * the meaning and the stars decorate it.
 */
export function Rating({ value, count }) {
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  const rounded = Math.round(n * 10) / 10;
  return (
    <span className="whitespace-nowrap">
      <span aria-hidden>{"★".repeat(Math.max(0, Math.min(5, Math.round(n))))}</span>{" "}
      {rounded}
      {count ? ` (${text(count, 12)})` : ""}
    </span>
  );
}
