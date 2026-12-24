"use client";

/**
 * Settings → Usage, one page for every plan and both chat types: the
 * Agentic Chat approval limit, the credit balance from GET /users/usage, and
 * the usage history from GET /proxyllm/usage-history. No model names
 * anywhere: rows say what was made, not which model made it.
 */

import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Info, Loader2, RotateCcw } from "lucide-react";
import { useUserPlan } from "@/lib/chat/plan-store";
import { intlLocale } from "@/lib/i18n/format";
import { formatCreditsCompact, getUsage, usageErrorMessage } from "@/lib/billing/usage";
import { usageStore, useUsage } from "@/lib/billing/usage-store";
import { ApprovalSetting } from "@/components/agentic-v2/approval-setting";
import { PageHeader, SectionHeader, buttonSecondary } from "./settings-ui";
import { UsageHistorySection } from "./usage-history-section";

const wholeCredits = (n) => Math.round(n).toLocaleString(intlLocale());

function resetDate(iso) {
  const date = iso ? new Date(iso) : null;
  if (!date || Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString(intlLocale(), { day: "numeric", month: "short" });
}

function BalanceRow({ label, children, testId }) {
  return (
    <div className="flex flex-col gap-1.5 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:gap-4" data-testid={testId}>
      <span className="text-sm text-muted">{label}</span>
      <div className="min-w-0 text-sm tabular-nums text-ink sm:text-right">{children}</div>
    </div>
  );
}

/**
 * The plan bar counts plan credits only. Studio's max_budget also holds the
 * period's top-up, so the plan's own allowance is used when it is known.
 */
function planFigures(usage) {
  if (usage?.planAllowance > 0 && typeof usage.planRemaining === "number") {
    return { used: Math.max(0, usage.planAllowance - usage.planRemaining), limit: usage.planAllowance };
  }
  if (typeof usage?.maxBudget === "number" && usage.maxBudget > 0 && typeof usage?.spend === "number") return { used: usage.spend, limit: usage.maxBudget };
  return null;
}

function PlanCredits({ spend, maxBudget, resetAt }) {
  const { t } = useTranslation("app");
  const pct = Math.min(100, Math.max(0, (spend / maxBudget) * 100));
  const reset = resetDate(resetAt);
  const used = t("settings.usage.balance.planUsed", "{{used}} / {{limit}} used this month", { used: wholeCredits(spend), limit: wholeCredits(maxBudget) });
  return (
    <div className="flex flex-col gap-1.5 sm:items-end">
      <div
        className="h-2 w-full overflow-hidden rounded-full bg-sunken sm:w-48"
        role="progressbar"
        aria-label={t("settings.usage.balance.planAria", "Plan credits used")}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(pct)}
      >
        <div className={`h-full rounded-full ${pct > 0 ? "min-w-[2px]" : ""} ${pct >= 90 ? "bg-danger" : "bg-accent"}`} style={{ width: `${pct}%` }} />
      </div>
      <span className="text-xs text-muted" data-testid="usage-plan-text">
        {reset ? t("settings.usage.balance.planUsedResets", "{{used}} · resets {{date}}", { used, date: reset }) : used}
      </span>
    </div>
  );
}

function BalanceSection() {
  const { t } = useTranslation("app");
  const { displayPlan, subscription, status: planStatus } = useUserPlan();
  const { usage: shared } = useUsage();
  const [state, setState] = useState({ status: "loading", usage: null, error: null });
  const planKey = `${planStatus}:${displayPlan}:${subscription?.status ?? ""}:${subscription?.cancelAtPeriodEnd ?? ""}`;

  const load = useCallback((signal) => {
    return getUsage({ signal })
      .then((usage) => {
        setState({ status: "ready", usage, error: null });
        usageStore.put(usage);
      })
      .catch((error) => {
        if (signal?.aborted) return;
        setState({ status: "error", usage: null, error });
      });
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal);
    return () => controller.abort();
  }, [load, planKey]);

  /* The shared snapshot carries a just-paid run's deduction, so this page
     and the sidebar show the same balance. */
  const usage = state.usage ? (shared ?? state.usage) : null;
  const plan = planFigures(usage);

  return (
    <section className="space-y-3" data-testid="usage-balance">
      <SectionHeader title={t("settings.usage.balance.title", "Balance")} />
      {state.status === "loading" ? (
        <p className="inline-flex items-center gap-2 py-6 text-sm text-muted">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> {t("settings.usage.loading", "Loading usage…")}
        </p>
      ) : state.status === "error" ? (
        <div className="rounded-xl border border-line bg-canvas px-4 py-6 text-center">
          <p className="inline-flex items-center gap-1.5 text-sm font-semibold text-info">
            <Info className="h-3.5 w-3.5" aria-hidden />
            {usageErrorMessage(state.error)}
          </p>
          <div className="mt-3">
            <button
              type="button"
              onClick={() => {
                setState((s) => ({ ...s, status: "loading" }));
                load();
              }}
              className={buttonSecondary}
            >
              <RotateCcw className="h-3 w-3" aria-hidden /> {t("settings.tryAgain", "Try Again")}
            </button>
          </div>
        </div>
      ) : !usage ? (
        <p className="rounded-xl border border-line bg-canvas px-4 py-6 text-center text-sm text-muted">
          {t("settings.usage.balance.none", "No credit balance on this account yet.")}
        </p>
      ) : (
        <div className="divide-y divide-line rounded-xl border border-line bg-canvas px-4">
          <BalanceRow label={t("settings.usage.balance.left", "Credits left")} testId="usage-credits-left">
            <span className="text-base font-semibold">{formatCreditsCompact(usage.remaining) ?? "—"}</span>
          </BalanceRow>
          {plan ? (
            <BalanceRow label={t("settings.usage.balance.plan", "Plan credits")} testId="usage-plan-credits">
              <PlanCredits spend={plan.used} maxBudget={plan.limit} resetAt={usage.budgetResetAt} />
            </BalanceRow>
          ) : null}
          {usage.topupCredits > 0 ? (
            <BalanceRow label={t("settings.usage.balance.topup", "Top-up credits")} testId="usage-topup-credits">
              {formatCreditsCompact(usage.topupCredits)}
            </BalanceRow>
          ) : null}
        </div>
      )}
    </section>
  );
}

/**
 * @param {{ preferences?: { load: () => Promise<object>, save: (usd: number) => Promise<object> } | null,
 *           onNavigate?: () => void }} props
 *   `preferences` is the Agentic Chat preferences client; without it (no
 *   Agentic Chat on this account) the spending settings are left out.
 */
export function UsagePage({ preferences = null, onNavigate }) {
  const { t } = useTranslation("app");
  return (
    <div className="mx-auto max-w-2xl space-y-8 pb-10 text-ink" data-testid="usage-page">
      <PageHeader title={t("settings.usage.title", "Usage")} />
      {preferences ? (
        <section className="space-y-3" data-testid="usage-spending">
          <SectionHeader title={t("settings.usage.spending.title", "Spending settings")} />
          <div className="rounded-xl border border-line bg-canvas px-4">
            <ApprovalSetting preferences={preferences} />
          </div>
        </section>
      ) : null}
      <BalanceSection />
      <UsageHistorySection onNavigate={onNavigate} />
    </div>
  );
}
