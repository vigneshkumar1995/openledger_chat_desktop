"use client";

/**
 * The jobs on a studio page: what each makes, its state in plain words, a
 * progress bar, Stop while it runs and Open once it is ready. Jobs keep
 * going after the tab closes; the list is read back from the server.
 */

import { Loader2, Square } from "lucide-react";
import { useTranslation } from "react-i18next";
import { ACTIVE_JOB_STATUSES, jobStatusText, opTitle } from "@/lib/agentic-v2/media";
import { BUTTON } from "../cards/card-shell";

// `mutedClass` lets a card on the brand artwork lift the status line to its
// darker secondary ink; the plain job list keeps text-muted.
export function JobProgress({ job, compact = false, mutedClass = "text-muted" }) {
  const { t } = useTranslation("agents");
  const active = ACTIVE_JOB_STATUSES.has(job.status);
  const pct = typeof job.progress === "number" && job.progress > 0 ? job.progress : null;
  return (
    <div className="flex min-w-0 flex-col gap-1" data-testid="job-progress" data-status={job.status}>
      <span className={`flex items-center gap-1.5 text-xs ${job.status === "failed" ? "text-danger" : mutedClass}`}>
        {active ? <Loader2 className="h-3 w-3 animate-spin motion-reduce:animate-none" aria-hidden /> : null}
        {jobStatusText(job)}
      </span>
      {active && !compact ? (
        <div className="h-1 w-full overflow-hidden rounded-full bg-sunken" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct ?? undefined} aria-label={t("media.jobs.progress", "Progress")}>
          <div className={`h-full rounded-full bg-accent transition-[width] motion-reduce:transition-none ${pct == null ? "w-1/4 animate-pulse" : ""}`} style={pct != null ? { width: `${pct}%` } : undefined} />
        </div>
      ) : null}
    </div>
  );
}

export function JobList({ jobs, onCancel, onOpen, empty }) {
  const { t } = useTranslation("agents");
  if (!jobs?.length) {
    return (
      <p className="text-xs text-faint" data-testid="job-list-empty">
        {empty ?? t("media.jobs.empty", "Nothing running.")}
      </p>
    );
  }
  return (
    <ul className="flex flex-col gap-2" data-testid="job-list" aria-label={t("media.jobs.label", "Your jobs")}>
      {jobs.map((job) => (
        <li key={job.id} className="flex items-center gap-3 rounded-xl border border-line bg-raised px-3 py-2" data-testid="job-row" data-job-status={job.status}>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm text-ink" title={job.label || opTitle(job.op)}>
              <span className="text-muted">{opTitle(job.op)} · </span>
              {job.label || opTitle(job.op)}
            </p>
            <JobProgress job={job} />
          </div>
          {ACTIVE_JOB_STATUSES.has(job.status) && onCancel ? (
            <button type="button" className={BUTTON.ghost} onClick={() => onCancel(job.id)} aria-label={t("media.jobs.stop", "Stop")} title={t("media.jobs.stop", "Stop")} data-testid="job-cancel">
              <Square className="h-3.5 w-3.5" aria-hidden /> {t("media.jobs.stop", "Stop")}
            </button>
          ) : null}
          {job.status === "done" && job.asset_id && onOpen ? (
            <button type="button" className={BUTTON.secondary} onClick={() => onOpen(job)} data-testid="job-open">
              {t("media.jobs.open", "Open")}
            </button>
          ) : null}
        </li>
      ))}
    </ul>
  );
}
