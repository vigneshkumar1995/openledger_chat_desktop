/** Cancel a subscription, with the web app's short survey. Signed in only. */
import { redirect, useSearchParams } from "next/navigation";
import { useSelector } from "react-redux";
import { CancellationSurveyPage } from "@/components/subscription/cancellation-survey-page";
import { authHref } from "@/lib/auth/auth-page";

const PLAN = /^[A-Z+_-]{2,20}$/i;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

export default function CancellationSurveyScreen() {
  const query = useSearchParams();
  const signedIn = Boolean(useSelector((s) => s.auth.authToken));
  if (!signedIn) redirect(authHref(`/cancellation-survey${query.size ? `?${query}` : ""}`));
  const plan = query.get("plan") ?? "";
  const day = query.get("access_until") ?? "";
  return <CancellationSurveyPage plan={PLAN.test(plan) ? plan.toUpperCase() : null} accessUntil={DAY.test(day) ? day : null} />;
}
