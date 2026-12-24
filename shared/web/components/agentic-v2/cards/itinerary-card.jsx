"use client";

/**
 * A trip plan (G8, plan §3.3 `itinerary`): days → stops, the existing
 * MapWidget for the stops that have real coordinates (none → no map), a
 * budget and packing summary, and Download as DOCX / PDF. When the card
 * carries rendered files those download directly from Studio; otherwise
 * the button asks the agent to turn the plan into a document (so it shows
 * in the chat and comes back as a document card).
 */

import { CalendarDays, Download, ExternalLink, Luggage, MapPin, Wallet } from "lucide-react";
import { MapWidget } from "@/components/chat/widgets/detail-widgets";
import { budgetSummary, formatMoney, itineraryDays, itineraryDocumentMessage, itineraryMarkers, itineraryQuickActions, packingList } from "@/lib/agentic-v2/itinerary";
import { documentFiles, safeHttpUrl } from "@/lib/agentic-v2/documents";
import { DownloadButtons } from "./document-card";
import { CardSendNotice, useCardSend } from "./card-actions";
import { CARD_BUTTON, CardShell } from "./card-shell";
import { useTranslation } from "react-i18next";

const chip = CARD_BUTTON.secondary;

export function ItineraryCard({ card, download }) {
  const { t } = useTranslation("agents");
  const { canSend, trySend, notice } = useCardSend();
  const d = card.data || {};
  const days = itineraryDays(d);
  if (!days.length) return null;
  const markers = itineraryMarkers(d);
  const budget = budgetSummary(d);
  const packing = packingList(d);
  // A rendered document may ride on the card (`files`, or a nested `document`).
  const docData = documentFiles(d).length ? d : d.document && documentFiles(d.document).length ? { title: d.title, ...d.document } : null;

  return (
    <CardShell
      kind="itinerary"
      className="w-full max-w-2xl"
      icon={CalendarDays}
      title={<span data-testid="itinerary-title">{d.title || t("cards.itinerary.title", "Your trip")}</span>}
      subtitle={<span>{[d.destination, t("cards.itinerary.dayCount", { count: days.length, defaultValue_one: "{{count}} day", defaultValue_other: "{{count}} days" })].filter(Boolean).join(" · ")}</span>}
    >
      <ol className="flex flex-col gap-3" aria-label={t("cards.itinerary.days", "Days")}>
        {days.map((day) => (
          <li key={day.day} data-testid="itinerary-day">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted">
              {t("cards.itinerary.day", "Day {{n}}", { n: day.day })}
              {day.date ? <span className="font-normal normal-case tracking-normal text-faint"> · {day.date}</span> : null}
              {day.title ? <span className="font-normal normal-case tracking-normal text-faint"> · {day.title}</span> : null}
            </p>
            <ul className="mt-1 flex flex-col gap-1 border-l border-line pl-3">
              {day.stops.map((s, i) => {
                const href = safeHttpUrl(s.url);
                return (
                  <li key={i} className="flex items-start gap-2" data-testid="itinerary-stop">
                    <span className="w-12 shrink-0 pt-0.5 text-xs tabular-nums text-faint">{s.time || ""}</span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1 text-ink">
                        {s.name}
                        {href ? (
                          <a href={href} target="_blank" rel="noopener noreferrer" className="text-faint hover:text-ink" aria-label={t("cards.itinerary.openStop", "Open {{name}}", { name: s.name })}>
                            <ExternalLink className="h-3 w-3" aria-hidden />
                          </a>
                        ) : null}
                      </span>
                      {s.note ? <span className="block text-xs text-muted">{s.note}</span> : null}
                    </span>
                  </li>
                );
              })}
            </ul>
          </li>
        ))}
      </ol>

      {markers.length ? (
        <div className="mt-3" data-testid="itinerary-map">
          <MapWidget data={{ title: d.destination ? t("cards.itinerary.placesIn", "Places in {{destination}}", { destination: d.destination }) : t("cards.itinerary.places", "Places"), markers }} />
        </div>
      ) : null}

      {budget || packing.length ? (
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          {budget ? (
            <div className="rounded-xl bg-canvas px-3 py-2" data-testid="itinerary-budget">
              <p className="mb-1 inline-flex items-center gap-1.5 text-xs font-medium text-muted">
                <Wallet className="h-3.5 w-3.5" aria-hidden /> {t("cards.itinerary.budget", "Budget")}
              </p>
              <ul className="text-xs text-ink">
                {budget.items.map((it) => (
                  <li key={it.label} className="flex justify-between gap-2">
                    <span className="truncate">{it.label}</span>
                    <span className="tabular-nums">{formatMoney(it.amount, budget.currency)}</span>
                  </li>
                ))}
              </ul>
              <p className="mt-1 flex justify-between border-t border-line pt-1 text-xs font-semibold text-ink">
                <span>{t("cards.itinerary.total", "Total")}</span>
                <span className="tabular-nums" data-testid="itinerary-total">
                  {formatMoney(budget.total, budget.currency)}
                </span>
              </p>
            </div>
          ) : null}
          {packing.length ? (
            <div className="rounded-xl bg-canvas px-3 py-2" data-testid="itinerary-packing">
              <p className="mb-1 inline-flex items-center gap-1.5 text-xs font-medium text-muted">
                <Luggage className="h-3.5 w-3.5" aria-hidden /> {t("cards.itinerary.packing", "Packing")}
              </p>
              <ul className="list-disc pl-4 text-xs text-ink">
                {packing.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      ) : null}

      <div className="mt-5 flex flex-wrap items-center gap-2 sm:gap-3">
        {docData ? (
          <DownloadButtons data={docData} download={download} />
        ) : canSend ? (
          ["pdf", "docx"].map((f) => (
            <button key={f} type="button" data-format={f} className={f === "pdf" ? CARD_BUTTON.primary : chip} onClick={() => trySend(itineraryDocumentMessage(d, f))}>
              <Download className="h-3.5 w-3.5" aria-hidden /> {t("cards.itinerary.downloadAs", "Download as {{format}}", { format: f === "pdf" ? "PDF" : "DOCX" })}
            </button>
          ))
        ) : null}
        {canSend
          ? itineraryQuickActions(d).map((a) => (
              <button key={a.id} type="button" data-action={a.id} className={chip} onClick={() => trySend(a.text)}>
                <MapPin className="h-3.5 w-3.5" aria-hidden /> {a.label}
              </button>
            ))
          : null}
      </div>
      <CardSendNotice notice={notice} />
    </CardShell>
  );
}
