"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useSelector } from "react-redux";
import { AppShell } from "@/components/layout/app-shell";
import { CheckoutModal } from "@/components/chat/checkout-modal";
import { BrandMark } from "@/components/brand-mark";
import { APP_ICON_SRC, APP_NAME } from "@/lib/brand";
import { formatUsd, useTopUpCheckout } from "@/lib/billing/top-up";
import { openLoginModal } from "@/lib/auth/login-modal";
import { MobileThemeHandoff } from "@/lib/theme";
import { useTranslation } from "react-i18next";
import { intlLocale } from "@/lib/i18n/format";

const noopSubscribe = () => () => {};

function readAmountUsd() {
  const raw = new URLSearchParams(window.location.search).get("amount_usd");
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null;
}

function readCreditsLabel() {
  const raw = (new URLSearchParams(window.location.search).get("credits") || "").trim();
  if (!raw) return null;
  const n = Number(raw);
  if (Number.isFinite(n) && n > 0) return n.toLocaleString(intlLocale());
  return raw;
}

function useRequestedTopUp() {
  const amountUsd = useSyncExternalStore(noopSubscribe, readAmountUsd, () => null);
  const creditsLabel = useSyncExternalStore(noopSubscribe, readCreditsLabel, () => null);
  return { amountUsd, creditsLabel };
}

function CreditsCheckout({ amountUsd, creditsLabel }) {
  const { t } = useTranslation("dashboard");
  const authToken = useSelector((state) => state.auth.authToken);
  const topUp = useTopUpCheckout({ amountUsd: amountUsd || 0 });
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const autoOpened = useRef(false);

  const label = creditsLabel
    ? t("credits.label.extra", "{{credits}} extra credits", { credits: creditsLabel })
    : t("credits.label.usd", "{{amount}} credits", { amount: formatUsd(amountUsd) });

  useEffect(() => {
    if (!amountUsd || !authToken || autoOpened.current) return;
    autoOpened.current = true;
    setCheckoutOpen(true);
  }, [amountUsd, authToken]);

  if (!amountUsd) {
    return (
      <div className="flex flex-col items-center px-6 py-16 text-center">
        <BrandMark src={APP_ICON_SRC} className="mb-4 h-10 w-10" />
        <h1 className="mb-2 text-2xl font-bold text-ink">{t("credits.empty.title", "Buy extra credits")}</h1>
        <p className="mb-6 max-w-md text-sm text-muted">
          {t(
            "credits.empty.body",
            "Open Buy more in the {{appName}} app to choose a pack, then confirm — you will land here to finish payment.",
            { appName: APP_NAME },
          )}
        </p>
        <Link
          href="/chat"
          className="rounded-full bg-accent px-5 py-2.5 text-sm font-semibold text-on-accent"
        >
          {t("credits.backToChat", "Back to chat")}
        </Link>
      </div>
    );
  }

  return (
    <div className="flex flex-col items-center px-6 py-16 text-center">
      <Link
        href="/"
        aria-label={t("credits.homeAria", "{{appName}} home", { appName: APP_NAME })}
        className="mb-6 flex items-center gap-2.5 transition hover:opacity-80"
      >
        <BrandMark src={APP_ICON_SRC} className="h-8 w-8" />
        <h1 className="text-3xl font-bold tracking-tight text-ink">{APP_NAME}</h1>
      </Link>
      <p className="mb-2 text-sm text-muted">{t("credits.finish", "Finish your credit purchase")}</p>
      <p className="mb-8 text-lg font-semibold text-ink">
        {label} · {formatUsd(amountUsd)}
      </p>
      {!authToken ? (
        <button
          type="button"
          onClick={() => openLoginModal()}
          className="rounded-full bg-accent px-5 py-2.5 text-sm font-semibold text-on-accent"
        >
          {t("credits.signIn", "Sign in to continue")}
        </button>
      ) : (
        <button
          type="button"
          onClick={() => setCheckoutOpen(true)}
          className="rounded-full bg-accent px-5 py-2.5 text-sm font-semibold text-on-accent"
        >
          {t("credits.continueToPayment", "Continue to payment")}
        </button>
      )}

      {checkoutOpen && authToken ? (
        <CheckoutModal
          plan={{ name: label, price: formatUsd(amountUsd), period: "" }}
          checkout={topUp}
          recurring={false}
          onClose={() => {
            setCheckoutOpen(false);
            topUp.reset();
          }}
        />
      ) : null}
    </div>
  );
}

export default function CreditsPage() {
  const { amountUsd, creditsLabel } = useRequestedTopUp();

  return (
    <AppShell>
      <MobileThemeHandoff />
      <div className="h-full overflow-y-auto bg-canvas text-ink">
        <main className="mx-auto max-w-3xl">
          <CreditsCheckout amountUsd={amountUsd} creditsLabel={creditsLabel} />
        </main>
      </div>
    </AppShell>
  );
}
