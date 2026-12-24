import { useEffect, useState, useSyncExternalStore } from "react";
import { useSelector } from "react-redux";
import { useCurrentGeneration } from "@/lib/generation/active-generations";
import { formatCreditsCompact } from "@/lib/billing/usage";
import { useUsage } from "@/lib/billing/usage-store";
import { planName } from "@/lib/billing/plans";
import { useCatalogStatus, useSelectedModelEntry } from "@/lib/chat/model-store";
import { useUserPlan } from "@/lib/chat/plan-store";
import { runCommand } from "./command-runner";
import { go, useHistoryList } from "./history/history-provider";
import { useNotice } from "./notice";

const useOnline = () =>
  useSyncExternalStore(
    (l) => {
      window.addEventListener("online", l);
      window.addEventListener("offline", l);
      return () => {
        window.removeEventListener("online", l);
        window.removeEventListener("offline", l);
      };
    },
    () => navigator.onLine,
  );
const DOING = { text: "Answering…", image: "Making an image…", video: "Making a video…" };

export function StatusBar({ area }) {
  const signedIn = Boolean(useSelector((s) => s.auth.authToken));
  const isOnline = useOnline();
  const generation = useCurrentGeneration();
  const model = useSelectedModelEntry();
  const catalog = useCatalogStatus();
  const { displayPlan, status } = useUserPlan();
  const { usage } = useUsage();
  const { rows } = useHistoryList();
  const credits = signedIn ? formatCreditsCompact(usage?.remaining) : null;
  const notice = useNotice();
  const [update, setUpdate] = useState(null);
  useEffect(() => window.heyopen.updates.onState(setUpdate), []);

  return (
    <footer className="wb-status" data-testid="status-bar">
      <span role="status" className="min-w-0 truncate">
        {notice || (!isOnline ? "Offline. Your chats are still here; answers need a connection." : catalog === "error" ? "HeyOpen’s servers can’t be reached." : generation ? DOING[generation.kind] ?? "Working…" : "Ready")}
      </span>
      <span className="flex-1" />
      {area === "history" ? <span>{rows.length === 1 ? "1 chat" : `${rows.length} chats`}</span> : null}
      {area === "chat" && model ? <button type="button" onClick={() => runCommand("model.choose")} title="Choose a model">{model.label}</button> : null}
      {credits ? <button type="button" onClick={() => go("/settings/usage")} title="Usage">{credits} credits</button> : null}
      {signedIn && status === "ready" ? <button type="button" onClick={() => go("/subscription")} title="Plans">{planName(displayPlan)}</button> : null}
      {update?.status === "ready" ? <button type="button" onClick={() => window.heyopen.updates.install()}>Restart to update</button> : null}
    </footer>
  );
}
