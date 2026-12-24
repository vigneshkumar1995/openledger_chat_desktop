import { useSelector } from "react-redux";
import { canUseAgenticV2 } from "@/lib/agentic-chat/eligibility";
import { isAgenticV2Enabled } from "@/lib/agentic-v2/flags";
import { useUserPlan } from "@/lib/chat/plan-store";

/** What this person can open: account sections, and the parts of Agentic Chat that need a paid plan. */
export function useAccess() {
  const signedIn = Boolean(useSelector((s) => s.auth.authToken));
  const { displayPlan, status } = useUserPlan();
  return { signedIn, plan: status === "ready" ? displayPlan : null, agentic: isAgenticV2Enabled() && signedIn && status === "ready" && canUseAgenticV2(displayPlan) };
}
