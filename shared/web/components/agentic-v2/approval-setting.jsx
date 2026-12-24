"use client";

/**
 * F25: "Ask before a step costs more than N credits", the user's
 * approval_usd (0–5 USD on the server), shown and typed in whole credits at
 * Studio's rate. Without a rate it falls back to dollars rather than
 * guessing a conversion.
 */

import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { buttonSecondary } from "@/components/modals/settings-ui";
import { APPROVAL_USD_DEFAULT, APPROVAL_USD_MAX } from "@/lib/agentic-v2/approval-params";
import { useCreditsRate } from "@/lib/billing/usage-store";

const isRate = (rate) => typeof rate === "number" && Number.isFinite(rate) && rate > 0;

/** The most whole credits the threshold can be at `rate` (APPROVAL_USD_MAX in credits). */
export const maxThresholdCredits = (rate) => Math.floor(APPROVAL_USD_MAX * rate + 1e-9);

/** approval_usd as the field shows it: whole credits at `rate`, else dollars. */
export function thresholdText(usd, rate) {
  if (!isRate(rate)) return String(usd);
  return String(Math.min(maxThresholdCredits(rate), Math.round(usd * rate)));
}

/**
 * What the user typed → {usd} to save, or {error}. Never rounds the input
 * into something else: whole credits 0–max at `rate` (saved as credits /
 * rate, the server's USD contract), else dollars 0–5 with at most 2 decimals.
 */
export function parseThreshold(text, rate) {
  const raw = String(text ?? "").trim();
  if (isRate(rate)) {
    if (!/^\d+$/.test(raw) || Number(raw) > maxThresholdCredits(rate)) return { error: "credits" };
    return { usd: Number(raw) / rate };
  }
  if (!/^\d+(\.\d+)?$/.test(raw) || Number(raw) > APPROVAL_USD_MAX) return { error: "range" };
  if (!/^\d+(\.\d{1,2})?$/.test(raw)) return { error: "decimals" };
  return { usd: Number(raw) };
}

export function ApprovalSetting({ preferences }) {
  const { t } = useTranslation("agents");
  const rate = useCreditsRate();
  const [usd, setUsd] = useState(null);
  const [typed, setTyped] = useState(null); // null = show the saved value
  const [status, setStatus] = useState("idle"); // idle|saving|saved|error
  const loaded = useRef(false);
  useEffect(() => {
    if (!preferences || loaded.current) return;
    loaded.current = true;
    preferences
      .load()
      .then((p) => setUsd(typeof p?.approval_usd === "number" ? p.approval_usd : APPROVAL_USD_DEFAULT))
      .catch(() => setUsd(APPROVAL_USD_DEFAULT));
  }, [preferences]);
  if (!preferences || usd === null) return null;
  const credits = isRate(rate);
  const value = typed ?? thresholdText(usd, rate);
  const parsed = parseThreshold(value, rate);
  const invalidText =
    parsed.error === "credits"
      ? t("usagePanel.approval.invalidCredits", "Enter a whole number of credits from 0 to {{max}}.", { max: maxThresholdCredits(rate) })
      : parsed.error === "decimals"
        ? t("usagePanel.approval.invalidDecimals", "Use at most 2 decimal places, like 0.55.")
        : parsed.error === "range"
          ? t("usagePanel.approval.invalid", "Pick an amount from $0 to $5.")
          : null;
  async function save() {
    if (parsed.error) return;
    setStatus("saving");
    try {
      const out = await preferences.save(parsed.usd);
      setUsd(typeof out?.approval_usd === "number" ? out.approval_usd : parsed.usd);
      setTyped(null);
      setStatus("saved");
    } catch {
      setStatus("error");
    }
  }
  return (
    <div className="py-4" data-testid="approval-setting">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
        <h4 className="text-sm font-medium text-ink">{t("usagePanel.approval.product", "Agentic Chat")}</h4>
        <label className="flex flex-wrap items-center gap-2 text-[13px] text-ink">
          {credits ? t("usagePanel.approval.askCredits", "Ask before a step costs more than") : t("usagePanel.approval.askUsd", "Ask before a step costs more than $")}
          <input
            aria-label={credits ? t("usagePanel.approval.ariaCredits", "Approval threshold in credits") : t("usagePanel.approval.aria", "Approval threshold in dollars")}
            aria-invalid={invalidText ? true : undefined}
            type="number"
            min="0"
            max={credits ? maxThresholdCredits(rate) : APPROVAL_USD_MAX}
            step={credits ? 1 : 0.01}
            value={value}
            onChange={(e) => {
              setTyped(e.target.value);
              setStatus("idle");
            }}
            className="w-24 rounded-lg border border-line bg-canvas px-3 py-2 text-sm text-ink focus:border-accent focus:outline-none"
          />
          {credits ? <span>{t("usagePanel.approval.unitCredits", "credits")}</span> : null}
          <button type="button" disabled={Boolean(invalidText) || status === "saving"} onClick={save} className={buttonSecondary}>
            {status === "saving" ? t("usagePanel.approval.saving", "Saving…") : status === "saved" ? t("usagePanel.approval.saved", "Saved") : t("common:actions.save", "Save")}
          </button>
        </label>
      </div>
      <p className={`mt-2 text-[13px] ${invalidText || status === "error" ? "text-danger" : "text-muted"}`} data-testid="approval-help">
        {invalidText ||
          (status === "error"
            ? t("usagePanel.approval.failed", "Couldn't save. Try again.")
            : credits
              ? t("usagePanel.approval.helpCoverage", "Code tasks, connector actions and Google actions estimated under this run without asking. 0 asks before each one. Pictures never ask, and a video always shows its price for you to confirm.")
              : t("usagePanel.approval.helpCoverageUsd", "Code tasks, connector actions and Google actions estimated under this run without asking. $0 asks before each one. Pictures never ask, and a video always shows its price for you to confirm."))}
      </p>
    </div>
  );
}
