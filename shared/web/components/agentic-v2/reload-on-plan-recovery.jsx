"use client";

/**
 * Agentic Chat pages load their data once, on mount. If the API was down
 * then, the plan check fails too and the page shows "Couldn't check your
 * plan"; when the check later succeeds, this remounts the page so its data
 * loads again, instead of leaving an empty Library or studio behind.
 */

import { Fragment } from "react";
import { useUserPlan } from "@/lib/chat/plan-store";

export function ReloadOnPlanRecovery({ children }) {
  const { recoveries } = useUserPlan();
  return <Fragment key={recoveries || 0}>{children}</Fragment>;
}
