"use client";

/**
 * The shell of the v2 side pages (Projects, Library, Assistants): the app
 * shell, a back link to Agentic Chat, and the same gates as the chat
 * screen — signed in, and `minPlan` (every plan by default since T1).
 * Content renders only past the gates.
 */

import { ArrowLeft, Lock } from "lucide-react";
import { useTranslation } from "react-i18next";
import { AppShell } from "@/components/layout/app-shell";
import { useSendGate } from "@/lib/chat/send-gate";
import { useUserPlan } from "@/lib/chat/plan-store";
import { SUBSCRIPTION_PATH } from "@/lib/billing/plans";
import { AGENTIC_CHAT_PATH } from "@/lib/agentic-chat/constants";
import { agenticV2PlanGate } from "@/lib/agentic-chat/eligibility";
import { PlanCheckFailed } from "./plan-check";
import { useIsClient } from "@/lib/use-is-client";

/** `back`: the "← Agentic Chat" link above the title. Off on the Library and the tools page (user, 2026-12-18). */
export function V2Page({ title, subtitle, actions, children, skipGates = false, testId, minPlan, back = true }) {
  const { t } = useTranslation("agents");
  const isClient = useIsClient();
  const { signedIn, requireSignIn } = useSendGate();
  const { displayPlan, status, reload } = useUserPlan();
  const gate = agenticV2PlanGate(status, displayPlan, minPlan);
  let body;
  if (!isClient) body = null;
  else if (!skipGates && !signedIn) body = <Gate title={t("v2Page.gate.signInTitle", "Sign in to continue")} action={<button type="button" className={cta} onClick={() => requireSignIn()}>{t("v2Page.gate.signIn", "Sign in")}</button>} />;
  else if (!skipGates && gate === "checking") body = <p className="py-16 text-center text-sm text-faint">{t("v2Page.checkingPlan", "Checking your plan…")}</p>;
  else if (!skipGates && gate === "error") body = <PlanCheckFailed reload={reload} />;
  else if (!skipGates && gate === "denied") body = <Gate title={t("v2Page.gate.proTitle", "Agentic Chat is a Pro feature")} action={<a className={cta} href={SUBSCRIPTION_PATH}>{t("v2Page.gate.viewPlans", "View Plans")}</a>} />;
  else body = children;
  const content = (
    <div className="mx-auto w-full max-w-5xl px-4 py-6" data-testid={testId}>
      {back ? (
        <a href={AGENTIC_CHAT_PATH} className="mb-3 inline-flex items-center gap-1 text-xs text-muted hover:text-ink" data-testid="v2-page-back">
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden /> {t("v2Page.back", "Agentic Chat")}
        </a>
      ) : null}
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-medium text-ink">{title}</h1>
          {subtitle ? <p className="text-sm text-muted">{subtitle}</p> : null}
        </div>
        {body === children ? actions : null}
      </div>
      {body}
    </div>
  );
  if (skipGates) return content;
  return (
    <AppShell>
      <div className="h-full overflow-y-auto bg-canvas">{content}</div>
    </AppShell>
  );
}

const cta = "rounded-lg bg-accent px-3 py-1.5 text-sm font-semibold text-on-accent transition hover:bg-accent-hover";

function Gate({ title, action }) {
  return (
    <div className="mx-auto flex max-w-md flex-col items-center gap-3 py-16 text-center">
      <Lock className="h-7 w-7 text-muted" aria-hidden />
      <h2 className="font-display text-xl font-medium text-ink">{title}</h2>
      {action}
    </div>
  );
}
