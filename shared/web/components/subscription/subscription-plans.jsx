/**
 * The subscription plans — the page's whole body.
 * ------------------------------------------------------------------
 * This used to be a modal (components/chat/upgrade-modal.jsx). What the
 * conversion to /subscription actually removed was the SHELL around
 * this content: a portal into <body>, a click-through backdrop, an
 * Escape handler and a body-scroll lock. None of that has an analogue on
 * a page, and a page brings things the dialog could not — a URL someone
 * can link, bookmark or reload, and browser back.
 *
 * Everything below the shell is unchanged, deliberately: the plan grid,
 * the price lookup, the Stripe checkout hook, the sales enquiry and the
 * gating that decides which card is yours. This was a move, not a
 * rewrite, so a regression here would be a mistake rather than a
 * redesign.
 *
 * ⚠️ THE NESTED DIALOGS STAY DIALOGS. CheckoutModal, ContactSalesModal
 * and the wallet-connect popup still layer over whatever is beneath
 * them — only the plan chooser became a page. Converting those too would
 * put a payment form on a route mid-transaction, which is a different
 * decision with a different blast radius.
 */

"use client";

import { useState, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { useSelector } from "react-redux";
import { Trans, useTranslation } from "react-i18next";
import { Check, CircleCheck } from "lucide-react";
import "./subscription-plans.css";
import { APP_NAME, APP_ICON_SRC } from "@/lib/brand";
import { BrandMark } from "@/components/brand-mark";
import { PLANS, planUsage } from "@/lib/billing/plans";
import { planButtonState } from "@/lib/billing/plan-button";
import { bestDiscount, hasInterval, usePlanPrices } from "@/lib/billing/plan-pricing";
import {
  BILLING_MONTHLY,
  BILLING_YEARLY,
  INTERVAL_LABELS,
  INTERVAL_PERIOD_SUFFIX,
} from "@/lib/billing/billing-interval";
import { BillingIntervalToggle } from "./billing-interval-toggle";
import { FirstMonthBadge } from "./first-month-badge";
import { firstMonthOffer, firstMonthOfferEnabled } from "@/lib/billing/first-month-offer";
import { rememberPendingUpgrade } from "@/lib/billing/pending-upgrade";
import { planStore, useUserPlan } from "@/lib/chat/plan-store";
import { useIsClient } from "@/lib/use-is-client";
import { useSessionHint } from "@/components/providers/session-hint";
import { authHref } from "@/lib/auth/auth-page";
import { ConnectToPay, useStripeCheckout } from "@/components/chat/checkout-gate";
import { CheckoutModal } from "@/components/chat/checkout-modal";
import { trackBeginCheckout } from "@/lib/analytics/gtm";
import { ContactSalesModal } from "@/components/chat/contact-sales-modal";
import { tm } from "@/lib/i18n/msg";

/**
 * @param {string|null} [requestedPlanId] - plan whose checkout opens on
 *   its own once the account's plan is known (the /subscription page's
 *   `?plan=`). Ignored for plans the account cannot buy.
 * @param {string} [homeHref] - makes the title a link there. Only the
 *   page passes it; inside the modal the title must not navigate away.
 */
export function SubscriptionPlans({
  requestedPlanId = null,
  homeHref,
  initialInterval = BILLING_MONTHLY,
} = {}) {
  const { t } = useTranslation("account");
  // The PAID plan, not the usable one: the "Active" badge is a billing
  // claim and must match what the account actually has.
  const { displayPlan: currentPlanId, subscription, status } = useUserPlan();
  /**
   * The period the reader is ACTUALLY billed on.
   *
   * ⚠️ UNDEFINED UNTIL THE SUBSCRIPTION LOADS, and that is deliberate
   * rather than defaulted to monthly. Guessing "month" while the answer
   * is still in flight would label the Yearly tab's card "Current Plan"
   * for a yearly subscriber for as long as the request takes — the
   * exact wrong-button bug, just briefer. A card with no answer yet
   * offers the upgrade, which is never wrong, only redundant.
   */
  const currentInterval = subscription?.interval;
  const authToken = useSelector((state) => state.auth.authToken);
  // "ready" alone can still be the signed-out answer from before the
  // session arrived, which reads as Free and would offer checkout for a
  // plan the account already has.
  const planKnown = Boolean(authToken) && status === "ready" && planStore.isFor(authToken);
  /**
   * Signed out (user, 2026-12-22): a guest has no plan, so no card is
   * theirs. The plan store answers "free" for a guest, which used to mark
   * the Free card "Current Plan" / Active for everyone; the Free card
   * offers Sign up instead.
   *
   * ⚠️ BEFORE HYDRATION THE SERVER'S SESSION HINT DECIDES, after it the
   * session itself. Redux knows the session at once on the client but
   * the server does not, so reading the token on the first render would
   * not match the server's HTML; the hint (the cookie the server saw)
   * does, and keeps a signed-in reader from seeing "Sign up" flash. Once
   * hydrated, no session means signed out — an expired cookie included —
   * as on the Home pricing cards (components/landing/plan-action.jsx).
   */
  const sessionHint = useSessionHint();
  const hydrated = useIsClient();
  const signedOut = hydrated ? !authToken : !sessionHint;

  /* The interval lives HERE rather than in a store because both places
     that show plans (the /subscription page and the modal) render this
     one component — so a single piece of local state already covers
     them, and a global would only add a value to keep in sync. */
  /* NOTE: the setter is deliberately NOT named after the global timer
     function, which it would shadow inside this component — a later
     edit reaching for a timeout would silently call this instead. */
  /* Seeded, not fixed: a reader who chose Yearly before signing in
     should come back to Yearly. Defaults to monthly for every caller
     that does not care. */
  const [billingInterval, setBillingInterval] = useState(initialInterval);
  const { prices, status: priceStatus } = usePlanPrices();
  /* ⚠️ A REQUESTED PLAN WAITS FOR THE PRICES. Until they arrive no
     yearly row exists, so the grid reads Monthly whatever ?interval=
     said; opening the checkout then put a Yearly choice on Monthly
     (measured: Home → Yearly → /subscription, 2026-12-21). */
  const pricesSettled = priceStatus === "ready" || priceStatus === "error";

  /* ⚠️ THE TOGGLE IS HIDDEN WHEN YEARLY IS NOT ACTUALLY FOR SALE — an
     older backend, a failed fetch, every yearly row disabled. Offering
     a period that resolves to no price would silently fall back to the
     monthly literal and advertise a yearly plan at the monthly rate. */
  const yearlyOffered = hasInterval(prices, BILLING_YEARLY);
  const savePercent = bestDiscount(prices, BILLING_YEARLY);
  // A period nobody sells must not stay selected if it disappears.
  const activeInterval = yearlyOffered ? billingInterval : BILLING_MONTHLY;

  /* The Home page Pricing look (user, 2026-12-21): ./subscription-plans.css.
     Markup and classes only; every value and handler below is unchanged. */
  const brand = (
    <>
      <BrandMark src={APP_ICON_SRC} className="h-6 w-6" />
      <span>{APP_NAME}</span>
    </>
  );

  return (
    <div className="sp" data-subscription-plans>
      <div className="sp-head">
        <div>
          {/* The app name still leads to the marketing site, as it did
              when it was the page title; now a small line over the
              Home page's pricing heading. */}
          {/* Only when asked for: the /subscription page sits under the
              Home header, whose logo already leads home (2026-12-22). */}
          {homeHref ? (
            <Link
              href={homeHref}
              aria-label={t("plans.homeAria", "{{appName}} home", { appName: APP_NAME })}
              className="sp-brand"
            >
              {brand}
            </Link>
          ) : null}
          <h1 className="sp-title">
            <Trans
              t={t}
              i18nKey="plans.title"
              defaults="Simple pricing. <em>One bill for every AI.</em>"
              components={{ em: <em /> }}
            />
          </h1>
          <p className="sp-sub">{t("plans.choose", "Choose the plan that’s right for you")}</p>
        </div>

        {yearlyOffered && (
          <BillingIntervalToggle
            value={activeInterval}
            onChange={setBillingInterval}
            savePercent={savePercent}
          />
        )}
      </div>

      <div className="sp-grid">
        {PLANS.map((plan) => (
          <PlanCard
            key={plan.id}
            plan={plan}
            currentPlanId={currentPlanId}
            currentInterval={currentInterval}
            interval={activeInterval}
            reserveOffer={firstMonthOfferEnabled() && activeInterval === BILLING_MONTHLY}
            signedOut={signedOut}
            autoOpen={planKnown && pricesSettled && plan.id === requestedPlanId}
          />
        ))}
      </div>
    </div>
  );
}

/**
 * One plan card.
 *
 * The call to action is DERIVED from the user's plan rather than baked
 * into the plan list — the free card used to carry `currentPlan: true`
 * outright, so it claimed to be the current plan even for a subscriber.
 */
function PlanCard({
  plan,
  currentPlanId,
  currentInterval,
  interval = BILLING_MONTHLY,
  reserveOffer = false,
  autoOpen = false,
  signedOut = false,
}) {
  const { t } = useTranslation("account");
  const {
    name: title,
    period = "",
    subtitle,
    buttonPrimary,
    highlight,
    features,
    contactSales,
  } = plan;

  /**
   * Price comes from GET /subscriptions/plans — what Stripe actually
   * charges — with the literal in plans.js as the fallback.
   *
   * The fallback is the point: a failed fetch must not blank the card or
   * leave a plan with no price, and the literal is at worst yesterday's
   * correct number rather than no number at all. Free has no live price
   * by design (the API prices it at $1 with a placeholder id) and its
   * `tier` is null, so it always falls through to its literal "$0".
   */
  const { prices } = usePlanPrices();
  /**
   * ⚠️ A TIER ALONE NO LONGER NAMES A PRICE. There are two live rows per
   * tier — $20/month and $216/year for Pro — so the lookup needs both
   * keys. Reading `prices[tier]` as a string is what put the annual
   * figure under a "per month" label on the live page.
   */
  /**
   * The period THIS purchase is on.
   *
   * ⚠️ SEEDED FROM THE GRID, NOT SLAVED TO IT. The pill above the cards
   * sets what checkout opens on; the choice inside the popup can then
   * override it for this one purchase without re-pricing all nine cards
   * behind the overlay, which would be a surprising thing to watch
   * happen through a backdrop. Re-seeded every time the popup opens
   * (see the open handler below), so a reader who closes it, moves the
   * grid pill and reopens gets what the pill now says.
   */
  const [checkoutInterval, setCheckoutInterval] = useState(interval);

  /* Whether THIS tier has a yearly row. The grid's pill asks the same
     question across every tier (hasInterval); here it has to be per
     plan, because a tier with no annual price must not be offered one
     in its own checkout even while another tier has it. */
  const yearlyBuyable = Boolean(
    prices[plan.tier]?.[BILLING_MONTHLY] && prices[plan.tier]?.[BILLING_YEARLY],
  );

  /* Everything the popup prices itself from follows the popup's own
     period; the CARD keeps following the grid's. */
  const live = prices[plan.tier]?.[checkoutInterval] ?? null;
  const cardLive = prices[plan.tier]?.[interval] ?? null;
  const price = live?.price ?? plan.price;

  /* The period follows the chosen interval, but ONLY for a plan that is
     actually priced per period. Free carries no `period` of its own and
     must not acquire one: "$0 per year" invents a billing cycle for
     something that is never billed. */
  const periodSuffix = INTERVAL_PERIOD_SUFFIX[checkoutInterval];
  const periodLabel = period
    ? periodSuffix ? tm(t, periodSuffix) : period
    : period;
  /* What the CARD prints, which is the grid's period — the popup is
     closed most of the time, and a card that re-priced itself because
     of a choice made inside an overlay would be changing behind it. */
  const cardPrice = cardLive?.price ?? plan.price;
  const cardPeriodSuffix = INTERVAL_PERIOD_SUFFIX[interval];
  const cardPeriodLabel = period ? (cardPeriodSuffix ? tm(t, cardPeriodSuffix) : period) : period;

  /* What the yearly card strikes through — the undiscounted annual
     figure the API reports, present only when it really is higher. */
  const listPrice = cardLive?.listPrice ?? null;

  // Passed on so the checkout modal's "Pay …" label follows the same
  // resolved value instead of re-reading the stale literal.
  const pricedPlan =
    price === plan.price && periodLabel === period
      ? plan
      : { ...plan, price, period: periodLabel };

  // Buyable = the API sells this tier and we route it through checkout.
  // Free is the only plan with no tier, so it is the only one that is
  // never purchasable. Enterprise joined Pro and Pro+ here on 2026-11-14.
  const { purchasable, currentPlan: ownPlan, switchInterval, included, noSwitch } = planButtonState({
    plan,
    currentPlanId,
    currentInterval,
    interval,
  });
  /* A guest has no plan: no card is current or Active for them, and
     Free — the plan nobody buys — is where they sign up (user,
     2026-12-22). Signed in, nothing here changes. */
  const currentPlan = ownPlan && !signedOut;
  const signUp = signedOut && !plan.tier;
  /* The first-month offer (display only, lib/billing/first-month-offer.js):
     monthly cards of a plan the reader does not already pay for. */
  const offer = firstMonthOffer({ tier: plan.tier, interval, regularPrice: cardPrice, isCurrentPlan: currentPlan });

  const buttonText = signUp
    ? t("plans.button.signUp", "Sign up")
    : currentPlan
      ? t("plans.button.current", "Current Plan")
      : switchInterval
        ? t("plans.button.switchTo", "Switch to {{interval}}", { interval: tm(t, INTERVAL_LABELS[interval]) })
        : included
          ? t("plans.button.planName", "{{plan}} Plan", { plan: title })
          : contactSales
            ? t("plans.button.contactSales", "Contact Sales")
            : t("plans.button.upgradeTo", "Upgrade to {{plan}}", { plan: title });

  // Called unconditionally (hook rules); it does nothing until `start`
  // runs, which only the paid plans wire up.
  // The API takes the gateway tier ("PRO" / "PRO+" / "ENTERPRISE"),
  // which every plan already carries — see lib/billing/plans.js.
  const checkout = useStripeCheckout({ tier: plan.tier, interval: checkoutInterval });
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [contactOpen, setContactOpen] = useState(false);
  const [contactSent, setContactSent] = useState(false);

  // Once per page load: closing the checkout must not reopen it. `plan` is
  // dropped from the URL so a reload doesn't either.
  const autoOpened = useRef(false);
  const canBuy = purchasable && !included && !currentPlan && !noSwitch && checkout.signedIn;
  useEffect(() => {
    if (!autoOpen || !canBuy || autoOpened.current) return;
    autoOpened.current = true;
    /* As the button does: open on what the grid says NOW, not on the
       period this card was first rendered with. */
    setCheckoutInterval(interval);
    setCheckoutOpen(true);
    trackBeginCheckout({ tier: plan.tier, interval, price: prices[plan.tier]?.[interval]?.price ?? plan.price });
    const url = new URL(window.location.href);
    url.searchParams.delete("plan");
    window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
  }, [autoOpen, canBuy, interval, prices, plan.tier, plan.price]);

  // `!currentPlan` guards the primary arm as well as the branch above:
  // every paid plan sets buttonPrimary (Pro, Pro+ and — since it became
  // self-serve — Enterprise), so without it the plan the user already
  // owns keeps full accent styling and still reads as a live call to
  // action even once the click is gone.
  /* Home page Pricing's buttons (./subscription-plans.css): the featured
     plan orange, the other paid plans ink, anything with nothing to buy
     muted ("off"), the rest plain. Same conditions as before. */
  const buttonClass = `sp-btn ${
    buttonPrimary && !included && !currentPlan && !noSwitch
      ? highlight ? "acc" : "ink"
      : currentPlan || included || noSwitch
        ? "off"
        : "ghost"
  }`;

  return (
    <article className={`sp-card${highlight ? " feat" : ""}`} data-plan-card={plan.id}>
      <div className="sp-pn">
        <div className="sp-pn-row">
          <h3>{title}</h3>
          {/* The Home page's "Popular" tag, on the same card it marks
              there (`highlight` in lib/billing/plans.js). */}
          {highlight && <span className="sp-tag">{t("plans.popular", "Popular")}</span>}
          {/* States the active plan on the CARD, not just in the button
              label — the button is disabled and muted, which reads as
              unavailable rather than as "yours". */}
          {currentPlan && (
            <span className="sp-tag act">
              {t("plans.active", "Active")}
            </span>
          )}
        </div>
        {/* Subtitle under the plan name, above the price (user, 2026-12-14).
            min-height holds two lines so the prices line up across the cards. */}
        <p>{tm(t, subtitle)}</p>
      </div>
      <div className="sp-pp">
        {/* First-month offer (user, 2026-12-16): the "N% off your first
            month" pill above the price, the offer price with "first month"
            beside it, then "Then $12.99/month" under it. A card with no
            offer (Free, your own plan) keeps invisible copies of the pill
            and the "Then" line while other cards show them, so the prices
            and buttons line up. */}
        {(offer || reserveOffer) && (
          <div className={offer ? undefined : "invisible"} aria-hidden={offer ? undefined : true}>
            <FirstMonthBadge percent={offer ? offer.percent : 0} />
          </div>
        )}
        <p className="sp-amt">
          {/* The undiscounted annual price, struck through. Rendered
              only when the API reports one that is genuinely higher, so
              a tier sold at full price shows a single clean figure
              rather than the same number twice. */}
          {listPrice && <span data-plan-list-price>{listPrice}</span>}
          <span data-plan-price>{offer ? offer.price : cardPrice}</span>
          {/* No currency code: the label is now "/Month" or "/Year" on
              its own, and printing the code in front of it would read
              "USD/Month". See INTERVAL_PERIOD_SUFFIX. */}
          <span data-plan-period>
            {offer ? t("plans.firstMonth.suffix", "first month") : cardPeriodLabel}
          </span>
        </p>
        {(offer || reserveOffer) && (
          <p
            data-plan-then={offer ? "" : undefined}
            aria-hidden={offer ? undefined : true}
            className={`sp-billed${offer ? "" : " invisible"}`}
          >
            {t("plans.firstMonth.thenMonth", "Then {{price}}/month", { price: offer?.regular ?? cardPrice })}
          </p>
        )}
      </div>

      {/* Paid plans go through Stripe. The plan the user is ALREADY
          on, and anything included in it, have nothing to buy and stay
          presentational. (A plan carrying `contactSales` would land
          here too; none does today — see lib/billing/plans.js.)

          ⚠️ `currentPlan` belongs in this condition, not only on the
          `disabled` prop below. `included` is false by construction
          for the current plan (it is defined as !currentPlan && …), so
          testing `included` alone let the current plan fall through to
          the checkout branch — where it rendered a button labelled
          "Current Plan" wired to open checkout. It only showed on Pro
          and Pro+: Free and — at the time — Enterprise were caught by
          `!purchasable`, which is why a Pro+ subscriber was the one to
          hit it. Enterprise is purchasable now, so it reaches this
          branch too and the same `currentPlan` guard protects it. */}
      <div className="sp-act">
        {signUp ? (
          /* Signed out: the header's Sign up, on the Free card — the
             sign-in page in sign-up wording, with no `from`, so the new
             account lands where every sign-up from the marketing pages
             does (AFTER_SIGN_IN, lib/auth/after-sign-in.js). */
          <Link href={authHref(null, { signup: true })} rel="nofollow" className={buttonClass} data-plan-signup>
            {buttonText}
          </Link>
        ) : noSwitch ? (
          /* Yearly subscriber on the Monthly tab: no "Switch to
             Monthly"; the card says which period they are on. */
          <button type="button" disabled className={buttonClass}>
            {t("plans.button.currentInterval", "Current Plan ({{interval}})", {
              interval: tm(t, INTERVAL_LABELS[currentInterval]),
            })}
          </button>
        ) : !purchasable || included || currentPlan ? (
          <>
            {/* A plan carrying `contactSales` opens an enquiry form
                rather than checkout. ⚠️ NO PLAN SETS IT TODAY —
                Enterprise did until 2026-11-14 — so in practice
                everything reaching this branch (Free, the current plan,
                anything included in it) has nothing to do and stays
                inert. The handler and the modal below are kept because
                the flag still works for whatever needs it next. */}
            <button
              type="button"
              onClick={contactSales && !currentPlan ? () => setContactOpen(true) : undefined}
              disabled={currentPlan || included}
              className={buttonClass}
            >
              {buttonText}
            </button>
            {contactOpen && (
              <ContactSalesModal
                onClose={() => setContactOpen(false)}
                // Success closes the modal, so the confirmation has to be
                // raised out here — the modal is unmounted by then.
                onSuccess={() => {
                  setContactOpen(false);
                  setContactSent(true);
                }}
              />
            )}
            <ContactSentToast
              open={contactSent}
              onDone={() => setContactSent(false)}
            />
          </>
        ) : checkout.signedIn ? (
          <>
            {/* Opens the payment-method chooser rather than going
                straight to Stripe. The card path inside it is the same
                `checkout` object this card owns, so the hook — and the
                session it creates — is unchanged. */}
            <button
              type="button"
              onClick={() => {
                /* Opens on whatever the grid's pill says NOW, not on
                   whatever was chosen inside the popup last time. */
                setCheckoutInterval(interval);
                setCheckoutOpen(true);
                /* Marketing's begin_checkout (lib/analytics/gtm.js): once
                   per opening, at the price Stripe charges today. */
                trackBeginCheckout({ tier: plan.tier, interval, price: cardPrice });
              }}
              className={buttonClass}
            >
              {buttonText}
            </button>
            {checkoutOpen && (
              <CheckoutModal
                plan={pricedPlan}
                checkout={checkout}
                /* ⚠️ ONLY PASSED WHEN YEARLY IS GENUINELY FOR SALE.
                   The modal hides the whole block when there is no
                   setter, which is the same judgement the grid's
                   pill already makes — offering a period that
                   resolves to no price would fall back to the
                   monthly literal and advertise a yearly plan at the
                   monthly rate.
                   ⚠️ A "SWITCH TO …" BUTTON SHOWS ONLY ITS OWN PERIOD,
                   read-only. The reader already owns this tier on the
                   other period, so offering that period here would
                   start a checkout for the plan they already pay for. */
                {...(yearlyBuyable && switchInterval
                  ? { interval: checkoutInterval, intervalPrices: prices[plan.tier], intervalLocked: true }
                  : yearlyBuyable
                  ? {
                      interval: checkoutInterval,
                      intervalPrices: prices[plan.tier],
                      onIntervalChange: (next) => {
                        setCheckoutInterval(next);
                        /* ⚠️ THE OLD ERROR DOES NOT BELONG TO THE NEW
                           PRICE. A failed attempt leaves its message
                           on screen; without this it would sit under
                           a figure it was never about, reading as a
                           rejection of the period just chosen. */
                        checkout.reset();
                      },
                    }
                  : {})}
                onClose={() => {
                  setCheckoutOpen(false);
                  // Drop any error from the closed attempt, so
                  // reopening starts clean instead of showing a stale
                  // failure from a previous try.
                  checkout.reset();
                }}
              />
            )}
          </>
        ) : (
          // Signed out: no Stripe call — this opens the existing wallet
          // connect modal instead.
          <ConnectToPay
            className={buttonClass}
            /* The note that survives the sign-in and the page load
               after it, so /chat can reopen THIS plan's checkout
               rather than asking them to choose again. */
            onBeforeConnect={() =>
              rememberPendingUpgrade({ planId: plan.id, interval })
            }
          >
            {buttonText}
          </ConnectToPay>
        )}
      </div>

      {/* The usage line above the bullets, the same one the landing
          pricing cards show: credits from the monthly row (a yearly row
          carries the year's total), else the PLANS fallback. */}
      {plan.usage ? (
        <p className="sp-pinc">
          {tm(t, planUsage(plan, prices[plan.tier]?.[BILLING_MONTHLY]?.credits ?? null))}
        </p>
      ) : null}
      <ul className="sp-pf2">
        {features.map((feature) => (
          <li key={feature.text.key}>
            <span className="sp-check" aria-hidden>
              <Check />
            </span>
            <span>
              {feature.strong ? <b>{tm(t, feature.text)}</b> : tm(t, feature.text)}
              {feature.subtext && <small>{tm(t, feature.subtext)}</small>}
            </span>
          </li>
        ))}
      </ul>
    </article>
  );
}

/**
 * Confirmation that the enquiry reached the sales endpoint.
 *
 * Portalled and styled to match the share toast in
 * components/layout/app-header.jsx rather than introducing a second
 * toast look — there is no shared toast system, and inventing one for a
 * single message would be more change than this needs.
 */
function ContactSentToast({ open, onDone }) {
  const { t } = useTranslation("account");
  const isClient = useIsClient();

  useEffect(() => {
    if (!open) return undefined;
    const timer = setTimeout(onDone, 5000);
    return () => clearTimeout(timer);
  }, [open, onDone]);

  if (!isClient || !open) return null;

  return createPortal(
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 top-6 z-[500] flex justify-center px-4"
    >
      <div className="flex max-w-[min(28rem,100%)] items-start gap-3 rounded-2xl border border-black/10 bg-white px-5 py-4 text-neutral-900 shadow-2xl animate-in fade-in slide-in-from-top-2 duration-200">
        <CircleCheck className="mt-0.5 h-5 w-5 shrink-0" strokeWidth={1.75} />
        <div className="min-w-0">
          <p className="text-[15px] font-bold leading-snug">{t("plans.contactSent.title", "Request received")}</p>
          <p className="mt-0.5 text-[15px] leading-snug text-neutral-700">
            {t("plans.contactSent.body", "Thank you. Our sales team will contact you by email shortly.")}
          </p>
        </div>
      </div>
    </div>,
    document.body,
  );
}
