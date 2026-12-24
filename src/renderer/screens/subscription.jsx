/**
 * Plans, as rows to compare (styles/plans.css). Prices, eligibility and
 * checkout stay in the shared component, so money logic exists once. Checkout opens in the
 * system browser (src/main/windows.js) and the plan reloads on return
 * (app/desktop-bridge.jsx).
 */
import { useEffect, useRef, useSyncExternalStore } from "react";
import { useSearchParams } from "next/navigation";
import { useSelector } from "react-redux";
import { AppShell } from "@/components/layout/app-shell";
import { SubscriptionPlans } from "@/components/subscription/subscription-plans";
import { beginResume, clearPendingUpgrade, endResume, getResumeServerSnapshot, getResumeSnapshot, peekPendingUpgrade, subscribeResume } from "@/lib/billing/pending-upgrade";
import { INTERVAL_PARAM, PLAN_PARAM, readInterval, readPlanId } from "@/lib/billing/subscription-nav";

/** A plan picked while signed out, taken up again once the session exists. */
function useResumedPlan() {
  const signedIn = Boolean(useSelector((s) => s.auth.authToken));
  const resuming = useSyncExternalStore(subscribeResume, getResumeSnapshot, getResumeServerSnapshot);
  const picked = useRef(null);
  useEffect(() => {
    if (!signedIn) return undefined;
    if (!picked.current) {
      picked.current = peekPendingUpgrade();
      if (!picked.current) return undefined;
      clearPendingUpgrade();
    }
    beginResume(picked.current);
    return endResume;
  }, [signedIn]);
  return resuming;
}

export default function SubscriptionScreen() {
  const query = useSearchParams();
  const resumed = useResumedPlan();
  const interval = readInterval(query.get(INTERVAL_PARAM)) || readInterval(resumed?.interval) || undefined;
  return (
    <AppShell>
      <div className="wb-scroll wb-plans h-full px-6 py-5" data-testid="plans">
        <SubscriptionPlans
          key={`${interval || "default"}:${resumed?.planId || ""}`}
          requestedPlanId={readPlanId(query.get(PLAN_PARAM)) || readPlanId(resumed?.planId)}
          initialInterval={interval}
        />
      </div>
    </AppShell>
  );
}
