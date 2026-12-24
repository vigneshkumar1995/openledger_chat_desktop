"use client";

import { APP_NAME, APP_ICON_SRC } from "@/lib/brand";
import { BrandMark } from "@/components/brand-mark";

import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { createPortal } from "react-dom";
import {
  Loader2,
  Info,
} from "lucide-react";
import { UpgradeCreditsModal } from "./upgrade-credits-modal";
import { openSubscriptionPage } from "@/lib/billing/subscription-nav";
import { useUserPlan } from "@/lib/chat/plan-store";
import { topUpAccess } from "@/lib/billing/top-up-access";
import { useIsClient } from "@/lib/use-is-client";
import { planName } from "@/lib/billing/plans";
import { subscriptionErrorMessage } from "@/lib/billing/subscription";
import { cancellationSurveyHref } from "@/lib/billing/cancel-survey";
import { navigateInApp } from "@/lib/auth/login-modal";
import { refreshUsage, useUsage } from "@/lib/billing/usage-store";
import { exactCreditsText, formatCreditsCompact, lastUsageFields } from "@/lib/billing/usage";
import { getInvoices, invoicesErrorMessage } from "@/lib/billing/invoices";
import { formatBillingDate } from "@/lib/billing/format";
import { InvoiceTable } from "./invoice-table";
import { SHEET_SCROLL, sheetOverlay, sheetPanel, useSheetExit } from "@/components/ui/sheet";

/**
 * The main action on a billing card.
 *
 * ⚠️ `bg-raised` IS NOT RAISED ABOVE A CARD. These two buttons were
 * `border-line-subtle bg-raised`, and both tokens are defined against
 * the PAGE, not against a surface (globals.css says as much). On a card
 * they resolve to: light — a #ffffff fill on a #ffffff card behind a
 * #f1f1f1 border (1.00:1 and 1.10:1); dark — #1c1c1f on #18181b with a
 * border the SAME COLOUR as the fill (1.03:1). Only the label rendered,
 * in both themes, and the button was discoverable by hovering it.
 *
 * ⚠️ THE SOLID TREATMENT IS THE ONE THIS APP ALREADY HAS — the
 * same pill LaunchButton and the pinned agent card use. Measured
 * against the card it is 12.6:1 in light and ~11:1 in dark. A quieter
 * fix was considered and rejected on the numbers: the strongest
 * secondary surface available on a white card is #f1f1f1 behind an
 * #e9e8e4 edge, which is barely better than what was there.
 */
const BILLING_ACTION =
  "rounded-full bg-ink px-4 py-2 text-xs font-semibold text-surface transition hover:opacity-90 cursor-pointer";

/**
 * @param {() => void} [props.onOpenPlans] The host's way to the plans page
 *   (Settings closes itself first); defaults to openSubscriptionPage.
 * @param {(href: string) => void} [props.onCancelled] The host's way to the
 *   cancellation survey after a successful cancel (Settings closes itself
 *   first); defaults to an in-app navigation.
 */
export function BillingTab({ onNavigateTab, onOpenPlans, onCancelled }) {
  const { t } = useTranslation("app");
  const [creditsModalOpen, setCreditsModalOpen] = useState(false);
  const openPlans = () => (onOpenPlans ? onOpenPlans() : openSubscriptionPage());
  // Billing is shown on every plan now. Blocks that only make sense for a
  // paid subscription (promo, payment method, cancel) are hidden on free
  // rather than shown with copy that isn't true of that account.
  const { isUpgraded, displayPlan, subscription, status, error, reload } = useUserPlan();
  /* ⚠️ EXTRA CREDITS IS PAID-ONLY (2026-12-11): Free accounts are offered
     a plan, never a top-up — see lib/billing/top-up-access.js. Hidden
     while the plan loads too, rather than shown and then pulled. Any
     credits a Free account already bought are still counted in the
     remaining balance, so hiding the card hides no money. */
  const showExtraCredits = topUpAccess({ status, isUpgraded }) === "top-up";

  /**
   * Was this plan paid for with crypto?
   *
   * A card subscription carries a stripe_subscription_id; a crypto one
   * publishes it empty, because there is no Stripe subscription behind
   * it. /subscriptions/me is the source that actually carries the field
   * — usage is only a fallback for if it ever gains it.
   *
   * ⚠️ ONLY `=== null` HIDES. Both adapters report `undefined` when an
   * endpoint does not publish the key at all, and that is NOT evidence
   * of anything. Conflating the two is the bug this replaces: usage
   * omits the field, its absence was read as "empty", and every card
   * subscriber lost their Cancel button. Unknown leaves the existing
   * rules alone.
   */
  const { usage, status: usageStatus } = useUsage();
  const stripeSubscriptionId =
    subscription?.stripeSubscriptionId !== undefined
      ? subscription.stripeSubscriptionId
      : usage?.stripeSubscriptionId;
  const isCryptoSubscription = stripeSubscriptionId === null;
  /**
   * The extra-credit balance, as three distinct states.
   *
   * ⚠️ UNKNOWN IS NOT ZERO, which is the whole bug. This card printed
   * a hardcoded "0 credits" — bound to nothing, so it said zero to
   * someone who had just paid, and would have kept saying it after any
   * refresh. A figure the API has not published is unknown, and an
   * honest dash is worth more here than a confident number about
   * somebody's money.
   */
  const extraCredits = usage?.extraCredits ?? null;
  const extraCreditsLoading = usageStatus === "loading" && usage === null;
  /**
   * What was bought, shown beside what is left \u2014 but only once they
   * differ. Printing "15.00 of 15.00 purchased" the moment someone tops
   * up says the same number twice.
   */
  const topupBalance = usage?.topupBalance ?? null;
  const topupSpent =
    topupBalance !== null && extraCredits !== null && topupBalance > extraCredits;

  /**
   * Why the balance is unknown, in the reader's own words.
   *
   * \u26a0\ufe0f OFF UNLESS ASKED FOR (NEXT_PUBLIC_DEBUG_BILLING=1 in
   * .env.local). "The API doesn\u2019t publish this" is a claim, and the
   * only way to settle it is to see what the API DID publish for this
   * account. Hovering the dash prints exactly that \u2014 no devtools, no
   * token copied out of a browser, and one line to paste back.
   */
  const debugBilling = process.env.NEXT_PUBLIC_DEBUG_BILLING === "1";
  const unknownTitle = debugBilling
    ? `This balance isn\u2019t published by your account yet. /users/usage sent: ${
        lastUsageFields().join(", ") || "(no numeric fields)"
      }`
    : t("settings.billing.unknownBalance", "This balance isn\u2019t published by your account yet.");

  /**
   * ⚠️ A PURCHASE LANDS AFTER THE PAYMENT, NOT WITH IT. Stripe sends
   * the reader back as soon as the card clears, while the credits are
   * granted by a webhook that arrives a moment later — so one refetch
   * on close races it and shows the old figure. These few re-reads cover
   * that gap and stop as soon as the number moves, which is the same
   * reason chat and council wait SPEND_SETTLE_MS before re-reading spend.
   */
  useEffect(() => {
    if (creditsModalOpen) return undefined;
    let cancelled = false;
    const timers = [0, 1500, 4000, 9000].map((delay) =>
      setTimeout(() => {
        if (!cancelled) refreshUsage({ force: true });
      }, delay),
    );
    return () => {
      cancelled = true;
      timers.forEach(clearTimeout);
    };
  }, [creditsModalOpen]);

  const [cancelState, setCancelState] = useState({ busy: false, error: null, done: false });
  const [confirmOpen, setConfirmOpen] = useState(false);

  // loading | ready | error
  const [invoiceState, setInvoiceState] = useState({ status: "loading", invoices: [], error: null });

  useEffect(() => {
    const controller = new AbortController();
    getInvoices({ signal: controller.signal })
      .then((invoices) => setInvoiceState({ status: "ready", invoices, error: null }))
      .catch((err) => {
        if (controller.signal.aborted) return;
        console.error("[billing] Failed to load invoices:", err);
        setInvoiceState({ status: "error", invoices: [], error: err });
      });
    return () => controller.abort();
  }, []);

  const periodEnd = formatBillingDate(subscription?.periodEnd);
  // Only an active subscription that has not already been wound down can
  // be cancelled — both facts come from the API.
  const canCancel = Boolean(subscription?.isActive && !subscription?.cancelAtPeriodEnd);

  /**
   * Has this subscription already been wound down?
   *
   * Hides the whole section rather than disabling the button: a disabled
   * control still advertises an action that no longer exists, and the
   * state is already reported by the Current Plan card above, which
   * switches to "Cancels on … · access until then".
   *
   * TWO terms, and both earn their place. `cancelAtPeriodEnd` is the
   * API's own answer, so the section stays hidden across a refresh and
   * on any account that was already cancelled. `cancelState.done` covers
   * the gap between the successful POST and the refetch landing —
   * without it the button flashes back for a moment.
   *
   * A FAILED cancel sets neither, so the section stays put with its
   * error message, which is the behaviour that matters most here.
   */
  const cancelScheduled = Boolean(cancelState.done || subscription?.cancelAtPeriodEnd);

  /**
   * Runs only once the dialog below has been confirmed.
   *
   * ⚠️ NO CANCEL CALL HERE (user, 2026-12-22). The dialog only sends the
   * reader to the cancellation survey; the cancel (POST /subscriptions/cancel)
   * happens there, when the last answer is sent (lib/billing/cancel-survey.js
   * cancelWithSurvey). Leaving the survey cancels nothing. The plan and
   * the access date ride along for the page's heading.
   */
  const confirmCancel = () => {
    if (!canCancel) return;
    setConfirmOpen(false);
    const href = cancellationSurveyHref({ plan: subscription?.tier, accessUntil: subscription?.periodEnd });
    if (onCancelled) onCancelled(href);
    else navigateInApp(href);
  };

  return (
    <div className="mx-auto max-w-2xl space-y-6 text-ink pb-8 animate-in fade-in duration-200 font-sans">
      <h2 className="text-xl font-bold tracking-tight text-ink mb-4">{t("settings.nav.billing", "Billing")}</h2>

      {/* ── Top Grid: Current Plan & Extra Credits ────────────────────── */}
      <div className={`grid grid-cols-1 gap-4 ${showExtraCredits ? "md:grid-cols-2" : ""}`}>
        
        {/* Card 1: Current Plan */}
        <div className="flex flex-col justify-between rounded-2xl bg-surface border border-line p-5 shadow-sm">
          <div>
            <span className="text-xs font-semibold text-muted tracking-wide">{t("settings.billing.currentPlan", "Current Plan")}</span>
            <div className="mt-2.5 flex items-center gap-2 text-lg font-bold text-ink">
              <BrandMark src={APP_ICON_SRC} className="h-5 w-5" />
              <span>{APP_NAME} {planName(displayPlan)}</span>
            </div>
            {/* Every line below comes from GET /subscriptions/me. */}
            <p className="mt-1.5 text-xs text-muted leading-relaxed">
              {status === "loading" ? (
                <span className="inline-flex items-center gap-1.5">
                  <Loader2 className="h-3 w-3 animate-spin" />
                  {t("settings.billing.loadingSubscription", "Loading your subscription…")}
                </span>
              ) : status === "error" ? (
                <span className="inline-flex items-center gap-1.5 text-info">
                  <Info className="h-3 w-3" />
                  {subscriptionErrorMessage(error)}
                </span>
              ) : !subscription ? (
                t("settings.billing.freePlan", "You’re on the Free plan.")
              ) : subscription.cancelAtPeriodEnd ? (
                periodEnd
                  ? t("settings.billing.cancelsOn", "Cancels on {{date}} · access until then", { date: periodEnd })
                  : t("settings.billing.cancels", "Cancels · access until then")
              ) : (
                /* "for US$40.00", not "· US$40.00": the price is what
                   the renewal costs, and a separator left the two
                   facts sitting side by side without saying how
                   they relate. Whole sentences per shape, so each
                   language can order date and price itself. A status
                   other than "active" is the API's own word. */
                renewalLine(t, {
                  status: subscription.status === "active" ? null : subscription.status,
                  date: periodEnd,
                  price: subscription.priceUsd,
                })
              )}
            </p>
          </div>

          <div className="mt-5">
            <button
              type="button"
              onClick={openPlans}
              className={BILLING_ACTION}
            >
              {isUpgraded ? t("settings.billing.manageSubscription", "Manage Subscription") : t("settings.usage.upgradePlan", "Upgrade Plan")}
            </button>
          </div>
        </div>

        {/* Card 2: Extra Credits */}
        {showExtraCredits && (
        <div className="flex flex-col justify-between rounded-2xl bg-surface border border-line p-5 shadow-sm">
          <div>
            <span className="text-xs font-semibold text-muted tracking-wide">{t("settings.billing.extraCredits", "Extra Credits")}</span>
            <div
              className="mt-2.5 text-2xl font-bold text-ink tracking-tight"
              title={
                extraCredits !== null
                  ? t("settings.billing.extraCreditsTitle", "{{credits}} \u00b7 already counted in your remaining balance", { credits: exactCreditsText(extraCredits) })
                  : extraCreditsLoading
                    ? undefined
                    : unknownTitle
              }
            >
              {extraCreditsLoading ? (
                <span className="inline-flex items-center gap-2 text-base font-semibold text-muted">
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                  {t("settings.loading", "Loading…")}
                </span>
              ) : extraCredits !== null ? (
                t("settings.billing.creditsAmount", "{{amount}} credits", { amount: formatCreditsCompact(extraCredits) })
              ) : (
                <span className="text-muted">—</span>
              )}
            </div>
            {topupSpent ? (
              <p className="mt-1 text-xs text-muted tabular-nums">
                {t("settings.billing.ofPurchased", "of {{amount}} purchased", { amount: formatCreditsCompact(topupBalance) })}
              </p>
            ) : null}
          </div>

          <div className="mt-5 flex items-center gap-4">
            <button
              type="button"
              onClick={() => setCreditsModalOpen(true)}
              className={BILLING_ACTION}
            >
              {t("settings.billing.buyCredits", "Buy Credits")}
            </button>
            {/* <button
              type="button"
              onClick={() => onNavigateTab?.("usage")}
              className="text-xs font-semibold text-muted hover:text-ink rounded-full border border-line-subtle bg-raised hover:bg-sunken  px-4 py-2 transition cursor-pointer"
            >
              View Usage
            </button> */}
          </div>
        </div>
        )}

      </div>

      {/* ── Invoices ──────────────────────────────────────────────────
          Backed by GET /stripe/invoices. Rows are written server-side on
          every paid subscription invoice (signup + renewals) — see
          openledger_studio_api_node's creditBalanceForInvoice. Download
          links point at Stripe's own hosted PDF; nothing is generated or
          stored here. */}
      <div className="space-y-2.5 pt-2">
        <h3 className="text-sm font-semibold text-ink">{t("settings.billing.invoices", "Invoices")}</h3>
        {invoiceState.status === "loading" ? (
          <div className="flex flex-col items-center justify-center rounded-2xl bg-surface border border-line p-10 text-center shadow-sm">
            <p className="text-sm font-semibold text-ink inline-flex items-center gap-1.5">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              {t("settings.billing.loadingInvoices", "Loading invoices…")}
            </p>
          </div>
        ) : invoiceState.status === "error" ? (
          <div className="flex flex-col items-center justify-center rounded-2xl bg-surface border border-line p-10 text-center shadow-sm">
            <p className="text-sm font-semibold text-info inline-flex items-center gap-1.5">
              <Info className="h-3.5 w-3.5" />
              {invoicesErrorMessage(invoiceState.error)}
            </p>
          </div>
        ) : invoiceState.invoices.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-2xl bg-surface border border-line p-10 text-center shadow-sm">
            <p className="text-sm font-semibold text-ink">
              {subscription ? t("settings.billing.noInvoicesToShow", "No invoices to show") : t("settings.billing.noInvoicesYet", "No invoices yet")}
            </p>
            <p className="text-xs text-muted mt-1 max-w-xs">
              {t("settings.billing.invoicesEmpty", "Your invoices will appear here after your first payment.")}
            </p>
          </div>
        ) : (
          <InvoiceTable invoices={invoiceState.invoices} />
        )}
      </div>

      {/* ── Selected Payment Methods Section ──────────────────────────── */}
      {/* Paid-only: a free account has no payment method on file. */}
      {/* {isUpgraded && (
      <div className="space-y-2.5 pt-2">
        <h3 className="text-sm font-semibold text-ink">Selected Payment Methods</h3>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-2xl bg-surface border border-line p-4 shadow-sm">
          <div>
            <div className="text-sm font-semibold text-ink">Subscription</div>
            <div className="text-xs text-muted mt-0.5">Billed via Google Play</div>
          </div>

          <button
            type="button"
            onClick={openPlans}
            className="flex items-center justify-center gap-1.5 rounded-full border border-line-subtle bg-raised hover:bg-sunken px-4 py-2 text-xs font-medium text-ink transition cursor-pointer self-start sm:self-center"
          >
            <span>Manage in Play Store</span>
            <ArrowUpRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
      )} */}

      {/* ── Cancel Subscription Section ──────────────────────────────── */}
      {/* Paid plans only — there is nothing to cancel on Free.
          ⚠️ `isUpgraded`, NOT `subscription`. A free account still gets a
          record from /subscriptions/me (tier "FREE", price_usd "1.00"),
          so testing for the record's existence showed this section — and
          a Cancel button — to free users. `isUpgraded` is derived from
          the API tier via PLAN_FOR_TIER, where FREE has no plan id and
          resolves to "free". */}
      {/* …and card subscriptions only: cancelling goes through Stripe, so
          for a crypto plan this button could only fail. Such a plan does
          not renew on its own either (see the checkout warning), so there
          is nothing to cancel. */}
      {isUpgraded && !isCryptoSubscription && !cancelScheduled && (
        <div className="flex flex-col gap-2 pt-2">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
            <div>
              <div className="text-sm font-semibold text-ink">{t("settings.billing.cancelSubscription", "Cancel Subscription")}</div>
              {/* No "already cancelled" wording: cancelScheduled hides
                  this whole section, so that state can never render
                  here — the Current Plan card reports it instead. */}
              <div className="mt-0.5 text-xs text-muted">
                {periodEnd
                  ? t("settings.billing.cancelRetainUntil", "If you cancel, you’ll retain access to your plan until {{date}}.", { date: periodEnd })
                  : t("settings.billing.cancelRetainPeriod", "If you cancel, you’ll retain access to your plan until the end of the billing period.")}
              </div>
            </div>

            <button
              type="button"
              onClick={() => setConfirmOpen(true)}
              disabled={!canCancel || cancelState.busy}
              className="cursor-pointer self-start rounded-full border border-rose-500/30 bg-rose-500/10 px-5 py-2 text-xs font-semibold text-rose-500 transition hover:bg-rose-500/20 disabled:cursor-not-allowed disabled:opacity-50 dark:text-rose-400 sm:self-center"
            >
              {/* `disabled` now only means an inactive subscription —
                  a scheduled cancellation has hidden the section
                  entirely — so the label stays honest either way. */}
              {cancelState.busy ? t("settings.billing.canceling", "Canceling…") : t("settings.billing.cancelSubscription", "Cancel Subscription")}
            </button>
          </div>

          {cancelState.error && (
            <p className="text-xs text-info">{cancelState.error}</p>
          )}
        </div>
      )}

      <CancelSubscriptionDialog
        open={confirmOpen}
        planLabel={planName(displayPlan)}
        periodEnd={periodEnd}
        busy={cancelState.busy}
        error={cancelState.error}
        onDismiss={() => {
          if (cancelState.busy) return; // never close mid-request
          setConfirmOpen(false);
          setCancelState((c) => ({ ...c, error: null }));
        }}
        onConfirm={confirmCancel}
      />

      {/* Modals */}
      <UpgradeCreditsModal 
        isOpen={creditsModalOpen} 
        onClose={() => setCreditsModalOpen(false)} 
      />
    </div>
  );
}

/**
 * The renewal line under the Current Plan card: "Renews on 1 Aug 2026
 * for US$40.00", or whichever parts the API supplied. `status` is null
 * for an active plan ("Renews"), otherwise the API's own status word.
 */
function renewalLine(t, { status, date, price }) {
  if (status) {
    if (date && price) return t("app:settings.billing.statusOnFor", "{{status}} on {{date}} for US${{price}}", { status, date, price });
    if (date) return t("app:settings.billing.statusOn", "{{status}} on {{date}}", { status, date });
    if (price) return t("app:settings.billing.statusFor", "{{status}} for US${{price}}", { status, price });
    return status;
  }
  if (date && price) return t("app:settings.billing.renewsOnFor", "Renews on {{date}} for US${{price}}", { date, price });
  if (date) return t("app:settings.billing.renewsOn", "Renews on {{date}}", { date });
  if (price) return t("app:settings.billing.renewsFor", "Renews for US${{price}}", { price });
  return t("app:settings.billing.renews", "Renews");
}

/**
 * Confirmation before cancelling.
 *
 * A real dialog rather than window.confirm(): the native one ignores the
 * theme, cannot show the date access actually ends, and browsers can
 * suppress it entirely — a poor gate in front of a destructive,
 * account-level action.
 *
 * z-[400] to clear the settings modal's z-[200], and portalled to body
 * for the same reason the credits dialog is.
 */
function CancelSubscriptionDialog({
  open,
  planLabel,
  periodEnd,
  busy,
  error,
  onDismiss,
  onConfirm,
}) {
  const isClient = useIsClient();
  const { t } = useTranslation("app");
  // A bottom sheet on a phone: the scrim slides it down first.
  const { closing, close: dismiss } = useSheetExit(onDismiss);
  if (!isClient || !open) return null;

  return createPortal(
    <div
      className={`fixed inset-0 z-[400] flex items-center justify-center bg-overlay/60 p-4 backdrop-blur-sm animate-in fade-in duration-200 ${sheetOverlay(closing)}`}
      onClick={dismiss}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t("settings.billing.cancelSubscription", "Cancel Subscription")}
        className={`relative flex w-full max-w-sm flex-col rounded-2xl border border-line bg-surface p-6 text-ink shadow-2xl ${sheetPanel(closing)} ${SHEET_SCROLL}`}
        onClick={(e) => e.stopPropagation()}
      >
        <h3 className="mb-2 text-lg font-bold text-ink">{t("settings.billing.cancelDialog.title", "Cancel your subscription?")}</h3>
        <p className="mb-6 text-xs leading-relaxed text-muted">
          {periodEnd
            ? t("settings.billing.cancelDialog.until", "Answer a few quick questions to finish cancelling. You keep access to {{plan}} until {{date}}.", { plan: planLabel, date: periodEnd })
            : t("settings.billing.cancelDialog.untilPeriodEnd", "Answer a few quick questions to finish cancelling. You keep access to {{plan}} until the end of your current billing period.", { plan: planLabel })}
        </p>

        {error && <p className="mb-4 text-xs text-info">{error}</p>}

        <div className="flex gap-3">
          <button
            type="button"
            onClick={onDismiss}
            disabled={busy}
            className="flex-1 cursor-pointer rounded-lg border border-line bg-raised py-2 text-xs font-medium text-ink transition hover:bg-sunken disabled:opacity-50"
          >
            {t("settings.billing.cancelDialog.keep", "Keep subscription")}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={busy}
            className="flex-1 cursor-pointer rounded-lg border border-rose-500/30 bg-rose-500/10 py-2 text-xs font-semibold text-rose-500 transition hover:bg-rose-500/20 disabled:cursor-not-allowed disabled:opacity-50 dark:text-rose-400"
          >
            {/* Sentence case, pairing with "Keep subscription" beside
                it. The sheet asks for both casings in two rows (329,
                332); sentence case is the product's house style. */}
            {busy ? t("settings.billing.canceling", "Canceling…") : t("settings.billing.cancelDialog.confirm", "Continue to cancel")}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
