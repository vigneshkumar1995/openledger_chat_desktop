"use client";

/**
 * "23% off your first month": the pill under a monthly price while the
 * first-month offer is on (lib/billing/first-month-offer.js).
 *
 * In the app's own accent, the same tokens as the "Save 10%" badge on the
 * Monthly/Yearly controls, so the two offers read as one family in both
 * themes rather than adding a colour the theme does not have.
 */

import { useTranslation } from "react-i18next";

export function FirstMonthBadge({ percent, className = "" }) {
  const { t } = useTranslation("account");
  return (
    <span
      data-first-month-badge
      className={`inline-flex w-fit items-center rounded-full bg-accent/12 px-2.5 py-1 text-xs font-semibold text-accent ${className}`}
    >
      {t("plans.firstMonth.off", "{{percent}}% off your first month", { percent })}
    </span>
  );
}
