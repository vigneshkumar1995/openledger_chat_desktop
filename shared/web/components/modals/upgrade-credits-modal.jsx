"use client";

import { useState, useEffect, useId, useMemo, useRef } from "react";
import { Trans, useTranslation } from "react-i18next";
import { createPortal } from "react-dom";
import { useIsClient } from "@/lib/use-is-client";
import { X } from "lucide-react";
import { CheckoutModal } from "@/components/chat/checkout-modal";
import {
  amountFor,
  customRatePerCredit,
  formatUsd,
  maxCustomCredits,
  minCustomCredits,
  ensureTopUpOptions,
  reloadTopUpOptions,
  useTopUpOptions,
  useTopUpCheckout,
} from "@/lib/billing/top-up";
import { useDialogFocus } from "./use-dialog-focus";
import { openSubscriptionPage } from "@/lib/billing/subscription-nav";
import { useTopUpAccess } from "@/lib/billing/top-up-access";
import { SHEET_SCROLL, SHEET_TALL, sheetOverlay, sheetPanel, useSheetExit } from "@/components/ui/sheet";

const CUSTOM = "custom";

/**
 * The top-up window — or, for a Free account, the plans PAGE.
 *
 * ⚠️ THE SAFETY NET FOR "FREE USERS CANNOT TOP UP" (2026-12-11). Every
 * visible Top Up control already turns into Upgrade for Free accounts
 * (see lib/billing/top-up-access.js); this catches any path that still
 * opens the top-up window, so none can sell them a pack. While the plan
 * is loading it stays the top-up window — "pending" is not Free.
 */
export function UpgradeCreditsModal({ isOpen, onClose }) {
  const access = useTopUpAccess();
  if (access === "upgrade") return <GoToPlans isOpen={isOpen} onClose={onClose} />;
  return <TopUpModal isOpen={isOpen} onClose={onClose} />;
}

/**
 * A Free account's "Top Up": hand the open over to /subscription and
 * report this window closed, so the caller's state is not left "open".
 * Once per opening — a ref, so React's Strict Mode re-run of the effect
 * does not push the page twice.
 */
function GoToPlans({ isOpen, onClose }) {
  const sent = useRef(false);
  useEffect(() => {
    if (!isOpen) {
      sent.current = false;
      return;
    }
    if (sent.current) return;
    sent.current = true;
    onClose?.();
    openSubscriptionPage();
  }, [isOpen, onClose]);
  return null;
}

function TopUpModal({ isOpen, onClose }) {
  const mounted = useIsClient();
  const { t } = useTranslation("app");
  // null until the reader picks one; the first pack stands in, so there
  // is no setState-in-effect when the catalogue arrives.
  const [chosenId, setChosenId] = useState(null);
  const [customCredits, setCustomCredits] = useState("");
  const [quantity, setQuantity] = useState(1);
  const [autoRefill, setAutoRefill] = useState(false);
  const [customPriceOpen, setCustomPriceOpen] = useState(false);
  const [checkoutOpen, setCheckoutOpen] = useState(false);

  const { options, creditsPerUsd, maxUsd, status } = useTopUpOptions();
  const panelRef = useRef(null);
  const titleId = useId();
  useDialogFocus(panelRef, mounted && isOpen);
  // A bottom sheet on a phone (components/ui/sheet.jsx): Escape, the scrim
  // and the X slide it down first.
  const { closing, close: dismiss } = useSheetExit(onClose);

  /**
   * ⚠️ THE FETCH BELONGS TO OPENING, NOT TO MOUNTING. This component is
   * mounted by the account menu whether or not the panel is open, so
   * asking for the packs at mount asked for them on every page load —
   * and before sign-in that is a 401 in the console for something
   * nobody tried to do. ensureTopUpOptions() is a no-op after the first
   * open and while signed out.
   */
  useEffect(() => {
    if (isOpen) ensureTopUpOptions();
  }, [isOpen]);

  const selectedId = chosenId ?? options[0]?.id ?? null;
  const selected = selectedId === CUSTOM ? null : options.find((o) => o.id === selectedId) || null;
  const rate = useMemo(
    () => customRatePerCredit(options, creditsPerUsd),
    [options, creditsPerUsd],
  );
  /**
   * The ceiling the custom field enforces.
   *
   * ⚠️ IT FOLLOWS THE RATE, so the field and the price can never
   * disagree about what the backend will take — see maxCustomCredits.
   */
  const maxCredits = useMemo(() => maxCustomCredits(rate, maxUsd), [rate, maxUsd]);

  /**
   * ⚠️ THIS IS THE NUMBER THAT IS CHARGED, and the only one shown.
   * The screen used to add an 18% "VAT/GST/Sales taxes" line and call
   * the sum "Charged today" while the Stripe popup paid the pre-tax
   * figure — one purchase, two different totals on two screens. Tax is
   * Stripe's to compute on its own page, so the line is gone.
   */
  const basePrice = amountFor({
    option: selectedId === CUSTOM ? null : selected,
    customCredits: selectedId === CUSTOM ? customCredits : 0,
    quantity,
    rate,
  });

  // Above the early return: hooks cannot be called conditionally.
  const topUp = useTopUpCheckout({ amountUsd: basePrice });

  useEffect(() => {
    const handleEscape = (e) => {
      // The checkout popup sits on top of this one; Escape belongs to
      // whichever is in front, so it must not close the screen beneath.
      if (e.key === "Escape" && !checkoutOpen) dismiss();
    };
    if (isOpen) {
      document.addEventListener("keydown", handleEscape);
      document.body.style.overflow = "hidden";
    }
    return () => {
      document.removeEventListener("keydown", handleEscape);
      document.body.style.overflow = "auto";
    };
  }, [checkoutOpen, isOpen, dismiss]);

  if (!mounted || !isOpen) return null;

  const handlePackSelect = (id) => {
    if (id === CUSTOM) {
      setCustomPriceOpen(true);
      return;
    }
    setChosenId(id);
    setCustomCredits("");
    setQuantity(1);
  };

  const creditsLabel =
    selectedId === CUSTOM
      ? (customCredits ? Number(customCredits).toLocaleString() : "0")
      : (selected?.credits ?? 0).toLocaleString();

  return createPortal(
    <div 
      className={`fixed inset-0 z-[300] flex items-center justify-center bg-overlay/60 backdrop-blur-sm p-4 sm:p-6 animate-in fade-in duration-200 ${sheetOverlay(closing)}`}
      onClick={dismiss}
    >
      {/* sm:max-h-[92vh] is load-bearing: with `sm:h-auto` and no cap the
          panel grew to its content (~880px) and simply overflowed a
          shorter viewport, putting the close button off-screen above it.
          Capping it makes the panel scroll internally instead, which is
          also what lets the sticky close button work. */}
      <div 
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={`relative flex w-full max-w-xl flex-col overflow-y-auto custom-scrollbar rounded-2xl border border-line bg-surface text-ink shadow-2xl outline-none h-[90vh] sm:h-auto sm:max-h-[92vh] ${sheetPanel(closing)} ${SHEET_TALL}`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Sticky, not absolute: this panel is the scroll container, so
            an absolutely-positioned button scrolls out of view with the
            content. `h-0` keeps it out of the layout. */}
        <div className="sticky top-0 z-30 flex h-0 justify-end">
          <button
            onClick={dismiss}
            className="mr-4 mt-4 flex h-8 w-8 cursor-pointer items-center justify-center rounded-full text-muted transition hover:bg-raised hover:text-ink"
            aria-label={t("common:actions.close", "Close")}
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-8 pb-6">
          <h2 id={titleId} className="text-2xl font-bold text-ink mb-3">{t("credits.buy.title", "Buy extra credits")}</h2>
          <p className="text-sm text-muted mb-6 leading-relaxed">
            <Trans
              t={t}
              i18nKey="credits.buy.intro"
              defaults="Extra credits expire after 3 years. They work with <strong>any active subscription</strong>, and are used after your regular credits run out."
              components={{ strong: <span className="font-semibold text-ink" /> }}
            />
          </p>

          {/* `idle` is the frame between opening and the effect firing;
              drawn as loading, because an empty panel would otherwise
              flash where the packs are about to be. */}
          {(status === "loading" || status === "idle") && (
            <div className="border border-line rounded-xl overflow-hidden mb-6 bg-surface">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="flex items-center gap-3 border-b border-line p-4 last:border-b-0">
                  <div className="h-4 w-4 shrink-0 animate-pulse rounded-full bg-raised" />
                  <div className="flex-1 space-y-2">
                    <div className="h-3.5 w-40 animate-pulse rounded bg-raised" />
                    <div className="h-3 w-24 animate-pulse rounded bg-raised" />
                  </div>
                </div>
              ))}
            </div>
          )}

          {status === "error" && (
            <div className="mb-6 flex flex-col items-start gap-3 rounded-xl border border-danger/30 bg-danger/5 p-4">
              <p className="text-sm text-danger" role="alert">
                {t("credits.buy.loadError", "We couldn’t load the credit packs. Please try again.")}
              </p>
              <button
                type="button"
                onClick={reloadTopUpOptions}
                className="rounded-full border border-line bg-surface px-3 py-1.5 text-xs font-semibold text-ink transition hover:bg-sunken cursor-pointer"
              >
                {t("settings.tryAgain", "Try Again")}
              </button>
            </div>
          )}

          {status === "ready" && options.length === 0 && (
            <div className="mb-6 rounded-xl border border-line bg-surface p-6 text-center">
              <p className="text-sm text-muted">{t("credits.buy.empty", "No credit packs are available right now.")}</p>
            </div>
          )}
          {options.length > 0 && (
            <div className="border border-line rounded-xl overflow-hidden mb-6 bg-surface">
              {options.map((option, i) => (
                <PackOption
                  key={option.id}
                  credits={option.credits}
                  price={formatUsd(option.amountUsd)}
                  selected={selectedId === option.id}
                  onSelect={() => handlePackSelect(option.id)}
                  last={i === options.length - 1}
                  // The stepper follows the SELECTION now. It used to be
                  // pinned to the 30,000 row, which cannot survive a
                  // catalogue the backend decides.
                  quantity={quantity}
                  setQuantity={setQuantity}
                />
              ))}
              <div
                className="border-t border-line p-4 flex items-center justify-between cursor-pointer hover:bg-raised transition"
                onClick={() => handlePackSelect(CUSTOM)}
              >
                <div className="flex items-center gap-3">
                  <div className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 ${
                    selectedId === CUSTOM ? 'border-accent' : 'border-line-strong'
                  }`}>
                    {selectedId === CUSTOM && <div className="w-2 h-2 rounded-full bg-accent" />}
                  </div>
                  <span className="font-semibold text-sm text-ink">{t("credits.buy.customAmount", "Custom amount")}</span>
                </div>
                {/* Grouped like every other figure on this screen:
                    "10000 credits" was the only number here printed
                    without its separators. */}
                {selectedId === CUSTOM && (
                  <span className="text-xs text-muted font-medium">
                    {t("settings.billing.creditsAmount", "{{amount}} credits", { amount: (Number(customCredits) || 0).toLocaleString() })}
                  </span>
                )}
              </div>
            </div>
          )}

          {/* <button className="text-accent text-sm font-medium mb-6 hover:underline flex items-center gap-1 cursor-pointer">
            Add a promo code <span className="text-[10px]">&#9662;</span>
          </button> */}

          {/* <div className="space-y-3.5 mb-6 border-b border-line pb-6 text-sm">
            <div className="flex justify-between">
              <span className="text-muted">{creditsLabel} extra credits</span>
              <span className="font-medium text-ink">{formatUsd(basePrice)}</span>
            </div>
          </div> */}

          <div className="flex justify-between font-bold text-lg mb-2 px-2 text-ink">
            <span>{t("credits.buy.extraCredits", "{{amount}} extra credits", { amount: creditsLabel })}</span>
            <span>{formatUsd(basePrice)}</span>
          </div>

          {/* <label className="flex items-start gap-3 cursor-pointer mb-6 select-none">
            <input 
              type="checkbox" 
              className="mt-0.5 shrink-0 w-4 h-4 rounded border-line-strong text-accent focus:ring-accent bg-transparent"
              checked={autoRefill}
              onChange={(e) => setAutoRefill(e.target.checked)}
            />
            <span className="text-xs text-ink leading-relaxed">
              Automatically add {creditsLabel} extra credits when your balance falls below 5,000. You
              can turn this off anytime.
            </span>
          </label> */}
        </div>

        <div className="p-6 pt-0 mt-auto">
          <button
            type="button"
            onClick={() => setCheckoutOpen(true)}
            disabled={!(basePrice > 0)}
            className="w-full py-3 rounded-xl bg-accent hover:bg-accent-hover text-on-accent font-semibold transition cursor-pointer shadow-sm disabled:cursor-not-allowed disabled:opacity-50"
          >
            {t("credits.buy.confirm", "Confirm Purchase")}
          </button>
        </div>
      </div>

      {/* The SAME popup the subscription flow uses — it takes any
          checkout-shaped object, so this hands it the top-up one, with
          all three rails. `recurring={false}`: this buys credits once,
          so the panels' renewal warnings do not apply to it. */}
      {checkoutOpen && (
        <CheckoutModal
          plan={{ name: t("credits.buy.extraCredits", "{{amount}} extra credits", { amount: creditsLabel }), price: formatUsd(basePrice), period: "" }}
          checkout={topUp}
          recurring={false}
          onClose={() => {
            setCheckoutOpen(false);
            // Drop any error from the closed attempt, so reopening
            // starts clean instead of showing a stale failure.
            topUp.reset();
          }}
        />
      )}

      {/* ⚠️ MOUNTED ON OPEN, NOT KEPT MOUNTED AND HIDDEN. Its own
          state is then fresh every time, which is what lets the field
          start from the amount on screen without an effect writing
          state on open (the compiler rejects that, rightly — it is a
          cascading render). */}
      {customPriceOpen && (
      <CustomPriceModal 
        max={maxCredits}
        current={customCredits}
        onClose={() => setCustomPriceOpen(false)}
        onConfirm={(val) => {
          setCustomCredits(val);
          setChosenId(CUSTOM);
          // Reset as the pack rows do. Quantity multiplies a REAL
          // charge, and custom has no stepper to show it — so a 3 left
          // over from another pack would treble this amount invisibly.
          setQuantity(1);
          setCustomPriceOpen(false);
        }}
      />
      )}
    </div>,
    document.body
  );
}

/**
 * @param {object} props
 * @param {number} props.max   most credits this order may ask for
 * @param {string} props.current what the custom pack is set to now, so
 *   reopening the dialog starts from the amount on screen rather than
 *   from an empty field.
 */
export function CustomPriceModal({ max, current = "", onClose, onConfirm }) {
  const { t } = useTranslation("app");
  const [val, setVal] = useState(() => (current ? String(current) : ""));
  const [clamped, setClamped] = useState(false);
  /* Whether to say "too small" yet: after the field is left or Enter is
     pressed, never while the reader is still typing 5 → 50 → 500. */
  const [touched, setTouched] = useState(false);
  const min = minCustomCredits(max);

  /**
   * ⚠️ THE CAP IS APPLIED HERE, NOT AT CONFIRM. Typing 50,001 and
   * being told so three screens later — under the Pay button, by the
   * payment API — is what this replaces. Entering more than the ceiling
   * leaves the ceiling in the field, and the line below says it happened
   * so a value changing under the cursor is explained rather than
   * mysterious.
   *
   * ⚠️ THE FIELD IS `type="text"`, AND THAT IS WHAT MAKES THIS WORK
   * AT ALL. A number input reports an EMPTY STRING whenever its contents
   * are invalid, so typing "e" after 108 — or pasting "1e5" — handed
   * this function "" and wiped the field: there was nothing to clean,
   * because the browser refused to pass the characters on. As text,
   * every keystroke and every paste arrives verbatim and can be judged
   * here. It also removes the spinner arrows, which belong to the
   * number type, without a line of CSS fighting them.
   *
   * ⚠️ A REJECTED INPUT KEEPS THE OLD VALUE; IT IS NOT REWRITTEN.
   * Stripping every non-digit looks tidier and quietly turns "1e5" into
   * "15" — a different number from the one that was pasted, charged
   * without anyone noticing. Separators are the exception: "1,250" and
   * "1 250" are how people write 1250, so those are formatting rather
   * than content. "-5" and "1.5" are refused outright, as they always
   * were (amountFor floored the first to $0.00 while the row read
   * "-5 credits"; the second is not a thing anyone can buy).
   */
  const onChange = (raw) => {
    const text = String(raw).replace(/[,\s_]/g, "");
    if (!text) {
      setVal("");
      setClamped(false);
      return;
    }
    // Not all digits — e, E, +, -, ., a letter, a symbol — means this
    // was not a number, so the field keeps what it had.
    if (!/^\d+$/.test(text)) return;
    const n = Number(text);
    if (!Number.isFinite(n)) return;
    if (n > max) {
      setVal(String(max));
      setClamped(true);
      return;
    }
    setVal(text);
    setClamped(false);
  };

  const amount = Number(val);
  /* ⚠️ THE MINIMUM IS ENFORCED AT CONFIRM, NOT WHILE TYPING (owner,
     2026-12-15: at least 500 credits). Reaching 500 means typing 5 and
     50 first, so the field cannot refuse those keystrokes; Confirm stays
     disabled, and confirm() refuses, until the amount is in range. */
  const valid = Number.isFinite(amount) && amount >= min && amount <= max;
  const tooLow = val !== "" && Number.isFinite(amount) && amount < min;
  const showLow = tooLow && touched;
  const confirm = () => {
    if (!valid) { setTouched(true); return; }
    onConfirm(String(amount));
  };
  const boxRef = useRef(null);
  const titleId = useId();
  useDialogFocus(boxRef, true);
  const { closing, close: dismiss } = useSheetExit(onClose);

  return createPortal(
    <div 
      className={`fixed inset-0 z-[400] flex items-center justify-center bg-overlay/60 backdrop-blur-sm p-4 animate-in fade-in duration-200 ${sheetOverlay(closing)}`}
      onClick={dismiss}
    >
      <div 
        ref={boxRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={`relative flex flex-col w-full max-w-sm rounded-2xl bg-surface text-ink shadow-2xl border border-line p-6 outline-none ${sheetPanel(closing)} ${SHEET_SCROLL}`}
        onClick={(e) => e.stopPropagation()}
      >
        <h3 id={titleId} className="text-lg font-bold text-ink mb-2">{t("credits.custom.title", "Enter a custom amount")}</h3>
        <p className="text-xs text-muted mb-4">{t("credits.custom.description", "Enter the number of credits you’d like to purchase.")}</p>
        {/* `text`, not `number`: see onChange above for why, and for what
            the spinner arrows cost. inputMode still raises the numeric
            keypad on a phone, and the line below states the ceiling that
            `max` used to carry. */}
        <input 
          type="text"
          inputMode="numeric"
          pattern="[0-9]*"
          autoComplete="off"
          value={val}
          onChange={(e) => onChange(e.target.value)}
          onBlur={() => setTouched(true)}
          onKeyDown={(e) => {
            if (e.key === "Enter") { e.preventDefault(); confirm(); }
          }}
          aria-describedby="custom-credits-limit"
          aria-invalid={showLow || undefined}
          data-testid="custom-credits-input"
          placeholder={t("credits.custom.placeholder", "For example, {{amount}}", { amount: Math.min(5000, max).toLocaleString() })}
          autoFocus
          className={`w-full bg-sunken border rounded-lg px-4 py-2.5 text-sm text-ink focus:outline-none mb-2 ${showLow ? "border-danger focus:border-danger" : "border-line focus:border-line-strong"}`}
        />
        {/* Always present, so the limit is known BEFORE it is hit; it
            only changes its words once it has been. */}
        <p
          id="custom-credits-limit"
          role={showLow ? "alert" : clamped ? "status" : undefined}
          aria-live={clamped && !showLow ? "polite" : undefined}
          className={`text-xs mb-6 ${showLow ? "text-danger" : clamped ? "text-info" : "text-muted"}`}
          data-testid="custom-credits-limit"
        >
          {showLow
            ? t("credits.custom.belowMin", "Enter at least {{min}} credits.", { min: min.toLocaleString() })
            : clamped
              ? t("credits.custom.clamped", "Adjusted to the maximum of {{max}} credits.", { max: max.toLocaleString() })
              : t("credits.custom.range", "Minimum {{min}}, maximum {{max}} credits.", { min: min.toLocaleString(), max: max.toLocaleString() })}
        </p>
        <div className="flex gap-3">
          <button 
            type="button"
            onClick={onClose} 
            className="flex-1 py-2 rounded-lg bg-raised hover:bg-sunken text-ink transition font-medium text-xs border border-line cursor-pointer"
          >
            {t("common:actions.cancel", "Cancel")}
          </button>
          {/* Disabled on empty, 0 and anything under one credit: it used
              to confirm an empty field, which selected a custom pack of
              zero and failed at the Pay button with "Choose how many
              credits to buy." */}
          <button 
            type="button"
            onClick={confirm}
            disabled={!valid}
            data-testid="custom-credits-confirm"
            className="flex-1 py-2 rounded-lg bg-accent hover:bg-accent-hover text-on-accent transition font-semibold text-xs shadow-sm disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
          >
            {t("common:actions.confirm", "Confirm")}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}

function PackOption({ credits, price, selected, onSelect, last, quantity, setQuantity }) {
  const { t } = useTranslation("app");
  return (
    <div 
      className={`flex items-center justify-between p-4 cursor-pointer hover:bg-raised transition ${
        !last ? 'border-b border-line' : ''
      }`}
      onClick={onSelect}
    >
      <div className="flex items-center gap-3">
        <div className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 ${
          selected ? 'border-accent' : 'border-line-strong'
        }`}>
          {selected && <div className="w-2 h-2 rounded-full bg-accent" />}
        </div>
        <div className="flex flex-col">
          <div className="flex items-center gap-1.5">
            {/* <Sparkles className="h-3.5 w-3.5 text-accent" /> */}
            <span className="font-semibold text-sm text-ink"><Trans t={t} i18nKey="credits.buy.packCredits" defaults="{{amount}} <muted>extra credits</muted>" values={{ amount: credits.toLocaleString() }} components={{ muted: <span className="font-normal text-muted" /> }} /></span>
          </div>
          <span className="text-xs text-muted ml-1">{t("credits.buy.perPack", "{{price}} / pack", { price })}</span>
        </div>
      </div>

      {/* {selected && setQuantity && (
        <div className="flex items-center border border-line rounded-lg bg-surface" onClick={(e) => e.stopPropagation()}>
          <button 
            className="px-2.5 py-1 hover:bg-raised text-muted hover:text-ink transition cursor-pointer text-xs"
            onClick={() => setQuantity(Math.max(1, quantity - 1))}
          >
            &minus;
          </button>
          <span className="px-2 py-1 min-w-[28px] text-center text-xs font-semibold text-ink">{quantity}</span>
          <button 
            className="px-2.5 py-1 hover:bg-raised text-muted hover:text-ink transition cursor-pointer text-xs"
            onClick={() => setQuantity(quantity + 1)}
          >
            &#43;
          </button>
        </div>
      )} */}
    </div>
  );
}
