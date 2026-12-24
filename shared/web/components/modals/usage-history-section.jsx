"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useTranslation } from "react-i18next";
import { Download, Info, Loader2, RotateCcw } from "lucide-react";
import { msg, tm } from "@/lib/i18n/msg";
import { intlLocale } from "@/lib/i18n/format";
import { formatCreditAmount } from "@/lib/agentic-v2/money";
import { saveBlob } from "@/lib/agentic-v2/documents";
import { appendEntries, getUsageHistory, getUsageHistoryCsv, usageHistoryFileName } from "@/lib/billing/usage-history";
import { SectionHeader, buttonSecondary } from "./settings-ui";

const PRODUCT_LABELS = {
  agentic: msg("app:settings.usage.history.product.agentic", "Agentic Chat"),
  quick: msg("app:settings.usage.history.product.quick", "Quick Chat"),
  compare: msg("app:settings.usage.history.product.compare", "Compare"),
  other: msg("app:settings.usage.history.product.other", "Other"),
  tool: msg("app:settings.usage.history.product.tool", "AI Tool"),
};

/* Chat and Other say nothing the product label has not said already. */
const KIND_LABELS = {
  image: msg("app:settings.usage.history.kind.image", "Image"),
  video: msg("app:settings.usage.history.kind.video", "Video"),
  audio: msg("app:settings.usage.history.kind.audio", "Audio"),
  research: msg("app:settings.usage.history.kind.research", "Research report"),
  document: msg("app:settings.usage.history.kind.document", "Document"),
};

const COUNTS_MESSAGES = new Set(["quick", "compare"]);

const threadHref = (threadId) => `/agentic-chat/${encodeURIComponent(threadId)}`;

export function rowLabel(t, entry) {
  const kind = KIND_LABELS[entry.kind] ? tm(t, KIND_LABELS[entry.kind]) : null;
  const subject = entry.title
    ? t("settings.usage.history.titleQuoted", "\"{{title}}\"", { title: entry.title })
    : COUNTS_MESSAGES.has(entry.product) && entry.messages > 0
      ? t("settings.usage.history.messages", { count: entry.messages, defaultValue_one: "{{count}} message", defaultValue_other: "{{count}} messages" })
      : null;
  const detail = [kind, subject].filter(Boolean).join(" ");
  const product = tm(t, PRODUCT_LABELS[entry.product]);
  return detail ? `${product} · ${detail}` : product;
}

const dayKey = (date) => `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;

export function rowTime(t, iso, now = new Date()) {
  if (!iso) return "";
  const at = new Date(iso);
  const locale = intlLocale();
  const time = at.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" });
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (dayKey(at) === dayKey(now)) return t("settings.usage.history.today", "Today {{time}}", { time });
  if (dayKey(at) === dayKey(yesterday)) return t("settings.usage.history.yesterday", "Yesterday {{time}}", { time });
  const year = at.getFullYear() === now.getFullYear() ? {} : { year: "numeric" };
  return at.toLocaleDateString(locale, { day: "numeric", month: "short", ...year });
}

function HistoryRow({ entry, onNavigate }) {
  const { t } = useTranslation("app");
  const body = (
    <>
      <span className="text-xs tabular-nums text-muted sm:w-32 sm:shrink-0">{rowTime(t, entry.at)}</span>
      <span className="min-w-0 flex-1 truncate text-sm text-ink" data-testid="usage-history-label">
        {rowLabel(t, entry)}
      </span>
      <span className="shrink-0 text-sm tabular-nums text-ink" data-testid="usage-history-credits">
        {formatCreditAmount(entry.credits) ?? "—"}
      </span>
    </>
  );
  const layout = "flex flex-wrap items-baseline gap-x-3 gap-y-0.5 px-4 py-3 sm:flex-nowrap";
  return (
    <li data-testid="usage-history-row">
      {entry.threadId ? (
        <Link href={threadHref(entry.threadId)} onClick={onNavigate} className={`${layout} transition hover:bg-raised`}>
          {body}
        </Link>
      ) : (
        <div className={layout}>{body}</div>
      )}
    </li>
  );
}

function ErrorLine({ message, onRetry }) {
  const { t } = useTranslation("app");
  return (
    <div className="rounded-xl border border-line bg-canvas px-4 py-6 text-center">
      <p className="inline-flex items-center gap-1.5 text-sm font-semibold text-info">
        <Info className="h-3.5 w-3.5" aria-hidden />
        {message}
      </p>
      <div className="mt-3">
        <button type="button" onClick={onRetry} className={buttonSecondary}>
          <RotateCcw className="h-3 w-3" aria-hidden /> {t("settings.tryAgain", "Try Again")}
        </button>
      </div>
    </div>
  );
}

const isCancel = (err) => err?.name === "CanceledError" || err?.name === "AbortError";

export function UsageHistorySection({ onNavigate }) {
  const { t } = useTranslation("app");
  const [state, setState] = useState({ status: "loading", entries: [], nextCursor: null });
  const [more, setMore] = useState({ loading: false, error: null });
  const [exporting, setExporting] = useState({ busy: false, error: null });

  const load = useCallback((signal) => {
    return getUsageHistory({ signal })
      .then(({ entries, nextCursor }) => setState({ status: "ready", entries, nextCursor }))
      .catch((error) => {
        if (isCancel(error)) return;
        setState({ status: "error", entries: [], nextCursor: null });
      });
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal);
    return () => controller.abort();
  }, [load]);

  async function loadMore() {
    setMore({ loading: true, error: null });
    try {
      const page = await getUsageHistory({ cursor: state.nextCursor });
      setState((s) => ({ ...s, entries: appendEntries(s.entries, page.entries), nextCursor: page.nextCursor }));
      setMore({ loading: false, error: null });
    } catch (error) {
      setMore({ loading: false, error });
    }
  }

  async function exportCsv() {
    setExporting({ busy: true, error: null });
    try {
      saveBlob(await getUsageHistoryCsv(), usageHistoryFileName());
      setExporting({ busy: false, error: null });
    } catch (error) {
      setExporting({ busy: false, error });
    }
  }

  const { status, entries, nextCursor } = state;
  return (
    <section className="space-y-3" data-testid="usage-history">
      <SectionHeader
        title={t("settings.usage.history.title", "Usage history")}
        action={
          <button type="button" onClick={exportCsv} disabled={exporting.busy} className={buttonSecondary}>
            {exporting.busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <Download className="h-3.5 w-3.5" aria-hidden />}
            {t("settings.usage.history.export", "Export CSV")}
          </button>
        }
      />
      {exporting.error ? (
        <p className="text-[13px] text-danger" role="alert">
          {t("settings.usage.history.exportFailed", "Couldn't export your usage. Try again.")}
        </p>
      ) : null}
      {status === "loading" ? (
        <p className="inline-flex items-center gap-2 py-6 text-sm text-muted">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> {t("settings.usage.loading", "Loading usage…")}
        </p>
      ) : status === "error" ? (
        <ErrorLine
          message={t("settings.usage.history.error", "Couldn't load your usage history.")}
          onRetry={() => {
            setState((s) => ({ ...s, status: "loading" }));
            load();
          }}
        />
      ) : entries.length === 0 ? (
        <p className="rounded-xl border border-line bg-canvas px-4 py-6 text-center text-sm text-muted">{t("settings.usage.history.empty", "No usage yet.")}</p>
      ) : (
        <>
          <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-canvas">
            {entries.map((entry) => (
              <HistoryRow key={entry.id} entry={entry} onNavigate={onNavigate} />
            ))}
          </ul>
          {more.error ? (
            <p className="text-[13px] text-danger" role="alert">
              {t("settings.usage.history.moreFailed", "Couldn't load more. Try again.")}
            </p>
          ) : null}
          {nextCursor ? (
            <div className="flex justify-center">
              <button type="button" onClick={loadMore} disabled={more.loading} className={buttonSecondary}>
                {more.loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : null}
                {more.error ? t("settings.tryAgain", "Try Again") : t("settings.usage.history.loadMore", "Load more")}
              </button>
            </div>
          ) : null}
        </>
      )}
    </section>
  );
}
