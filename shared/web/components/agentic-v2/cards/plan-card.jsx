"use client";

/** The planner engine's plan (PLAN + PLAN_STEP_UPDATE): steps with live status. */

import { Check, Circle, ListChecks, Loader2, SkipForward, X } from "lucide-react";
import { CardShell, StatusBadge } from "./card-shell";
import { useTranslation } from "react-i18next";

const ICON = {
  pending: { Icon: Circle, cls: "text-faint" },
  running: { Icon: Loader2, cls: "animate-spin text-accent motion-reduce:animate-none" },
  done: { Icon: Check, cls: "text-success" },
  failed: { Icon: X, cls: "text-danger" },
  skipped: { Icon: SkipForward, cls: "text-faint" },
};

export function PlanCard({ card }) {
  const { t } = useTranslation("agents");
  const steps = card.data?.steps || [];
  if (!steps.length) return null;
  const done = steps.filter((s) => s.status === "done" || s.status === "skipped").length;
  return (
    <CardShell
      kind="plan"
      icon={ListChecks}
      title={t("cards.plan.title", "Plan")}
      badge={
        <StatusBadge tone={done === steps.length ? "success" : "neutral"}>
          {done}/{steps.length}
        </StatusBadge>
      }
    >
      <ol className="flex flex-col gap-1.5 pl-7">
        {steps.map((s) => {
          const { Icon, cls } = ICON[s.status] || ICON.pending;
          return (
            <li key={s.id} className="flex items-start gap-2" data-step-status={s.status}>
              <Icon className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${cls}`} aria-hidden />
              <span className={s.status === "skipped" ? "text-faint line-through" : "text-ink"}>{s.title}</span>
              {s.note ? <span className="text-xs text-faint">· {s.note}</span> : null}
            </li>
          );
        })}
      </ol>
    </CardShell>
  );
}
