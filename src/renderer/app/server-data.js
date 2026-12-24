/**
 * What the web app's root layout supplies from the server on every page:
 * the model catalogue and the guest credit balance. The desktop app asks for
 * the catalogue from the same backend's GET /api/models.
 */
import { useEffect } from "react";
import { useSelector } from "react-redux";
import { onRefresh } from "next/navigation";
import { seedCatalog, setCatalogRefresher } from "@/lib/chat/model-store";
import { seedGuestCredits, setGuestCreditsRefresher } from "@/lib/guest/credits";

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

export function ServerData() {
  const authToken = useSelector((s) => s.auth.authToken);
  useEffect(() => setCatalogRefresher(() => void refreshCatalog()), []);
  useEffect(() => setGuestCreditsRefresher(refreshGuestCredits), []);
  useEffect(() => onRefresh(() => void refreshCatalog()), []);
  useEffect(() => {
    void refreshCatalog();
    refreshGuestCredits();
  }, [authToken]);
  return null;
}
