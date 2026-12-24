/**
 * Checkout modal — pick a payment method, then pay.
 * ------------------------------------------------------------------
 * Sits between the plan card and the Stripe redirect, so the user
 * chooses Card, UPI, or Crypto before any session is created.
 *
 * PORTED FROM the reference implementation's CheckoutModal, with two
 * deliberate departures:
 *
 *  - Its palette is hardcoded (blue-600 / indigo / purple / emerald),
 *    which fights this app's token-first Tailwind and the black/white
 *    accent. Everything here uses design tokens, so it follows the
 *    theme like every other surface.
 *  - Its pay action is `setTimeout(1800)` -> "Payment Successful!" for
 *    BOTH tabs. That is dropped entirely. Card runs the real Stripe
 *    flow this app already had; crypto shows an honest note rather than
 *    a fake receipt. See lib/billing/payment-methods.js.
 *
 * The Card path is unchanged behaviour: the same useStripeCheckout hook
 * the plan card called directly before, just triggered one click later.
 *
 * REUSED BY TOP-UPS. `checkout` is consumed purely by shape
 * ({ status, error, checkoutUrl, start, reset }), so the extra-credits
 * flow passes useTopUpCheckout() and this file needs no idea which it
 * has. `recurring` is the one concession: a top-up is a single purchase
 * of credits, so the UPI and Crypto panels' renewal warnings — true of a
 * subscription, false of a one-off — are dropped for it. Subscriptions
 * pass no such prop and behave exactly as before.
 */

"use client";

import { useState } from "react";
import { createPortal } from "react-dom";
import {
  Coins,
  CreditCard,
  DollarSign,
  Info,
  Lock,
  X,
} from "lucide-react";
import { useIsClient } from "@/lib/use-is-client";
import {
  CRYPTO_STABLE,
  PAYMENT_CARD,
  PAYMENT_CRYPTO,
  PAYMENT_UPI,
  cryptoUnavailableNote,
  isCryptoOptionEnabled,
} from "@/lib/billing/payment-methods";
import { CheckoutStatus } from "./checkout-gate";
import { sheetOverlay, sheetPanel, useSheetExit } from "@/components/ui/sheet";
import { BillingCycleChoice } from "@/components/subscription/billing-cycle-choice";
import { firstMonthOffer } from "@/lib/billing/first-month-offer";
import { BILLING_MONTHLY } from "@/lib/billing/billing-interval";
import { Trans, useTranslation } from "react-i18next";

/**
 * @param {object} props
 * @param {object} props.plan          - a lib/billing/plans.js entry, or
 *   anything with { name, price, period } for a one-off purchase
 * @param {object} props.checkout      - useStripeCheckout() or
 *   useTopUpCheckout() — consumed by shape, not by type
 * @param {boolean} [props.recurring]  - false for a one-off purchase,
 *   which drops the panels' renewal copy. Defaults to true, so a caller
 *   that says nothing keeps the subscription wording it always had.
 * @param {string} [props.interval]   - the selected billing period
 * @param {(next: string) => void} [props.onIntervalChange] - omit to hide
 *   the billing choice entirely; see the note at the render site
 * @param {boolean} [props.intervalLocked] - show only `interval`, as a
 *   read-only card (a "Switch to Yearly" purchase: the other period is
 *   the plan the reader already has)
 * @param {object} [props.intervalPrices] - { month, year } for THIS tier
 * @param {() => void} props.onClose
 */
export function CheckoutModal({
  plan,
  checkout,
  onClose,
  recurring = true,
  interval,
  onIntervalChange,
  intervalPrices,
  intervalLocked = false,
}) {
  const { t } = useTranslation("chat");
  const mounted = useIsClient();
  const [method, setMethod] = useState(PAYMENT_CARD);
  // The Stripe-settled rail, not BTC: BTC has no backend and cannot be
  // selected, so defaulting to it would open the tab on a dead option.
  const [cryptoOption, setCryptoOption] = useState(CRYPTO_STABLE);
  // A bottom sheet on a phone: the scrim and the X slide it down first.
  const { closing, close: dismiss } = useSheetExit(onClose);

  if (!mounted) return null;

  const busy = checkout.status === "creating" || checkout.status === "redirecting";
  /* First-month offer (display only, lib/billing/first-month-offer.js):
     a monthly subscription to a tier the reader does not own yet. A
     top-up (recurring=false, no tier) and a "Switch to …" purchase
     (intervalLocked: they already own this tier) never get it. With no
     interval passed the purchase is monthly (yearly is not on sale). */
  const offer =
    recurring && !intervalLocked
      ? firstMonthOffer({ tier: plan.tier, interval: interval ?? BILLING_MONTHLY, regularPrice: plan.price })
      : null;
  const regularLabel = `${plan.price}${plan.period || ""}`;
  const priceLabel = offer ? `${offer.price}${plan.period || ""}` : regularLabel;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t("checkout.dialogLabel", "Checkout — {{plan}}", { plan: plan.name })}
      // z-[400]: above the upgrade modal (z-[300]) it opens from.
      className={`fixed inset-0 z-[400] flex items-center justify-center bg-overlay/60 p-4 backdrop-blur-sm sm:p-6 ${sheetOverlay(closing)}`}
      // stopPropagation as well as closing: a portal bubbles through the
      // REACT tree, not the DOM one, so without this a backdrop click
      // would also reach the upgrade modal's own overlay handler behind
      // it and close the plan list the user is trying to get back to.
      onClick={(e) => {
        e.stopPropagation();
        dismiss();
      }}
    >
      <div
        className={`relative flex max-h-[92vh] w-full max-w-md flex-col overflow-y-auto rounded-3xl border border-line bg-surface text-ink shadow-2xl ${sheetPanel(closing)}`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Sticky rather than absolute — this panel is its own scroll
            container, so an absolute button scrolls out of reach on a
            short viewport. Matches the upgrade modal. */}
        <div className="sticky top-0 z-30 flex h-0 justify-end">
          <button
            type="button"
            onClick={dismiss}
            aria-label={t("common:actions.close", "Close")}
            className="mr-4 mt-4 flex h-8 w-8 items-center justify-center rounded-full border border-line-subtle bg-raised text-muted transition hover:bg-sunken hover:text-ink"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="border-b border-line px-6 pb-4 pt-6">
          <span className="text-[10px] font-bold uppercase tracking-wider text-muted">
            {t("checkout.heading", "Checkout")}
          </span>
          <h3 className="text-lg font-bold text-ink">{plan.name}</h3>
          {offer ? (
            <span className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs font-medium text-muted" data-checkout-first-month>
              <s className="text-faint">{regularLabel}</s>
              <span className="font-semibold text-ink">{priceLabel}</span>
              <span className="rounded-full bg-accent/15 px-2 py-0.5 text-[10px] font-bold text-accent">
                {t("account:plans.firstMonth.off", "{{percent}}% off your first month", { percent: offer.percent })}
              </span>
            </span>
          ) : (
            <span className="text-xs font-medium text-muted">{priceLabel}</span>
          )}
        </div>

        <div className="space-y-6 p-6">
          {/**
            * ⚠️ RENDERED ONLY WHEN A SETTER IS PASSED, AND THAT GUARD IS
            * LOAD-BEARING. This popup is shared with the credits top-up
            * (components/modals/upgrade-credits-modal.jsx), which buys a
            * fixed number of credits ONCE — it has no billing period at
            * all, and offering "Monthly / Yearly" there would invent a
            * subscription the purchase is not. The top-up passes none of
            * these three props and is byte-identical to before.
            *
            * ⚠️ ABOVE THE PAYMENT RAILS, NOT BELOW. WHAT is being bought
            * has to be settled before HOW it is paid for: a period
            * chosen underneath a selected card tab reads as a detail of
            * the card, and changing it after picking a rail looks like
            * it might reset one.
            */}
          {(onIntervalChange || intervalLocked) && (
            <BillingCycleChoice
              tier={intervalLocked ? null : plan.tier}
              value={interval}
              onChange={onIntervalChange}
              prices={intervalPrices}
              locked={intervalLocked}
            />
          )}

          <div
            role="tablist"
            aria-label={t("checkout.paymentMethod", "Payment Method")}
            className="grid grid-cols-3 gap-2 rounded-2xl border border-line bg-sunken p-1"
          >
            <MethodTab
              active={method === PAYMENT_CARD}
              onClick={() => setMethod(PAYMENT_CARD)}
              icon={CreditCard}
              label={t("checkout.methods.card", "Card")}
            />
            <MethodTab
              active={method === PAYMENT_UPI}
              onClick={() => setMethod(PAYMENT_UPI)}
              icon={DollarSign}
              // eslint-disable-next-line i18n/no-hardcoded-text -- payment network name
              label="UPI"
            />
            <MethodTab
              active={method === PAYMENT_CRYPTO}
              onClick={() => setMethod(PAYMENT_CRYPTO)}
              icon={Coins}
              label={t("checkout.methods.crypto", "Crypto")}
            />
          </div>

          {method === PAYMENT_CARD ? (
            <div className="space-y-4">
              <div className="pt-2 text-center">
                <p className="text-sm font-medium text-muted">{t("checkout.card.title", "Secure checkout with Stripe")}</p>
                <p className="mt-1 text-[11px] text-faint">
                  {t("checkout.card.body", "You’ll be redirected to Stripe to complete your payment.")}
                </p>
              </div>

              <PayButton onClick={() => checkout.start()} disabled={busy} icon={Lock}>
                {checkout.status === "creating"
                  ? t("checkout.preparing", "Preparing checkout…")
                  : t("checkout.card.pay", "Pay {{price}}", { price: priceLabel })}
              </PayButton>

              <CheckoutStatus
                status={checkout.status}
                error={checkout.error}
                checkoutUrl={checkout.checkoutUrl}
                onDismiss={checkout.reset}
              />
            </div>
          ) : method === PAYMENT_UPI ? (
            <UpiPanel
              priceLabel={priceLabel}
              checkout={checkout}
              busy={busy}
              recurring={recurring}
            />
          ) : (
            <CryptoPanel
              option={cryptoOption}
              onOption={setCryptoOption}
              priceLabel={priceLabel}
              checkout={checkout}
              busy={busy}
              recurring={recurring}
            />
          )}

          <p className="border-t border-line/60 pt-3 text-center text-[10px] text-muted">
            {t("checkout.footer", "Secure payment powered by Stripe")}
          </p>
        </div>
      </div>
    </div>,
    document.body,
  );
}

function MethodTab({ active, onClick, icon: Icon, label }) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={onClick}
      className={`flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-bold transition ${
        active
          ? "border border-line-strong bg-surface text-ink shadow-sm"
          : "border border-transparent bg-surface/50 text-muted hover:bg-surface hover:text-ink"
      }`}
    >
      <Icon className="h-4 w-4" />
      <span>{label}</span>
    </button>
  );
}

/**
 * UPI tab. Stripe hosts the QR / app handoff. The charge is in INR —
 * UPI cannot settle in USD.
 *
 * For a subscription it renews through UPI AutoPay; for a top-up it is a
 * single payment, and `recurring` is what keeps that sentence from being
 * shown to someone it is not true of.
 *
 * The QR Stripe shows expires five minutes after it is created.
 */
function UpiPanel({ priceLabel, checkout, busy, recurring = true }) {
  const { t } = useTranslation("chat");
  return (
    <div className="space-y-4">
      <div className="pt-2 text-center">
        <p className="text-sm font-medium text-muted">{t("checkout.upi.title", "Pay with UPI via Stripe")}</p>
        <p className="mt-1 text-[11px] text-faint">
          {t("checkout.upi.body", "You’ll be redirected to Stripe. Approve the payment in your UPI app.")}
        </p>
      </div>

      <div
        className="flex items-start gap-2.5 rounded-xl border border-line bg-sunken p-3.5"
        role="note"
      >
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-muted" />
        <p className="text-[11px] leading-relaxed text-muted">
          {recurring
            ? t(
              "checkout.upi.noteRecurring",
              "You’ll be charged in Indian rupees (INR), and the exact amount is shown on Stripe. UPI payments renew automatically each month. The QR code expires after 5 minutes.",
            )
            : t(
              "checkout.upi.noteOneTime",
              "You’ll be charged in Indian rupees (INR), and the exact amount is shown on Stripe. This is a one-time payment. The QR code expires after 5 minutes.",
            )}
        </p>
      </div>

      {/* The lock, as on the card button: a "$" beside an amount charged in rupees reads as the currency. */}
      <PayButton onClick={() => checkout.start(PAYMENT_UPI)} disabled={busy} icon={Lock}>
        {checkout.status === "creating"
          ? t("checkout.preparing", "Preparing checkout…")
          : t("checkout.upi.pay", "Pay {{price}} with UPI", { price: priceLabel })}
      </PayButton>
      <CheckoutStatus
        status={checkout.status}
        error={checkout.error}
        checkoutUrl={checkout.checkoutUrl}
        onDismiss={checkout.reset}
      />
    </div>
  );
}

/**
 * The crypto tab.
 *
 * Stablecoins settle through Stripe, so when enabled they reuse the very
 * same checkout call as the card tab — there is no second integration to
 * keep in step. BTC is an on-chain transfer and has no working path at
 * all yet, so it renders disabled and says so.
 *
 * ⚠️ "USDC / USDT" IS A CLAIM ABOUT THE STRIPE ACCOUNT, NOT ABOUT THIS
 * CODE. Nothing here chooses the token — the backend sends
 * `payment_method: "crypto"` and Stripe's session offers whatever that
 * account has enabled. See the warning at the top of
 * lib/billing/payment-methods.js before changing this label or treating
 * it as verified.
 *
 * The renewal warning below is about a SUBSCRIPTION paid in crypto. A
 * top-up has nothing to renew, so `recurring: false` drops it rather
 * than warning about a renewal that was never going to happen.
 */
function CryptoPanel({ option, onOption, priceLabel, checkout, busy, recurring = true }) {
  const { t } = useTranslation("chat");
  const enabled = isCryptoOptionEnabled(option);

  return (
    <div className="space-y-4 text-xs">
      <div>
        <span className="mb-2 block font-medium text-muted">{t("checkout.crypto.select", "Select a Crypto Payment Option")}</span>
        <div className="grid grid-cols-2 gap-2">
          <CryptoOption
            active={option === CRYPTO_STABLE}
            onClick={() => onOption(CRYPTO_STABLE)}
            // eslint-disable-next-line i18n/no-hardcoded-text -- currency names; also the data-crypto-option test handle
            label="USDC / USDT"
            note={t("checkout.crypto.viaStripe", "via Stripe")}
          />
          {/**
            * Disabled, not merely unselected: on-chain BTC has no
            * treasury address and no server-side verification, so the
            * option must not be reachable at all. `disabled` on the
            * button as well as the styling — a greyed-out control that
            * still fires is worse than no control.
            *
            * ⚠️ HARDCODED, *NOT* WIRED TO ONCHAIN_BTC_ENABLED, AND THAT
            * IS THE SAFE DIRECTION. Flipping that flag would make this
            * selectable, and the panel below has exactly one pay path:
            * `checkout.start(PAYMENT_CRYPTO)`, which creates a STRIPE
            * stablecoin session. So a one-line flag flip would not
            * enable Bitcoin — it would take someone who chose BTC and
            * charge them in USDC. Turning BTC on means building the
            * on-chain path first (treasury address, a transfer screen,
            * server-side tx verification); the flag is the last switch
            * to throw, not the first.
            */}
          <CryptoOption
            disabled
            // eslint-disable-next-line i18n/no-hardcoded-text -- currency name
            label="BTC"
            note={t("checkout.crypto.comingSoon", "Coming Soon")}
          />
        </div>
      </div>

      {option === CRYPTO_STABLE && (
        <p className="text-center text-muted">
          {t("checkout.crypto.redirect", "You’ll be redirected to Stripe to complete your stablecoin payment securely.")}
        </p>
      )}

      {enabled ? (
        <>
          {/* Card subscriptions renew themselves; this one does not — the
              Stripe crypto path takes a single payment. Said before the
              Pay button rather than after, because afterwards the user
              has already assumed otherwise.

              role="note", not "alert": this is standing advisory copy
              shown whenever the tab is open, and an alert would be
              announced as urgent on every render. */}
          {recurring && (
            <div
              className="flex items-start gap-2.5 rounded-xl border border-info-line bg-info-surface p-3.5"
              role="note"
            >
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-info" />
              <p className="text-[11px] leading-relaxed text-ink">
                {t(
                  "checkout.crypto.noRenew",
                  "Crypto payments do not renew automatically. You’ll need to renew your subscription manually each month.",
                )}
              </p>
            </div>
          )}

          <PayButton onClick={() => checkout.start(PAYMENT_CRYPTO)} disabled={busy} icon={Coins}>
            {checkout.status === "creating"
              ? t("checkout.preparing", "Preparing checkout…")
              : t("checkout.crypto.pay", "Pay {{price}} in USDC / USDT", { price: priceLabel })}
          </PayButton>
          <CheckoutStatus
            status={checkout.status}
            error={checkout.error}
            checkoutUrl={checkout.checkoutUrl}
            onDismiss={checkout.reset}
          />
        </>
      ) : (
        // Deliberately NOT a disabled-looking pay button with a fake
        // success behind it — the whole reason this panel exists is to
        // avoid claiming a payment that never happened.
        <div
          className="flex items-start gap-2.5 rounded-xl border border-line bg-sunken p-3.5"
          role="note"
        >
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-muted" />
          <p className="text-[11px] leading-relaxed text-muted">
            <Trans
              t={t}
              i18nKey="checkout.crypto.unavailable"
              defaults="{{note}} Use <b>Card</b> to upgrade today."
              values={{ note: cryptoUnavailableNote(option) }}
              components={{ b: <span className="font-semibold text-ink" /> }}
            />
          </p>
        </div>
      )}
    </div>
  );
}

function CryptoOption({ active, onClick, label, note, disabled }) {
  return (
    <button
      type="button"
      /* Names the option for tests. Without it the only handle is the
         label text, and "USDC / USDT" also appears on the Pay button
         below — a locator matching on text picks up three controls
         where there are two options, which is how a check counting
         them went wrong rather than failing. */
      data-crypto-option={label}
      onClick={disabled ? undefined : onClick}
      disabled={disabled}
      aria-pressed={disabled ? undefined : active}
      className={`flex flex-col items-center justify-center gap-0.5 rounded-xl border py-2.5 text-xs font-bold transition ${
        disabled
          ? "cursor-not-allowed border-line bg-sunken text-faint"
          : active
            ? "border-line-strong bg-surface text-ink shadow-sm"
            : "border-line bg-sunken text-muted hover:bg-surface/50 hover:text-ink"
      }`}
    >
      <span className="flex items-center gap-1.5">
        <Coins className="h-4 w-4" />
        {label}
      </span>
      <span className="text-[9px] font-normal opacity-80">{disabled ? note : `(${note})`}</span>
    </button>
  );
}

function PayButton({ onClick, disabled, icon: Icon, children }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="flex w-full items-center justify-center gap-2 rounded-xl bg-accent py-3.5 text-sm font-bold text-on-accent shadow-lg transition hover:bg-accent-hover disabled:opacity-50"
    >
      <Icon className="h-4 w-4" />
      <span>{children}</span>
    </button>
  );
}
