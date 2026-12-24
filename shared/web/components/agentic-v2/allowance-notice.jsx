"use client";

/**
 * F27: today's allowance as one quiet line under the composer area — "N
 * images left today" when ≤ 20% remains, and one sentence with the reset
 * time when something is used up (plus a link to the plans). Reads the BFF
 * `GET /api/agentic/v2/allowance`; refreshed by the screen after each turn.
 */

import { CircleAlert, Gauge } from "lucide-react";
import { SUBSCRIPTION_PATH } from "@/lib/billing/plans";
import { allowanceNotices, bannerLine } from "@/lib/agentic-v2/allowance";
import { useTranslation } from "react-i18next";

export function AllowanceNotice({ allowance, now }) {
  const { t } = useTranslation("agents");
  const { banners, hints } = allowanceNotices(allowance, now);
  if (!banners.length && !hints.length) return null;
  const out = bannerLine(banners, allowance, now);
  return (
    <div className="mx-auto mb-1.5 flex w-full max-w-3xl flex-wrap items-center justify-center gap-x-3 gap-y-1 px-4 text-xs" data-testid="allowance">
      {out ? (
        <p role="status" className="inline-flex flex-wrap items-center gap-1.5 text-muted" data-testid="allowance-banner">
          <CircleAlert className="h-3.5 w-3.5 shrink-0 text-danger" aria-hidden /> {out}{" "}
          <a href={SUBSCRIPTION_PATH} className="text-ink underline underline-offset-2 hover:text-accent">
            {t("allowanceNotice.viewPlans", "View plans")}
          </a>
        </p>
      ) : null}
      {hints.length ? (
        <p className="inline-flex items-center gap-1.5 text-faint" data-testid="allowance-hint">
          <Gauge className="h-3.5 w-3.5" aria-hidden /> {hints.map((h) => h.text).join(" · ")}
        </p>
      ) : null}
    </div>
  );
}
