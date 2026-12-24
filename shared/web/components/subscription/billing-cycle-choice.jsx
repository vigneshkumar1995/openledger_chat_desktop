/**
 * Monthly or yearly, chosen INSIDE checkout, with both prices on screen.
 * ------------------------------------------------------------------
 * ⚠️ THIS IS NOT A SECOND COPY OF BillingIntervalToggle, AND IT IS NOT
 * MEANT TO BECOME ONE. That control is a segmented pill above the plans
 * grid: it re-prices nine cards at once, so it can only name the period
 * and a headline saving. This one sits in front of a single purchase
 * that is about to be charged, so it states the actual figures for THAT
 * plan — both prices, what renewal means, and what the annual rate works
 * out to per month. A reader deciding whether to commit to a year
 * should not have to close the popup to find out what the alternative
 * costs.
 *
 * Two controls for one value is a real cost, and it is paid deliberately:
 * the grid's pill sets the default this opens on, and this can override
 * it without losing the reader's place.
 *
 * ⚠️ EVERY NUMBER HERE COMES FROM GET /subscriptions/plans. Nothing is
 * computed from a literal and nothing is hardcoded — the live figures
 * have already moved between consecutive days (Enterprise yearly went
 * 2149.20 -> 2149.00), and the discount is a field, not arithmetic we
 * should be reproducing. The ONE derived value is the per-month
 * equivalent of the annual price, which is division by twelve and has
 * no field of its own.
 */

"use client";

import {
  BILLING_MONTHLY,
  BILLING_YEARLY,
  INTERVAL_LABELS,
} from "@/lib/billing/billing-interval";
import { useTranslation } from "react-i18next";
import { msg, tm } from "@/lib/i18n/msg";
import { firstMonthOffer } from "@/lib/billing/first-month-offer";

/** What renewal actually means, said plainly, per period. */
const RENEWAL_NOTE = {
  [BILLING_MONTHLY]: msg("account:billing.cycle.renewsMonthly", "Renews every month until cancelled"),
  [BILLING_YEARLY]: msg("account:billing.cycle.renewsYearly", "Renews every 12 months until cancelled"),
};

/** The unit shown after the price on each row. */
const RATE_SUFFIX = {
  [BILLING_MONTHLY]: msg("account:billing.cycle.perMo", "/mo"),
  [BILLING_YEARLY]: msg("account:billing.cycle.perYr", "/yr"),
};

/**
 * "$432" -> "$36/mo", the annual rate expressed monthly.
 *
 * ⚠️ PARSED FROM THE DISPLAY STRING BECAUSE THAT IS WHAT THE ENTRY
 * CARRIES. plan-pricing.js formats `price_usd` into a string on the way
 * in and keeps no number, so this reads the string back rather than
 * reaching past the adapter for the raw payload. Anything it cannot
 * parse returns null and the line is simply not drawn — a wrong
 * second price beside a real one is worse than one price.
 *
 * Kept to whole cents, and trailing zeroes dropped, so $432 reads "$36"
 * rather than "$36.00" while $430 still reads "$35.83".
 */
export function monthlyEquivalent(yearlyPrice) {
  const n = Number(String(yearlyPrice ?? "").replace(/[^0-9.]/g, ""));
  if (!Number.isFinite(n) || n <= 0) return null;
  const per = n / 12;
  const rounded = Math.round(per * 100) / 100;
  return `$${Number.isInteger(rounded) ? rounded : rounded.toFixed(2)}`;
}

/**
 * @param {object} props
 * @param {string} props.value       the selected interval
 * @param {(next: string) => void} props.onChange
 * @param {object} props.prices      { month: entry, year: entry } for ONE
 *   tier — see lib/billing/plan-pricing.js. A missing entry hides that
 *   row rather than drawing one with no price.
 * @param {boolean} [props.locked] - "Switch to Yearly/Monthly": the
 *   other period is the plan the reader already has, so only `value` is
 *   shown, as a read-only card. It still states the saving, the renewal
 *   and the per-month figure, which the popup's header does not.
 */
export function BillingCycleChoice({ tier = null, value, onChange, prices, locked = false }) {
  const { t } = useTranslation("account");
  if (locked) {
    const entry = prices?.[value];
    if (!entry?.price) return null;
    return (
      <div className="space-y-2" data-billing-cycle data-billing-cycle-locked>
        <span className="text-[10px] font-bold uppercase tracking-wider text-muted">
          {t("billing.cycle.title", "Billing")}
        </span>
        <div
          className="flex w-full items-start gap-3 rounded-2xl border border-accent bg-accent/5 px-4 py-3 text-left"
          data-billing-cycle-option={value}
        >
          <CycleDetails t={t} tier={tier} interval={value} entry={entry} />
        </div>
      </div>
    );
  }
  const rows = [BILLING_MONTHLY, BILLING_YEARLY].filter((i) => prices?.[i]?.price);
  /* One period on offer is not a choice. Rendering a radiogroup with a
     single option would invite a reader to pick something they are
     already getting. */
  if (rows.length < 2) return null;

  return (
    <div className="space-y-2" data-billing-cycle>
      <span className="text-[10px] font-bold uppercase tracking-wider text-muted">
        {t("billing.cycle.title", "Billing")}
      </span>

      <div role="radiogroup" aria-label={t("billing.period.aria", "Billing period")} className="space-y-2">
        {rows.map((interval) => {
          const entry = prices[interval];
          const selected = interval === value;
          return (
            <button
              key={interval}
              type="button"
              role="radio"
              aria-checked={selected}
              data-billing-cycle-option={interval}
              onClick={() => onChange(interval)}
              className={`flex w-full items-start gap-3 rounded-2xl border px-4 py-3 text-left transition ${
                selected
                  ? "border-accent bg-accent/5"
                  : "border-line bg-sunken hover:border-line-strong"
              }`}
            >
              {/* Drawn rather than a native <input>: the row is the
                  control, and a real radio inside a button is a nested
                  interactive element. `role="radio"` above carries the
                  semantics this picture only illustrates. */}
              <span
                aria-hidden
                className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border-2 transition ${
                  selected ? "border-accent" : "border-line-strong"
                }`}
              >
                {selected && <span className="h-2 w-2 rounded-full bg-accent" />}
              </span>

              <CycleDetails t={t} tier={tier} interval={interval} entry={entry} />
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** One period's name, saving, renewal note and price: the radio rows and the locked card show the same. */
function CycleDetails({ t, tier, interval, entry }) {
  const save = interval === BILLING_YEARLY ? entry.discountPercent : null;
  /* First-month offer (display only, lib/billing/first-month-offer.js). */
  const offer = firstMonthOffer({ tier, interval, regularPrice: entry.price });
  const perMonth = interval === BILLING_YEARLY ? monthlyEquivalent(entry.price) : null;
  return (
    <>
          <span className="min-w-0 flex-1">
            <span className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-bold text-ink">
                {tm(t, INTERVAL_LABELS[interval])}
              </span>
              {offer && (
                <span
                  data-billing-cycle-first-month
                  className="rounded-full bg-accent/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-accent"
                >
                  {t("plans.firstMonth.short", "{{percent}}% off 1st month", { percent: offer.percent })}
                </span>
              )}
              {save != null && (
                <span
                  data-billing-cycle-save
                  /* ⚠️ THE SAME BADGE THE PLANS TOGGLE ALREADY
                     USES, token for token. The reference design
                     draws this green, and there is no `success`
                     colour in this theme — only danger and warning
                     — so matching it would mean either inventing a
                     token or hardcoding `emerald`, and the app
                     would then have two different-looking "Save
                     10%" badges for the same offer. See the
                     palette note at the top of
                     components/chat/checkout-modal.jsx. */
                  className="rounded-full bg-accent/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-accent"
                >
                  {t("billing.save", "Save {{percent}}%", { percent: Math.round(save) })}
                </span>
              )}
            </span>
            <span className="mt-0.5 block text-[11px] leading-snug text-muted">
              {tm(t, RENEWAL_NOTE[interval])}
            </span>
          </span>

          <span className="shrink-0 text-right">
            {offer && (
              <span className="block text-[11px] text-faint line-through" data-billing-cycle-regular>
                {entry.price}
                {tm(t, RATE_SUFFIX[interval])}
              </span>
            )}
            <span
              className="block text-sm font-bold text-ink"
              data-billing-cycle-price={interval}
            >
              {offer ? offer.price : entry.price}
              {tm(t, RATE_SUFFIX[interval])}
            </span>
            {offer && (
              <span className="mt-0.5 block text-[11px] text-faint" data-billing-cycle-then>
                {t("plans.firstMonth.then", "then {{price}}/mo", { price: entry.price })}
              </span>
            )}
            {/* The annual rate said in the monthly reader's own
                units. Without it, "$432/yr" beside "$40/mo" asks
                them to do the division to see the saving. */}
            {perMonth && (
              <span
                className="mt-0.5 block text-[11px] text-faint"
                data-billing-cycle-permonth
              >
                {t("billing.cycle.perMonthEquivalent", "{{price}}/mo", { price: perMonth })}
              </span>
            )}
          </span>
    </>
  );
}
