/**
 * The shell of Agentic Chat's side pages. A page keeps its content and gets the
 * desktop frame: title and buttons in the window's top bar, and the same gates
 * as on the web (signed in, and on a plan that has it).
 */
import { Lock } from "lucide-react";
import { useTranslation } from "react-i18next";
import { PlanCheckFailed } from "@/components/agentic-v2/plan-check";
import { agenticV2PlanGate } from "@/lib/agentic-chat/eligibility";
import { SUBSCRIPTION_PATH } from "@/lib/billing/plans";
import { useUserPlan } from "@/lib/chat/plan-store";
import { useSendGate } from "@/lib/chat/send-gate";
import { PageFrame, PageState } from "@desktop/kit/page";

/** What to show instead of the page, or null when it may be used. */
export function useGate(minPlan) {
  const { t } = useTranslation("agents");
  const { signedIn, requireSignIn } = useSendGate();
  const { displayPlan, status, reload } = useUserPlan();
  if (!signedIn) return <PageState icon={Lock} title={t("v2Page.gate.signInTitle", "Sign in to continue")} action={<button type="button" className="wb-button wb-primary" onClick={() => requireSignIn()}>{t("v2Page.gate.signIn", "Sign in")}</button>} />;
  const gate = agenticV2PlanGate(status, displayPlan, minPlan);
  if (gate === "checking") return <PageState busy title={t("v2Page.checkingPlan", "Checking your plan…")} />;
  if (gate === "error") return <PlanCheckFailed reload={reload} />;
  if (gate === "denied") return <PageState icon={Lock} title={t("v2Page.gate.proTitle", "Agentic Chat is a Pro feature")} action={<a className="wb-button wb-primary" href={SUBSCRIPTION_PATH}>{t("v2Page.gate.viewPlans", "View plans")}</a>} />;
  return null;
}

export function V2Page({ title, subtitle, actions, children, skipGates = false, testId, minPlan }) {
  const gate = useGate(minPlan);
  const closed = skipGates ? null : gate;
  return (
    <PageFrame title={title} tools={closed ? null : actions} wide={false} data-testid={testId}>
      {closed ?? <div className="wb-shared kit-column">{subtitle ? <p className="kit-lede">{subtitle}</p> : null}{children}</div>}
    </PageFrame>
  );
}
