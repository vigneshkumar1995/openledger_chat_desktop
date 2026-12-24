"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useSelector } from "react-redux";
import { useAppKitAccount } from "@reown/appkit/react";
import {
  Check,
  Copy,
  Shield,
  User,
  AlertTriangle,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { PixelAvatar } from "@/components/chat/pixel-avatar";
import { APP_NAME } from "@/lib/brand";
import { useWalletSession } from "@/components/providers/wallet-session-provider";
import { useDisplayIdentity } from "@/components/auth/use-display-name";
import {
  ACCOUNT_DELETE_GRACE_DAYS,
  requestAccountDeletion,
} from "@/lib/auth/account-delete";
import { markPendingAccountDelete } from "@/lib/auth/pending-account-delete";
import { openLoginModal } from "@/lib/auth/login-modal";
import { hasHandoffSession } from "@/lib/auth/session-handoff";
import {
  MOBILE_APP_NAME,
  appAccountDeletedLink,
} from "@/lib/billing/app-return";

function ReturnToApp({ href, label }) {
  useEffect(() => {
    window.location.href = href;
  }, [href]);
  return (
    <a
      href={href}
      className="w-full rounded-full bg-accent py-3 text-center text-sm font-bold text-on-accent shadow-sm transition hover:bg-accent-hover"
    >
      {label}
    </a>
  );
}

const noopSubscribe = () => () => {};
function readFromApp() {
  try {
    return new URLSearchParams(window.location.search).get("app") === "1";
  } catch {
    return false;
  }
}
function useOpenedFromApp() {
  const fromQuery = useSyncExternalStore(noopSubscribe, readFromApp, () => false);
  // Handoff from the mobile app even if `app=1` was stripped somehow.
  const fromHandoff =
    useSyncExternalStore(noopSubscribe, () => hasHandoffSession(), () => false);
  return fromQuery || fromHandoff;
}


function CopyAddressButton({ value }) {
  const { t } = useTranslation("account");
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs text-muted transition hover:bg-raised hover:text-ink"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setCopied(true);
          setTimeout(() => setCopied(false), 1600);
        } catch {
          // Clipboard blocked — leave label unchanged.
        }
      }}
      aria-label={copied ? t("account.copy.copiedAria", "Address copied") : t("account.copy.aria", "Copy wallet address")}
    >
      {copied ? <Check className="h-3.5 w-3.5 text-accent" /> : <Copy className="h-3.5 w-3.5" />}
      {copied ? t("common:actions.copied", "Copied") : t("common:actions.copy", "Copy")}
    </button>
  );
}

export function ProfileSection({ address, displayName }) {
  const { t } = useTranslation("account");
  return (
    <div className="space-y-8">
      <section className="space-y-3">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-muted">
          {t("account.profile.heading", "Account")}
        </h3>
        <div className="flex items-center gap-3 rounded-xl border border-line bg-surface px-4 py-3">
          <PixelAvatar
            seed={address || displayName || "account"}
            className="h-11 w-11 shrink-0 rounded-lg"
          />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium text-ink">{displayName}</p>
            {address ? (
              <p className="truncate font-mono text-xs text-muted">{address}</p>
            ) : (
              <p className="text-xs text-muted">{t("account.profile.noAddress", "No wallet address on this session")}</p>
            )}
          </div>
          {address ? <CopyAddressButton value={address} /> : null}
        </div>
      </section>

      <section className="space-y-3">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-muted">
          {t("account.profile.connectedWallet", "Connected wallet")}
        </h3>
        <div className="rounded-xl border border-line bg-surface px-4 py-3">
          {address ? (
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-medium text-ink">{t("account.profile.wallet", "Wallet")}</p>
                <p className="truncate font-mono text-xs text-muted">{address}</p>
              </div>
              <span className="shrink-0 rounded-full bg-raised px-2.5 py-0.5 text-[11px] font-medium text-muted">
                {t("account.profile.primary", "Primary")}
              </span>
            </div>
          ) : (
            <p className="text-sm text-muted">
              {t("account.profile.signInForAddress", "Sign in with a wallet to see the connected address here.")}
            </p>
          )}
        </div>
      </section>
    </div>
  );
}

export function SecuritySection({
  authToken,
  onDeleted,
  returnToApp = false,
  forceDone = false,
  pendingIdentity = null,
}) {
  const { t } = useTranslation("account");
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(Boolean(forceDone));
  const appLink = appAccountDeletedLink();

  const onDelete = async () => {
    if (busy) return;
    setBusy(true);
    setError("");
    const result = await requestAccountDeletion();
    setBusy(false);
    if (!result.ok) {
      setError(result.error || t("account.delete.failed", "Could not delete account."));
      return;
    }
    markPendingAccountDelete(pendingIdentity || {});
    setDone(true);
    setConfirmOpen(false);
    onDeleted?.();
  };

  // Auto-open the app link (Safari may still require the button tap).
  useEffect(() => {
    if (!done || !returnToApp) return undefined;
    const timer = setTimeout(() => {
      try {
        window.location.href = appLink;
      } catch {
        // button below remains
      }
    }, 500);
    return () => clearTimeout(timer);
  }, [done, returnToApp, appLink]);

  if (done) {
    return (
      <div className="space-y-4">
        <h2 className="text-xl font-medium text-ink">{t("account.delete.scheduledTitle", "Account scheduled for deletion")}</h2>
        <div className="rounded-xl border border-line bg-surface px-4 py-4 text-sm text-ink">
          <p className="mb-2 font-medium">
            {t("account.delete.scheduled", { count: ACCOUNT_DELETE_GRACE_DAYS, defaultValue_one: "Deletion is scheduled ({{count}}-day grace period).", defaultValue_other: "Deletion is scheduled ({{count}}-day grace period)." })}
          </p>
          <p className="text-muted leading-relaxed">
            {t("account.delete.scheduledBody", { count: ACCOUNT_DELETE_GRACE_DAYS, defaultValue_one: "Sign in again during this window to cancel deletion and keep your account. After {{count}} days with no sign-in it is permanently removed; the same wallet can then create a new account.", defaultValue_other: "Sign in again during this window to cancel deletion and keep your account. After {{count}} days with no sign-in it is permanently removed; the same wallet can then create a new account." })}
          </p>
        </div>
        {returnToApp ? (
          <div className="flex w-full max-w-sm flex-col gap-3 pt-2">
            <p className="text-sm font-medium text-ink">
              {t("account.delete.returnPrompt", "Tap below to return to {{appName}} and sign out on this device.", { appName: MOBILE_APP_NAME })}
            </p>
            <p className="text-xs text-muted">
              {t("account.delete.returnNote", "The app cannot clear its session until you open this link — switching apps alone is not enough while the grace-period token is still valid.")}
            </p>
            <ReturnToApp href={appLink} label={t("account.delete.returnTo", "Return to {{appName}}", { appName: MOBILE_APP_NAME })} />
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <section className="space-y-3">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-muted">
          {t("account.delete.heading", "Delete account")}
        </h3>
        <div className="rounded-xl border border-line bg-surface px-4 py-4">
          <p className="mb-3 text-sm text-muted leading-relaxed">
            {t("account.delete.intro", { count: ACCOUNT_DELETE_GRACE_DAYS, defaultValue_one: "Request deletion to start a {{count}}-day grace period. Signing in again during that window cancels the deletion and restores your account. After {{count}} days the account is permanently removed; the same wallet can then create a new account.", defaultValue_other: "Request deletion to start a {{count}}-day grace period. Signing in again during that window cancels the deletion and restores your account. After {{count}} days the account is permanently removed; the same wallet can then create a new account." })}
          </p>
          {error ? (
            <p className="mb-3 text-sm text-red-500" role="alert">
              {error}
            </p>
          ) : null}
          {!confirmOpen ? (
            <button
              type="button"
              onClick={() => setConfirmOpen(true)}
              className="cursor-pointer text-sm font-semibold text-red-500 transition hover:text-red-400"
            >
              {t("account.delete.button", "Delete account")}
            </button>
          ) : (
            <div className="space-y-3 rounded-lg border border-red-500/30 bg-red-500/5 p-3">
              <div className="flex gap-2 text-sm text-ink">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-500" />
                <p>
                  {t("account.delete.confirmPrompt", { count: ACCOUNT_DELETE_GRACE_DAYS, defaultValue_one: "Confirm deletion? You can recover by signing in within {{count}} days.", defaultValue_other: "Confirm deletion? You can recover by signing in within {{count}} days." })}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={onDelete}
                  className="cursor-pointer rounded-full bg-red-500 px-4 py-2 text-sm font-semibold text-white transition hover:bg-red-400 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {busy ? t("account.delete.submitting", "Submitting…") : t("account.delete.confirm", "Confirm delete")}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setConfirmOpen(false);
                    setError("");
                  }}
                  className="cursor-pointer rounded-full px-4 py-2 text-sm font-medium text-muted transition hover:bg-raised hover:text-ink disabled:cursor-not-allowed"
                >
                  {t("common:actions.cancel", "Cancel")}
                </button>
              </div>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}

export function AccountPanel({ initialTab = "profile" } = {}) {
  const { t } = useTranslation("account");
  const [tab, setTab] = useState(initialTab === "security" ? "security" : "profile");
  const authToken = useSelector((state) => state.auth.authToken);
  const userInfo = useSelector((state) => state.auth.userInfo);
  const { address: walletAddress } = useAppKitAccount();
  const { performLogout } = useWalletSession();
  const returnToApp = useOpenedFromApp();
  const [deletedDone, setDeletedDone] = useState(false);

  const address = useMemo(() => {
    const raw = walletAddress || userInfo?.address || "";
    return String(raw).trim() || null;
  }, [walletAddress, userInfo?.address]);

  // Email -> X handle -> address (lib/auth/display-name.js). Blank while
  // Clerk is still answering, so the address never flashes first.
  const identity = useDisplayIdentity({ userInfo, address });
  const displayName =
    identity.name || (identity.decided ? t("account.profile.fallbackName", "Account") : "");

  if (!authToken && !deletedDone) {
    return (
      <div className="mx-auto max-w-lg px-4 py-16 text-center">
        <h1 className="mb-2 text-2xl font-bold text-ink">{t("account.title", "Account")}</h1>
        <p className="mb-6 text-sm text-muted">
          {t("account.signInPrompt", "Sign in to manage your {{appName}} account and deletion settings.", { appName: APP_NAME })}
        </p>
        <button
          type="button"
          onClick={() => openLoginModal()}
          className="rounded-full bg-accent px-5 py-2.5 text-sm font-semibold text-on-accent"
        >
          {t("account.signIn", "Sign in")}
        </button>
      </div>
    );
  }

  if (deletedDone && !authToken) {
    return (
      <div className="mx-auto max-w-lg px-4 py-16">
        <SecuritySection
          authToken={null}
          returnToApp={returnToApp}
          forceDone
        />
      </div>
    );
  }

  const tabs = [
    { id: "profile", label: t("account.tabs.profile", "Profile"), icon: User },
    { id: "security", label: t("account.tabs.security", "Security"), icon: Shield },
  ];

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-8 sm:flex-row sm:gap-10 sm:px-6">
      <nav
        className="flex shrink-0 gap-2 overflow-x-auto sm:w-44 sm:flex-col sm:gap-1"
        aria-label={t("account.tabs.aria", "Account sections")}
      >
        {tabs.map(({ id, label, icon: Icon }) => {
          const active = tab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`flex items-center gap-2 whitespace-nowrap rounded-lg px-3 py-2.5 text-sm transition ${
                active
                  ? "bg-selected font-medium text-ink"
                  : "text-muted hover:bg-raised hover:text-ink"
              }`}
            >
              <Icon className="h-4 w-4" />
              {label}
            </button>
          );
        })}
      </nav>

      <div className="min-w-0 flex-1 pb-12">
        {tab === "profile" ? (
          <ProfileSection address={address} displayName={displayName} />
        ) : (
          <SecuritySection
            authToken={authToken}
            returnToApp={returnToApp}
            pendingIdentity={{
              address,
              userId: userInfo?.id ?? userInfo?.user_id,
            }}
            onDeleted={() => {
              setDeletedDone(true);
              // End the web session; mobile clears via heyopen://account?status=deleted.
              setTimeout(() => {
                performLogout().catch(() => {});
              }, 600);
            }}
          />
        )}
      </div>
    </div>
  );
}
