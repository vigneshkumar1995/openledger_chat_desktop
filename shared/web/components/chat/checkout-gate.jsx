/**
 * Checkout launcher — auth gate + Stripe redirect.
 * ------------------------------------------------------------------
 * Signed out: no Stripe call at all; opens the existing Reown Connect
 * modal. The subscription modal stays open behind it, so after connecting
 * the user just clicks the plan again.
 *
 * Signed in: creates a checkout session and sends THIS tab to Stripe.
 *
 * The hosted Stripe page cannot be framed (see lib/billing/stripe.js), so
 * the choice is a popup or a top-level navigation. Navigating avoids
 * popup blockers entirely, and coming back is a full page load — which
 * re-runs GET /subscriptions/me, so the new plan shows up everywhere with
 * no extra plumbing.
 *
 * ⚠️ The return journey is Stripe's `success_url` / `cancel_url`, set by
 * the backend when it creates the session. If those do not point back
 * into this app, the user has no way home after paying.
 */

"use client";

import { useCallback, useState } from "react";
import { useSelector } from "react-redux";
import { openLoginModal } from "@/lib/auth/login-modal";
import { ExternalLink, Loader2 } from "lucide-react";
import { REOWN_ENABLED } from "@/components/providers/reown-provider";
import { useIsClient } from "@/lib/use-is-client";
import { startSubscription, checkoutErrorMessage } from "@/lib/billing/stripe";
import { PAYMENT_CRYPTO, PAYMENT_UPI } from "@/lib/billing/payment-methods";
import { rememberCheckout } from "@/lib/billing/pending-checkout";
import { useTranslation } from "react-i18next";
import { tx } from "@/lib/i18n/translate";

/**
 * Checkout state for one plan.
 *
 * A hook rather than a render-prop component: invoking a children()
 * function during render — with callbacks that read refs — is exactly
 * what the refs-during-render lint rule exists to prevent.
 *
 * @param {{ tier: string|undefined, interval?: string }} opts
 *   tier: "PRO" | "PRO+" | "ENTERPRISE"
 *   interval: the billing period the card is currently showing, so the
 *     session is created for the price the user was actually quoted
 * @returns {{ signedIn: boolean, status: string, error: string|null,
 *             checkoutUrl: string|null, start: () => void, reset: () => void }}
 */
export function useStripeCheckout({ tier, interval }) {
  const isClient = useIsClient();
  // `&& isClient`: authToken comes from a cookie read in the browser, so
  // the server always renders "signed out"; disagreeing on the first
  // client render makes React keep the server markup.
  const signedIn = Boolean(useSelector((s) => s.auth.authToken)) && isClient;

  // idle | creating | redirecting | error
  const [status, setStatus] = useState("idle");
  const [error, setError] = useState(null);
  const [checkoutUrl, setCheckoutUrl] = useState(null);

  /**
   * @param {string} [paymentMethod] PAYMENT_CRYPTO to pay in USDC, or
   *   PAYMENT_UPI to pay by UPI. Omit for card, which posts the request
   *   it always has.
   *
   * Normalised rather than forwarded raw: a handler written
   * `onClick={start}` passes React's synthetic event here, and that must
   * not be able to flip a card payment into another rail. Only the exact
   * crypto and UPI constants count; everything else — event, undefined,
   * typo — is card.
   */
  const start = useCallback(async (paymentMethod) => {
    const method =
      paymentMethod === PAYMENT_CRYPTO || paymentMethod === PAYMENT_UPI
        ? paymentMethod
        : undefined;
    setError(null);
    setStatus("creating");
    try {
      const { checkoutUrl: url } = await startSubscription({ tier, interval, paymentMethod: method });

      // Checkout always returns somewhere to pay; no link means the
      // session could not be created. (A plan change could settle with
      // nothing to pay, but this flow no longer calls /subscriptions/change
      // — see lib/billing/stripe.js.)
      if (!url) {
        setError(tx("chat:checkout.noLink", "Checkout did not return a payment link."));
        setStatus("error");
        return;
      }

      // Same tab. No synchronous-open dance is needed here — that only
      // applied to window.open, which browsers block after an await — so
      // the session is created first and a failed request now leaves no
      // stray window behind.
      setCheckoutUrl(url);
      setStatus("redirecting");
      /* What is being bought, and when the reader left: /payment/success
         (components/payment/payment-success.jsx) only confirms a paid
         invoice for THIS plan made after this moment. Written only once a
         session exists; the request above is unchanged. */
      rememberCheckout({ tier, interval, method: method || "card" });
      window.location.assign(url);
    } catch (err) {
      console.error("[billing] Checkout session failed:", err);
      setError(checkoutErrorMessage(err));
      setStatus("error");
    }
  }, [tier, interval]);

  const reset = useCallback(() => {
    setStatus("idle");
    setError(null);
    setCheckoutUrl(null);
  }, []);

  return { signedIn, status, error, checkoutUrl, reset, start };
}

/**
 * Signed-out variant of the action. The sign-in modal is mounted by
 * ReownProvider, so it only exists once Reown is configured on the
 * client — same guard as the account menu.
 */
/**
 * @param {object} props
 * @param {() => void} [props.onBeforeConnect] runs immediately before the
 *   sign-in dialog opens. The caller knows WHICH plan was pressed and
 *   this does not, so recording that is the caller's job — see
 *   lib/billing/pending-upgrade.js, which keeps the choice alive across
 *   the page load that a completed sign-in causes.
 */
export function ConnectToPay({ className, children, onBeforeConnect }) {
  const { t } = useTranslation("chat");
  const isClient = useIsClient();
  if (REOWN_ENABLED && isClient) {
    return (
      <ConnectButton className={className} onBeforeConnect={onBeforeConnect}>
        {children}
      </ConnectButton>
    );
  }
  return (
    <button type="button" disabled className={className} title={t("checkout.signInToContinue", "Sign in to continue")}>
      {children}
    </button>
  );
}

function ConnectButton({ className, children, onBeforeConnect }) {
  const { t } = useTranslation("chat");
  return (
    <button
      type="button"
      onClick={() => {
        // Before, not after: openLoginModal can take the reader straight
        // out of this page, and a note written afterwards would never
        // be written at all.
        onBeforeConnect?.();
        openLoginModal();
      }}
      className={className}
      title={t("checkout.connectToContinue", "Connect your wallet to continue")}
    >
      {children}
    </button>
  );
}

/** Shared inline status shown under a plan's button. */
export function CheckoutStatus({ status, error, checkoutUrl, onDismiss }) {
  const { t } = useTranslation("chat");
  if (status === "idle" || status === "creating") return null;

  if (status === "redirecting") {
    return (
      <Note>
        <Loader2 className="mr-1 inline h-3 w-3 animate-spin" />
        {t("checkout.redirecting", "Redirecting you to Stripe…")}{" "}
        {/* A fallback for the rare case the navigation is intercepted. */}
        {checkoutUrl && (
          <a href={checkoutUrl} className="inline-flex items-center gap-1 font-semibold underline">
            {t("common:actions.continue", "Continue")} <ExternalLink className="h-3 w-3" />
          </a>
        )}
      </Note>
    );
  }

  return (
    <Note tone="error" onDismiss={onDismiss}>
      {error}
    </Note>
  );
}

function Note({ children, tone = "muted", onDismiss }) {
  const { t } = useTranslation("chat");
  const tones = {
    muted: "text-muted",
    warn: "text-ink",
    error: "text-danger",
  };
  return (
    <p className={`mt-2 text-[11px] leading-relaxed ${tones[tone]}`}>
      {children}
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          className="ml-1 underline hover:no-underline"
        >
          {t("checkout.dismiss", "Dismiss")}
        </button>
      )}
    </p>
  );
}
