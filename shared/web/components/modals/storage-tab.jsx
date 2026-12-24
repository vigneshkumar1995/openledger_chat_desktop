/**
 * Settings → Storage.
 * ------------------------------------------------------------------
 * Chat history lives only in this browser (IndexedDB). This tab shows
 * how much space it uses and lets the user wipe it on this device.
 * There is no export/import yet.
 *
 * ⚠️ OTHER ACCOUNTS' HISTORY IS NEVER SHOWN OR MOVED. Conversations are
 * filed under "u_<account id>". This tab used to list other accounts'
 * scopes by id and offer "Move to This Account" — to signed-out guests
 * too — so anyone using the browser after someone logged out could take
 * their chats. The browser cannot tell "same person, new id" from "two
 * people, one browser", so it no longer guesses: a signed-in account sees
 * only how many other chats take up space here and can remove them;
 * a guest sees nothing of them.
 */

"use client";

import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { HardDrive } from "lucide-react";
import {
  clearOtherHistory,
  clearScope,
  countConversations,
  currentScope,
  otherHistorySummary,
  storageEstimate,
} from "@/lib/chat/conversation-store-idb";
import { clearHistoryCache } from "@/lib/chat/history-cache";
import { ConfirmDialog } from "@/components/chat/confirm-dialog";

function formatBytes(n) {
  if (n == null) return "—";
  if (n < 1024) return `${n} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let value = n / 1024;
  let i = 0;
  while (value >= 1024 && i < units.length - 1) {
    value /= 1024;
    i += 1;
  }
  return `${value < 10 ? value.toFixed(1) : Math.round(value)} ${units[i]}`;
}

export function StorageTab() {
  const { t } = useTranslation("app");
  const [estimate, setEstimate] = useState(null);
  const [count, setCount] = useState(null);
  const [others, setOthers] = useState({ count: 0, scopes: 0 });
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirmOthers, setConfirmOthers] = useState(false);
  const [removingOthers, setRemovingOthers] = useState(false);

  const load = useCallback(async () => {
    const scope = currentScope();
    const [est, n, rest] = await Promise.all([
      storageEstimate(),
      scope ? countConversations(scope) : Promise.resolve(0),
      otherHistorySummary(),
    ]);
    return { est, n, rest };
  }, []);

  const apply = useCallback(
    ({ est, n, rest }) => {
      setEstimate(est);
      setCount(n);
      setOthers(rest);
    },
    [],
  );

  useEffect(() => {
    let cancelled = false;
    load().then((next) => {
      if (cancelled) return;
      apply(next);
    });
    return () => {
      cancelled = true;
    };
  }, [load, apply]);

  const wipe = async () => {
    setConfirming(false);
    setBusy(true);
    try {
      await clearScope(currentScope());
      clearHistoryCache();
      apply(await load());
    } finally {
      setBusy(false);
    }
  };

  /** Remove other accounts' chats from this device, without reading them. */
  const removeOthers = async () => {
    setConfirmOthers(false);
    setRemovingOthers(true);
    try {
      await clearOtherHistory();
      apply(await load());
    } finally {
      setRemovingOthers(false);
    }
  };

  const pct = estimate?.percent;
  const near = typeof pct === "number" && pct >= 80;

  return (
    <div className="mx-auto max-w-2xl space-y-8 pb-10">
      <div className="flex items-center gap-3">
        <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-raised">
          <HardDrive className="h-5 w-5 text-ink" />
        </div>
        <div>
          <h2 className="text-xl font-medium text-ink">{t("settings.nav.storage", "Storage")}</h2>
          <p className="text-sm text-muted">
            {t("settings.storage.subtitle", "Your chat history is saved only in this browser.")}
          </p>
        </div>
      </div>

      <div className="rounded-xl border border-line bg-surface p-6 space-y-4">
        <div className="flex items-baseline justify-between">
          <span className="text-sm font-medium text-ink">{t("settings.storage.spaceUsed", "Space used")}</span>
          <span className="text-sm text-muted">
            {estimate?.quota
              ? t("settings.storage.usedOfQuota", "{{used}} of {{quota}}", { used: formatBytes(estimate?.usage), quota: formatBytes(estimate.quota) })
              : formatBytes(estimate?.usage)}
          </span>
        </div>
        {typeof pct === "number" && (
          <div className="h-2 w-full overflow-hidden rounded-full bg-line">
            <div
              className={`h-full rounded-full ${near ? "bg-info" : "bg-accent"}`}
              style={{ width: `${Math.min(100, Math.max(2, pct))}%` }}
            />
          </div>
        )}
        <p className="text-[13px] text-muted leading-relaxed">
          {count != null
            ? `${t("settings.storage.chatCount", { count, defaultValue_one: "{{count}} chat stored on this device.", defaultValue_other: "{{count}} chats stored on this device." })} `
            : ""}
          {near
            ? t("settings.storage.nearFull", "You're almost out of storage. Images from your oldest chats will be removed to free up space. Their text will be kept.")
            : t("settings.storage.whenFull", "When storage is full, the oldest images are removed first. Your chat text is always kept.")}
        </p>
      </div>

      {/* Signed in only (a guest's summary is always empty), and only when
          there is something: a count, never whose chats or what they say. */}
      {others.count > 0 && (
        <div className="rounded-xl border border-line bg-surface p-6 space-y-3">
          <h3 className="text-base font-medium text-ink">
            {t("settings.storage.others.title", "Chats from other accounts on this device")}
          </h3>
          <p className="text-[13px] text-muted leading-relaxed">
            {others.scopes === 1
              ? t("settings.storage.others.bodyOneAccount", {
                  count: others.count,
                  defaultValue_one: "{{count}} chat saved in this browser belongs to another account. They are private to that account and can't be opened from here. You can remove them to free up space.",
                  defaultValue_other: "{{count}} chats saved in this browser belong to another account. They are private to that account and can't be opened from here. You can remove them to free up space.",
                })
              : t("settings.storage.others.bodyManyAccounts", {
                  count: others.count,
                  defaultValue_one: "{{count}} chat saved in this browser belongs to other accounts. They are private to those accounts and can't be opened from here. You can remove them to free up space.",
                  defaultValue_other: "{{count}} chats saved in this browser belong to other accounts. They are private to those accounts and can't be opened from here. You can remove them to free up space.",
                })}
          </p>
          <button
            type="button"
            disabled={removingOthers}
            onClick={() => setConfirmOthers(true)}
            className="rounded-full border border-line px-4 py-1.5 text-xs font-medium text-danger transition hover:bg-sunken disabled:opacity-50"
          >
            {removingOthers ? t("settings.storage.others.removing", "Removing…") : t("settings.storage.others.remove", "Remove Them")}
          </button>
        </div>
      )}

      <div className="rounded-xl border border-danger/30 bg-danger/5 p-6">
        <h3 className="mb-1 text-base font-medium text-ink">
          {t("settings.storage.deleteAll.title", "Delete all history on this device")}
        </h3>
        <p className="mb-4 text-sm text-muted leading-relaxed">
          {t("settings.storage.deleteAll.description", "Permanently delete every chat stored in this browser. This cannot be undone, and no backup copy exists.")}
        </p>
        <button
          type="button"
          disabled={busy || !count}
          onClick={() => setConfirming(true)}
          className="rounded-full bg-danger px-5 py-2 text-sm font-semibold text-white transition hover:opacity-90 disabled:opacity-50"
        >
          {busy ? t("settings.storage.deleteAll.deleting", "Deleting…") : t("settings.storage.deleteAll.button", "Delete All History")}
        </button>
      </div>

      <ConfirmDialog
        open={confirming}
        title={t("settings.storage.deleteAll.confirmTitle", "Delete all history on this device?")}
        message={t("settings.storage.deleteAll.confirmMessage", "Every chat stored in this browser will be permanently deleted. This cannot be undone.")}
        confirmLabel={t("memory.clearAll.confirm", "Delete All")}
        onCancel={() => setConfirming(false)}
        onConfirm={wipe}
      />

      <ConfirmDialog
        open={confirmOthers}
        title={t("settings.storage.others.confirmTitle", "Remove other accounts' chats?")}
        message={t("settings.storage.others.confirmMessage", {
          count: others.count,
          defaultValue_one: "{{count}} chat from other accounts will be permanently deleted from this browser. This cannot be undone.",
          defaultValue_other: "{{count}} chats from other accounts will be permanently deleted from this browser. This cannot be undone.",
        })}
        confirmLabel={t("settings.storage.others.confirmButton", "Remove Chats")}
        onCancel={() => setConfirmOthers(false)}
        onConfirm={removeOthers}
      />
    </div>
  );
}
