/**
 * Itinerary card helpers (plan §3.3 G8): `{title, destination, days:[{day,
 * date?, stops:[{time?, name, note?, url?, lat?, lng?}]}], budget?:
 * {currency, items:[{label, amount}]}, packing?:[…]}`.
 *
 * Coordinates are only what a source gave (the harness drops invented
 * ones), so the map shows only when at least one stop has a real pair.
 * Client + server safe.
 */

import { tx } from "@/lib/i18n/translate";
import { intlLocale } from "@/lib/i18n/format";

const isLat = (v) => typeof v === "number" && Number.isFinite(v) && v >= -90 && v <= 90;
const isLng = (v) => typeof v === "number" && Number.isFinite(v) && v >= -180 && v <= 180;
export const hasCoords = (stop) => isLat(stop?.lat) && isLng(stop?.lng);

export function itineraryDays(data) {
  return (Array.isArray(data?.days) ? data.days : []).slice(0, 31).map((d, i) => ({
    day: Number.isFinite(Number(d?.day)) ? Number(d.day) : i + 1,
    date: typeof d?.date === "string" ? d.date : null,
    title: typeof d?.title === "string" ? d.title : null,
    stops: (Array.isArray(d?.stops) ? d.stops : []).filter((s) => s && typeof s.name === "string" && s.name.trim()).slice(0, 30),
  }));
}

/** MapWidget markers for the stops that have coordinates (≤ 12, the widget's cap). */
export function itineraryMarkers(data) {
  const out = [];
  for (const d of itineraryDays(data)) {
    for (const s of d.stops) {
      if (!hasCoords(s)) continue;
      out.push({ name: tx("agents:lib.itinerary.markerName", "Day {{day}}: {{name}}", { day: d.day, name: s.name }), address: `${s.lat.toFixed(5)},${s.lng.toFixed(5)}` });
    }
  }
  return out.slice(0, 12);
}

/** Budget rows with numeric amounts, plus the total. */
export function budgetSummary(data) {
  const b = data?.budget;
  if (!b || !Array.isArray(b.items)) return null;
  const items = b.items
    .map((it) => ({ label: String(it?.label || "").trim(), amount: Number(it?.amount) }))
    .filter((it) => it.label && Number.isFinite(it.amount));
  if (!items.length) return null;
  const currency = typeof b.currency === "string" && /^[A-Z]{3}$/.test(b.currency) ? b.currency : null;
  return { currency, items, total: items.reduce((n, it) => n + it.amount, 0) };
}

export function formatMoney(amount, currency) {
  if (!Number.isFinite(amount)) return "";
  try {
    if (currency) return new Intl.NumberFormat(intlLocale(), { style: "currency", currency, maximumFractionDigits: 0 }).format(amount);
  } catch {
    /* unknown currency */
  }
  return `${currency ? `${currency} ` : ""}${Math.round(amount).toLocaleString(intlLocale())}`;
}

export function packingList(data) {
  return (Array.isArray(data?.packing) ? data.packing : []).map((p) => (typeof p === "string" ? p : p?.item || p?.label || "")).filter(Boolean).slice(0, 40);
}

const where = (data) => String(data?.destination || data?.title || "").trim();

/** Download as DOCX/PDF goes through the agent (G1 renderer), so it shows in history. */
export function itineraryDocumentMessage(data, format) {
  const label = format === "pdf" ? "PDF" : "Word (DOCX)";
  const w = where(data);
  return `Turn this${w ? ` ${w}` : ""} itinerary into a document I can download as ${label}.`;
}

export const itineraryQuickActions = (data) => {
  const w = where(data);
  return [
    { id: "add_day", label: tx("agents:lib.itinerary.actions.addDay", "Add a day"), text: `Add one more day to the${w ? ` ${w}` : ""} itinerary.` },
    { id: "cheaper", label: tx("agents:lib.itinerary.actions.cheaper", "Make it cheaper"), text: `Make the${w ? ` ${w}` : ""} itinerary cheaper: cheaper stays, food and transport, same number of days.` },
  ];
};
