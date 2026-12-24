"use client";

/**
 * The Pro price tag for the AI Tools pages: the same hanging price card the landing page shows
 * under Sign up (components/landing/sections/header.jsx), swinging from the top bar's right end.
 * It replaces the old "Go Pro" pill and its card.
 *
 * It shows Pro's monthly price, as the subscription page's Pro card does: "Upgrade to Pro,
 * Starting at $12.99, Per month", or, while NEXT_PUBLIC_FIRST_MONTH_OFFER_ENABLED is on, the
 * first-month offer (lib/billing/first-month-offer.js): "Upgrade to Pro, Save 23%, $9.99, Your
 * first month, Then $12.99/month".
 *
 * Shown only to people without a paid plan (guests and Free), and only when the plans API has
 * answered with a monthly Pro price: there is no number to fall back on that would not risk
 * being wrong. Clicking it opens the landing page's comparison card (eight separate AI
 * subscriptions struck out against HeyOpen Pro, monthly); its "See plans" button goes to the
 * plans page (/subscription) for a signed-in reader and the sign-in page for a guest. The × on the tag
 * hides it for the rest of the browser session.
 *
 * It hangs from the header (app-header.jsx makes the header `relative`), so it scrolls away
 * with the bar. Styles: .th-hang in tools-hub.css.
 */

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { openLoginModal } from "@/lib/auth/login-modal";
import { openSubscriptionPage } from "@/lib/billing/subscription-nav";
import { BILLING_MONTHLY } from "@/lib/billing/billing-interval";
import { firstMonthOffer } from "@/lib/billing/first-month-offer";
import { usePlanPrices } from "@/lib/billing/plan-pricing";
import { useUserPlan } from "@/lib/chat/plan-store";
import { useSendGate } from "@/lib/chat/send-gate";
import { LogoSymbols } from "@/components/landing/sections/sprite";


const DISMISS_KEY = "th-hang-dismissed";

/** The separate subscriptions the landing page compares against (components/landing/sections/pricing.jsx). */
const SEPARATE = [
  ["ChatGPT Plus", 20, "#CDEBDD", null, "lg-openai"],
  ["Claude Pro", 20, "#F7DCCB", "#D97757", "lg-claude"],
  ["Gemini Pro", 20, "#D6E3FA", "#4285F4", "lg-gemini"],
  ["Grok", 30, "#E4E1DD", null, "lg-grok"],
  ["Midjourney", 30, "#E5DCF8", null, "lg-midjourney"],
  ["Perplexity Pro", 20, "#CFE8EC", "#20808D", "lg-perplexity"],
  ["GitHub Copilot", 10, "#ECE5D3", null, "lg-copilot"],
  ["Runway", 15, "#F8D8E5", null, "lg-runway"],
];
const SEPARATE_TOTAL = SEPARATE.reduce((n, [, price]) => n + price, 0);

const noopSubscribe = () => () => {};
const useIsClient = () =>
  useSyncExternalStore(
    noopSubscribe,
    () => true,
    () => false,
  );

/**
 * Pro's monthly price for the tag, or null with no monthly Pro price.
 * `price` is what the tag shows ("12.99", or the first-month "9.99"); `regular` is the
 * monthly price ("12.99"); `percent` is the first-month saving, null when the offer is off.
 */
export function monthlyOffer(prices, enabled) {
  const month = prices?.PRO?.[BILLING_MONTHLY];
  const regular = Number(String(month?.price ?? "").replace(/[^0-9.]/g, ""));
  if (!Number.isFinite(regular) || regular <= 0) return null;
  const first = firstMonthOffer({ tier: "PRO", interval: BILLING_MONTHLY, regularPrice: month.price, ...(enabled === undefined ? {} : { enabled }) });
  return {
    price: (first ? first.priceUsd : regular).toFixed(2),
    regular: regular.toFixed(2),
    percent: first ? first.percent : null,
  };
}

function dismissedBefore() {
  try {
    return sessionStorage.getItem(DISMISS_KEY) === "1";
  } catch {
    return false;
  }
}

export function UpgradeFlash() {
  const { t } = useTranslation(["tools", "home"]);
  const isClient = useIsClient();
  const { signedIn } = useSendGate();
  const { isUpgraded, status } = useUserPlan();
  const { prices } = usePlanPrices();
  const [hidden, setHidden] = useState(false);
  const [card, setCard] = useState(false);
  const [away, setAway] = useState(false);
  const cardRef = useRef(null);
  const tagRef = useRef(null);

  /* Only at the top of the page, like the landing page: it never covers content while reading. */
  useEffect(() => {
    const onScroll = (e) => {
      const t = e.target;
      const top = t === document ? window.scrollY : t.tagName === "MAIN" ? t.scrollTop : null;
      if (top !== null) setAway(top > 140);
    };
    document.addEventListener("scroll", onScroll, { capture: true, passive: true });
    return () => document.removeEventListener("scroll", onScroll, { capture: true });
  }, []);

  useEffect(() => {
    if (!card) return undefined;
    const onKey = (e) => e.key === "Escape" && setCard(false);
    const onDown = (e) => {
      if (!cardRef.current?.contains(e.target) && !tagRef.current?.contains(e.target)) setCard(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onDown);
    };
  }, [card]);

  /* A paid plan is known once the plan has loaded; a guest has none to wait for. */
  const eligible = isClient && !isUpgraded && (!signedIn || status === "ready");
  const offer = monthlyOffer(prices);
  if (!eligible || !offer || hidden || dismissedBefore()) return null;

  const open = () => {
    setCard(false);
    if (signedIn) openSubscriptionPage();
    else openLoginModal();
  };
  const close = () => {
    try {
      sessionStorage.setItem(DISMISS_KEY, "1");
    } catch {
      /* private mode: it shows again on the next page, which is acceptable */
    }
    setHidden(true);
  };
  const aria = offer.percent
    ? t("home:hang.ariaFirstMonth", "Pro is ${{price}} for the first month, then ${{regular}} a month. Compare the price", { price: offer.price, regular: offer.regular })
    : t("home:hang.ariaMonthly", "Pro is ${{price}} a month. Compare the price", { price: offer.price });

  return (
    <>
      <span className={`th-hang${away ? " away" : ""}`} data-testid="upgrade-hang" ref={tagRef} style={card ? { visibility: "hidden" } : undefined}>
        <span className="th-hang-swing">
          <button
            type="button"
            className="th-hang-card"
            onClick={() => setCard(true)}
            aria-haspopup="dialog"
            aria-expanded={card}
            aria-label={aria}
          >
            {/* eslint-disable-next-line @next/next/no-img-element -- pre-sized WebP; the app does not use next/image */}
            <img src="/landing-v2/images/promo-octopus.webp" width={1000} height={565} alt="" />
            <b>{t("home:hang.upgrade", "Upgrade to Pro")}</b>
            {offer.percent ? <small className="th-hang-save">{t("home:hang.save", "Save {{discount}}%", { discount: offer.percent })}</small> : <small>{t("home:hang.startingAt", "Starting at")}</small>}
            <strong>{`$${offer.price}`}</strong>
            <small className="th-hang-per">{offer.percent ? t("home:hang.yourFirstMonth", "Your first month") : t("home:hang.perMonthLabel", "Per month")}</small>
            {offer.percent ? <small className="th-hang-then">{t("home:hang.thenMonth", "Then ${{price}}/month", { price: offer.regular })}</small> : null}
          </button>
          <button type="button" className="th-hang-x" onClick={close} aria-label={t("home:hang.close", "Close offer")}>
            ×
          </button>
        </span>
      </span>

      {card ? (
        <div className="th-offer" role="dialog" aria-labelledby="th-offer-h" ref={cardRef}>
          <svg aria-hidden="true" width="0" height="0" style={{ display: "none" }}>
            <LogoSymbols />
          </svg>
          <button type="button" className="th-offer-x" onClick={() => setCard(false)} aria-label={t("home:offer.close", "Close comparison")} autoFocus>
            ×
          </button>
          <h2 id="th-offer-h">{t("home:offer.title", "Paying separately")}</h2>
          <ul>
            {SEPARATE.map(([name, price, bg, color, logo], n) => (
              <li key={name} style={{ "--n": n }}>
                <span className="th-offer-logo" style={{ background: bg, color: color ?? "#0b0b0c" }}>
                  <svg aria-hidden="true">
                    <use href={`#${logo}`} />
                  </svg>
                </span>
                <s>{name}</s>
                <s className="th-offer-price">{`$${price}`}</s>
              </li>
            ))}
          </ul>
          <p className="th-offer-total">
            <span>{t("home:offer.count", "8 subscriptions")}</span>
            <s>{t("home:offer.total", "${{total}}/mo", { total: SEPARATE_TOTAL })}</s>
          </p>
          <div className="th-offer-ho">
            <span>
              {/* eslint-disable-next-line i18n/no-hardcoded-text -- product name */}
              <b>HeyOpen Pro</b>
              <small>{offer.percent ? t("home:offer.thenMonthly", "first month, then ${{price}}/mo", { price: offer.regular }) : t("home:offer.billedMonthly", "billed monthly")}</small>
            </span>
            <strong>
              {`$${offer.price}`}
              {/* The first-month price is a one-off, so it carries no "/mo". */}
              {offer.percent ? null : <em>{t("home:hang.perMonth", "/mo")}</em>}
            </strong>
          </div>
          <button type="button" className="th-offer-go" onClick={open}>
            {t("home:offer.cta", "See plans")}
          </button>
        </div>
      ) : null}
    </>
  );
}
