"use client";

/** A run that ended in RUN_ERROR (or lost its stream): what happened, and Retry when it can help. */

import { useState } from "react";
import { AlertTriangle, RotateCcw } from "lucide-react";
import { useCardActions } from "./card-actions";
import { CARD_BUTTON, CardShell } from "./card-shell";
import { NotEnoughCredits } from "./not-enough-credits";
import { UpgradeReply, UpgradeSheet, upgradeCopy } from "../plan-sheets";
import { isPlainSentence } from "@/lib/agentic-v2/friendly-error";
import { isGuestSignInCode } from "@/lib/agentic-v2/guest-gates";
import { useTranslation } from "react-i18next";
import { msg, tm } from "@/lib/i18n/msg";

const COPY = {
  overloaded: msg("agents:cards.error.overloaded", "The agent is busy right now."),
  thread_busy: msg("agents:cards.error.threadBusy", "This conversation is still answering something else."),
  user_busy: msg("agents:cards.error.userBusy", "You already have the maximum number of runs going."),
  no_access: msg("agents:cards.error.noAccess", "Your plan doesn't include this."),
  no_credits: msg("agents:cards.error.noCredits", "You've run out of credits."),
  agent_unavailable: msg("agents:cards.error.agentUnavailable", "The agent service isn't reachable."),
  timeout: msg("agents:cards.error.timeout", "This took too long and was stopped."),
  interrupted: msg("agents:cards.error.interrupted", "This run was interrupted."),
  fatal: msg("agents:cards.error.fatal", "This run failed."),
  internal: msg("agents:cards.error.internal", "Something went wrong on our side."),
};

/** The plan's limit: the upgrade sheet's own words, and the sheet itself one click away. */
function PlanLimitCard({ details }) {
  const { t } = useTranslation("agents");
  const [open, setOpen] = useState(false);
  const copy = upgradeCopy({ code: "plan_limit", details });
  return (
    <CardShell
      kind="error"
      role="alert"
      tone="danger"
      icon={AlertTriangle}
      title={copy.title}
      subtitle={copy.body}
      actions={
        <button type="button" onClick={() => setOpen(true)} className={CARD_BUTTON.primary} data-testid="plan-limit-upgrade">
          {t("common:actions.upgrade", "Upgrade")}
        </button>
      }
    >
      {open ? <UpgradeSheet code="plan_limit" details={details} onClose={() => setOpen(false)} /> : null}
    </CardShell>
  );
}

export function ErrorCard({ card, turnId }) {
  const { t } = useTranslation("agents");
  const { retry, signedIn } = useCardActions();
  const d = card.data || {};
  // A guest's run that hit a limit an account lifts: the same in-thread "Sign in" reply as a refused send.
  if (signedIn === false && isGuestSignInCode(d.code)) return <UpgradeReply code={d.code} details={d.details || {}} turnId={turnId} />;
  if (d.code === "plan_limit") return <PlanLimitCard details={d.details || {}} />;
  const copy = COPY[d.code] || COPY.fatal;
  const title = tm(t, copy);
  // The run's own message only when it reads as a sentence for people (never a log line or a code).
  const said = typeof d.message === "string" && isPlainSentence(d.message) && d.message.trim() !== copy.defaultValue && d.message.trim() !== title ? d.message.trim() : null;
  // Out of credits: the whole card in our card style, with one Top up / Upgrade (user, 2026-12-15).
  if (d.code === "no_credits") return <NotEnoughCredits variant="card" title={title} hint={said} />;
  return (
    <CardShell
      kind="error"
      role="alert"
      tone="danger"
      icon={AlertTriangle}
      title={title}
      subtitle={said}
      actions={
        d.retryable && turnId ? (
          <button type="button" onClick={() => retry(turnId)} className={CARD_BUTTON.secondary}>
            <RotateCcw className="h-3.5 w-3.5" aria-hidden /> {t("common:actions.retry", "Retry")}
          </button>
        ) : null
      }
    />
  );
}
