/**
 * Picking up an upgrade that was interrupted by signing in.
 * ------------------------------------------------------------------
 * Someone presses a plan (on the marketing site, or on /subscription
 * while signed out), signs in, and lands here on /chat.
 * lib/billing/pending-upgrade.js carried the plan across that page load;
 * this sends them to the plans PAGE with that plan, whose checkout then
 * opens by itself (`?plan=`), so they finish paying instead of hunting
 * for the plan a second time. The popup this used to open is gone
 * (2026-12-21): every way to the plans is /subscription now.
 *
 * ⚠️ IT WAITS FOR A SESSION, NOT JUST FOR THE PAGE. The plan grid will
 * not open a checkout until it knows who is asking, and a guest sent to
 * /subscription would only be asked to sign in again.
 *
 * ⚠️ IT FIRES ONCE AND FORGETS. The note is cleared as it is read, so
 * coming back to the chat does not send them to the plans again.
 */

"use client";

import { useEffect, useRef } from "react";
import { useSelector } from "react-redux";
import { clearPendingUpgrade, peekPendingUpgrade } from "@/lib/billing/pending-upgrade";
import { openSubscriptionPage } from "@/lib/billing/subscription-nav";
import { useIsClient } from "@/lib/use-is-client";

export function ResumeUpgrade() {
  const isClient = useIsClient();
  const authToken = useSelector((s) => s.auth.authToken);
  const signedIn = Boolean(authToken) && isClient;
  const consumed = useRef(false);

  useEffect(() => {
    if (!isClient || consumed.current || !signedIn) return;
    const note = peekPendingUpgrade();
    if (!note) return;
    consumed.current = true;
    clearPendingUpgrade();
    openSubscriptionPage({ plan: note.planId, interval: note.interval || undefined });
  }, [isClient, signedIn]);

  return null;
}
