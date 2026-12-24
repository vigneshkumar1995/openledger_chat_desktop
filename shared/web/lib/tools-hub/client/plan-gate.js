import { toolNeedsPro } from "@/lib/tools-hub/plan";

/**
 * The browser's early word on a Pro-only tool, before anything is uploaded or sent. The server
 * is the authority (402 upgrade_required); this only spares a Free account the round trip.
 *
 * A plan answer counts only when it belongs to this session's token: just after a sign-in the
 * store still holds the guest's "Free", which must not stop a Pro account.
 *
 * `upgradeFirst`: open the upgrade sheet instead of running.
 * `waitForPlan`: a guest's kept run should not replay yet (its plan is not known).
 */
export function proGate({ tool, plan, authToken }) {
  if (!toolNeedsPro(tool)) return { upgradeFirst: false, waitForPlan: false };
  const ours = plan.forToken === authToken;
  return {
    upgradeFirst: ours && plan.status === "ready" && !plan.isUpgraded,
    waitForPlan: !ours || (plan.status !== "ready" && plan.status !== "error"),
  };
}
