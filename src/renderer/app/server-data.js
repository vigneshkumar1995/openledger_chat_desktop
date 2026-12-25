/**
 * What the web app's root layout supplies from the server on every page:
 * the model catalogue and the guest credit balance. The desktop app asks for
 * the catalogue from the same backend's GET /api/models.
 */
import { createElement, useEffect, useState } from "react";
import { useSelector } from "react-redux";
import { onRefresh } from "next/navigation";
import { UserInfoFetcher } from "@/components/providers/user-info-fetcher";
import { refreshUsage } from "@/lib/billing/usage-store";
import { seedCatalog, setCatalogRefresher } from "@/lib/chat/model-store";
import { planStore } from "@/lib/chat/plan-store";
import { seedGuestCredits, setGuestCreditsRefresher } from "@/lib/guest/credits";
import { useOnReconnect } from "./connection";

export function shapeCatalog(body) {
  const models = Array.isArray(body) ? body : (body?.models ?? body?.data);
  return Array.isArray(models) ? { models, degraded: Boolean(body?.degraded) } : { models: [], degraded: true };
}

let latest = 0;
export async function refreshCatalog(fetchImpl = fetch) {
  const mine = ++latest;
  let next;
  try {
    const res = await fetchImpl("/api/models", { cache: "no-store" });
    next = res.ok ? shapeCatalog(await res.json()) : { models: [], degraded: true };
  } catch {
    next = { models: [], degraded: true };
  }
  if (mine === latest) seedCatalog(next);
}

/**
 * ⚠️ No backend route tells a client a guest's balance (the web app renders it
 * into the page), so it stays unknown. `null`, not `{ failed: true }`: the UI
 * reads a failure as "no credits left" and would lock every guest out. The
 * backend checks and charges each guest request, and its refusal sets the lock.
 */
const refreshGuestCredits = () => seedGuestCredits(null);

/** The account and its key are read once at sign-in. Started without a connection, they are read again when there is one. */
export function SessionData() {
  const [round, setRound] = useState(0);
  const { authToken, userInfo, apiKey } = useSelector((s) => s.auth);
  useOnReconnect(() => authToken && !(userInfo && apiKey) && setRound((n) => n + 1));
  return createElement(UserInfoFetcher, { key: round });
}

export function ServerData() {
  const authToken = useSelector((s) => s.auth.authToken);
  useEffect(() => setCatalogRefresher(() => void refreshCatalog()), []);
  useEffect(() => setGuestCreditsRefresher(refreshGuestCredits), []);
  useEffect(() => onRefresh(() => void refreshCatalog()), []);
  useOnReconnect(() => {
    void refreshCatalog();
    if (!authToken) return;
    if (planStore.getStatus() === "error") planStore.reload();
    refreshUsage({ force: true });
  });
  useEffect(() => {
    void refreshCatalog();
    refreshGuestCredits();
  }, [authToken]);
  return null;
}
