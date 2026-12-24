/**
 * Invite & Earn — the right-hand panel.
 * ------------------------------------------------------------------
 * Two states, one panel: a guest is shown how the scheme works and
 * asked to make an account; a signed-in user is shown their own link.
 * The halves share the header and the carousel, because they are the
 * same offer described to two different readers.
 *
 * ⚠️ THE LINK COMES FROM lib/referral/store.js AND IS NOT BUILT HERE.
 * See the note at the top of that file: a second place composing the
 * URL is how two link formats end up in the wild.
 *
 * ⚠️ THERE IS NO "CREDITS BREAKDOWN" SECTION. The reference shows one
 * ("You've earned $0"), but no endpoint in this app reports referral
 * earnings — so any figure here would be invented, and a user with real
 * referrals would be shown a false zero. EarningsRow below renders only
 * when a value is actually supplied, and nothing supplies one yet.
 */

"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useSelector } from "react-redux";
import { Gift, X, Copy, Check, Share2, Code2, Image as ImageIcon, Sparkles } from "lucide-react";
import { useTranslation, Trans } from "react-i18next";
import { msg, tm } from "@/lib/i18n/msg";
import { useIsClient } from "@/lib/use-is-client";
import { useSessionHint } from "@/components/providers/session-hint";
import { openLoginModal } from "@/lib/auth/login-modal";
import { loadReferral, useReferral } from "@/lib/referral/store";
import {
  APP_NAME,
  REFERRAL_GET_CREDITS,
  REFERRAL_GIVE_CREDITS,
  referralCredits,
} from "@/lib/brand";

const GIVE = referralCredits(REFERRAL_GIVE_CREDITS);
const GET = referralCredits(REFERRAL_GET_CREDITS);

/** The three cards under "Unleash your credits". */
const CARDS = [
  {
    id: "agents",
    icon: Code2,
    title: msg("account:referral.cards.agents.title", "Power Agents"),
    body: msg("account:referral.cards.agents.body", "Integrate {{appName}} directly into your workflow. Use credits to power autonomous agents, applications, and tools via our developer API.", { appName: APP_NAME }),
  },
  {
    id: "media",
    icon: ImageIcon,
    title: msg("account:referral.cards.media.title", "Create Media"),
    body: msg("account:referral.cards.media.body", "Generate and edit high-resolution images and videos. Use your credits to access cutting-edge visual models without subscriptions."),
  },
  {
    id: "models",
    icon: Sparkles,
    title: msg("account:referral.cards.models.title", "Every Model"),
    body: msg("account:referral.cards.models.body", "Spend credits across every model in the catalogue — reasoning, vision, voice — without committing to any single provider."),
  },
];

function Carousel() {
  const { t } = useTranslation("account");
  const [index, setIndex] = useState(0);
  const card = CARDS[index];
  const Icon = card.icon;
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-[15px] font-medium text-ink">{t("referral.carousel.title", "Unleash your credits")}</h3>
        <div className="flex items-center gap-1.5" role="tablist" aria-label={t("referral.carousel.aria", "Benefits")}>
          {CARDS.map((c, i) => (
            <button
              key={c.id}
              type="button"
              role="tab"
              aria-selected={i === index}
              aria-label={tm(t, c.title)}
              onClick={() => setIndex(i)}
              className={`h-1.5 w-1.5 rounded-full transition ${
                i === index ? "bg-ink" : "bg-line"
              }`}
            />
          ))}
        </div>
      </div>
      <p className="text-[13px] leading-relaxed text-muted">
        {t("referral.carousel.intro", "Your referral credits unlock the full power of {{appName}}. Build, create and converse without limits.", { appName: APP_NAME })}
      </p>
      <div className="rounded-xl border border-line bg-raised p-4">
        <div className="flex items-center gap-2">
          <Icon className="h-4 w-4 text-muted" aria-hidden />
          <h4 className="text-sm font-medium text-ink">{tm(t, card.title)}</h4>
        </div>
        <p className="mt-2 text-[13px] leading-relaxed text-muted">{tm(t, card.body)}</p>
      </div>
    </div>
  );
}

/**
 * Only rendered when there is a real figure to render.
 * @param {{ earned?: string|number|null }} props
 */
function EarningsRow({ earned }) {
  const { t } = useTranslation("account");
  if (earned === null || earned === undefined || earned === "") return null;
  return (
    <div className="space-y-2">
      <h3 className="text-[15px] font-medium text-ink">{t("referral.earnings.title", "Credits Breakdown")}</h3>
      <div className="flex items-center justify-between border-b border-line pb-3 text-sm">
        <span className="text-muted">{t("referral.earnings.earned", "You’ve earned")}</span>
        <span className="tabular-nums text-ink">{earned}</span>
      </div>
    </div>
  );
}

function ShareYourLink() {
  const { t } = useTranslation("account");
  const { status, link } = useReferral();
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    loadReferral();
  }, []);

  const copy = async () => {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      /* clipboard can be blocked; the field is selectable either way */
    }
  };

  const share = async () => {
    if (!link) return;
    /* Web Share where the device has it — on a phone that is the whole
       point of a referral link. Falls back to the clipboard. */
    if (navigator.share) {
      try {
        await navigator.share({ title: APP_NAME, url: link });
        return;
      } catch {
        /* dismissed — fall through to copy */
      }
    }
    copy();
  };

  return (
    <div className="space-y-2">
      <h3 className="text-center text-[15px] font-medium text-ink">{t("referral.share.title", "Share Your Link")}</h3>

      {status === "error" ? (
        /* ⚠️ SAYS SO, RATHER THAN SHOWING AN EMPTY BOX. A blank field
           looks like a link that has not loaded yet and invites the
           reader to wait for something that is not coming. */
        <p className="rounded-xl border border-line bg-raised px-4 py-3 text-center text-[13px] text-muted">
          {t("referral.share.unavailable", "Your referral link isn’t available right now. Please try again later.")}
        </p>
      ) : (
        <div className="flex items-center gap-2 rounded-xl border border-line bg-raised px-3 py-2">
          <input
            readOnly
            value={status === "ready" ? link : t("referral.share.loading", "Loading…")}
            aria-label={t("referral.share.linkAria", "Your referral link")}
            onFocus={(e) => e.target.select()}
            className="min-w-0 flex-1 bg-transparent text-[13px] text-ink outline-none"
          />
          <button
            type="button"
            onClick={copy}
            disabled={status !== "ready"}
            aria-label={t("referral.share.copy", "Copy referral link")}
            title={t("referral.share.copy", "Copy referral link")}
            className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-muted transition hover:bg-selected hover:text-ink disabled:opacity-40"
          >
            {copied ? <Check className="h-4 w-4 text-accent" /> : <Copy className="h-4 w-4" />}
          </button>
          <button
            type="button"
            onClick={share}
            disabled={status !== "ready"}
            aria-label={t("referral.share.share", "Share referral link")}
            title={t("referral.share.share", "Share referral link")}
            className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-muted transition hover:bg-selected hover:text-ink disabled:opacity-40"
          >
            <Share2 className="h-4 w-4" />
          </button>
        </div>
      )}
      <p aria-live="polite" className="sr-only">
        {copied ? t("referral.share.copied", "Referral link copied") : ""}
      </p>
    </div>
  );
}

function CreateAccount({ onClose }) {
  const { t } = useTranslation("account");
  /* Sign Up → /signup, Sign In → /login: the same page, its own words. */
  const go = (mode) => {
    onClose?.();
    openLoginModal(mode ? { mode } : undefined);
  };
  return (
    <div className="space-y-3 rounded-xl border border-line bg-raised p-4 text-center">
      <h3 className="text-[15px] font-medium text-ink">
        {t("referral.signup.title", "Create an account to start earning")}
      </h3>
      <p className="text-[13px] leading-relaxed text-muted">
        {t("referral.signup.body", "Sign up to get your unique referral link. Share it with friends and earn {{give}} credits for every subscriber you refer.", { give: GIVE })}
      </p>
      <button
        type="button"
        onClick={() => go("signup")}
        className="w-full rounded-lg bg-accent px-4 py-2.5 text-sm font-semibold text-on-accent transition hover:bg-accent-hover"
      >
        {t("referral.signup.signUp", "Sign Up")}
      </button>
      <p className="text-[12px] text-muted">
        {t("referral.signup.haveAccount", "Already have an account?")}{" "}
        <button
          type="button"
          onClick={() => go()}
          className="font-semibold text-ink underline-offset-2 hover:underline"
        >
          {t("referral.signup.signIn", "Sign In")}
        </button>
      </p>
    </div>
  );
}

/**
 * @param {{ open: boolean, onClose: () => void }} props
 */
export function InvitePanel({ open, onClose }) {
  const { t } = useTranslation("account");
  const isClient = useIsClient();
  const sessionHint = useSessionHint();
  const authToken = useSelector((s) => s.auth.authToken);
  const signedIn = isClient ? Boolean(authToken) : sessionHint;

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!isClient || !open) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[300] flex justify-end bg-black/50 backdrop-blur-sm animate-in fade-in duration-200"
      onClick={onClose}
    >
      {/* Full width on a phone; a drawer on anything larger. */}
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={t("referral.banner.aria", "Invite and earn")}
        onClick={(e) => e.stopPropagation()}
        className="relative flex h-full w-full max-w-full flex-col overflow-y-auto border-l border-line bg-surface p-6 shadow-2xl animate-in slide-in-from-right duration-200 sm:max-w-[30rem]"
      >
        <button
          type="button"
          onClick={onClose}
          aria-label={t("common:actions.close", "Close")}
          className="absolute right-4 top-4 grid h-8 w-8 place-items-center rounded-lg text-muted transition hover:bg-selected hover:text-ink"
        >
          <X className="h-4 w-4" />
        </button>

        <header className="mt-4 space-y-3 text-center">
          <div className="mx-auto grid h-14 w-14 place-items-center rounded-full border border-line bg-raised">
            <Gift className="h-6 w-6 text-ink" aria-hidden />
          </div>
          <h2 className="text-xl font-semibold text-ink">
            <Trans
              t={t}
              i18nKey="referral.panel.title"
              defaults="Give {{give}} credits, <accent>Get {{get}} credits.</accent>"
              values={{ give: GIVE, get: GET }}
              components={{ accent: <span className="text-accent" /> }}
            />
          </h2>
          <p className="text-[13px] leading-relaxed text-muted">
            {t("referral.panel.intro", "Refer your friends to {{appName}}. When they sign up for Pro, you’ll earn {{give}} credits and they’ll receive {{get}} bonus credits to explore unrestricted AI.", { appName: APP_NAME, give: GIVE, get: GET })}
          </p>
        </header>

        <div className="mt-6 space-y-6">
          {signedIn ? <ShareYourLink /> : <CreateAccount onClose={onClose} />}
          <EarningsRow earned={null} />
          <Carousel />
        </div>
      </aside>
    </div>,
    document.body,
  );
}
