"use client";

/**
 * Shown when the plan lookup failed (the API restarting, a dropped
 * connection). It never says "not on Pro": a failed lookup says nothing
 * about the plan. The store retries on its own; the button retries now.
 */

import { RefreshCw } from "lucide-react";
import { useTranslation } from "react-i18next";
import { planStore } from "@/lib/chat/plan-store";

export function PlanCheckFailed({ reload }) {
  const { t } = useTranslation("agents");
  const retry = reload || planStore.reload;
  return (
    <div className="mx-auto flex max-w-md flex-col items-center gap-3 py-16 text-center" data-testid="plan-check-failed">
      <RefreshCw className="h-7 w-7 text-muted" aria-hidden />
      <h2 className="font-display text-xl font-medium text-ink">{t("plan.check.title", "Couldn't check your plan")}</h2>
      <p className="text-sm text-muted">{t("plan.check.body", "This is usually a short connection problem. We'll keep trying.")}</p>
      <button
        type="button"
        onClick={() => retry()}
        className="rounded-lg bg-accent px-3 py-1.5 text-sm font-semibold text-on-accent transition hover:bg-accent-hover"
      >
        {t("plan.check.retry", "Try again")}
      </button>
    </div>
  );
}
