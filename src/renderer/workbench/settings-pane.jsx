import { useSelector } from "react-redux";
import { usePathname } from "next/navigation";
import { canUseAgenticV2 } from "@/lib/agentic-chat/eligibility";
import { isAgenticV2Enabled } from "@/lib/agentic-v2/flags";
import { useUserPlan } from "@/lib/chat/plan-store";
import { go } from "./history/history-provider";
import { PaneHeader } from "./history/history-pane";
import { moveFocus } from "./list-keys";
import { settingsFor } from "./settings-sections";

export function useSettingsAccess() {
  const signedIn = Boolean(useSelector((s) => s.auth.authToken));
  const { displayPlan, status } = useUserPlan();
  return { signedIn, agentic: isAgenticV2Enabled() && signedIn && status === "ready" && canUseAgenticV2(displayPlan) };
}

export function SettingsPane() {
  const access = useSettingsAccess();
  const pathname = usePathname();
  const groups = settingsFor(access);
  const items = groups.flatMap((g) => g.items);
  const active = items.find((i) => i.to === pathname) ?? items[0];
  return (
    <nav className="flex h-full min-h-0 flex-col" aria-label="Settings" data-testid="settings-pane">
      <PaneHeader title="Settings" />
      <div className="wb-scroll flex-1 px-1.5 pb-3" onKeyDown={moveFocus}>
        {groups.map((group) => (
          <div key={group.group} role="group" aria-label={group.group}>
            <h3 className="px-2 pb-1 pt-3 text-xs font-medium text-muted">{group.group}</h3>
            {group.items.map((item) => (
              <button key={item.id} type="button" data-item tabIndex={item === active ? 0 : -1} aria-current={item === active ? "page" : undefined} className="wb-row w-full text-left" onClick={() => go(item.to)}>
                <span className="truncate">{item.label}</span>
              </button>
            ))}
          </div>
        ))}
      </div>
    </nav>
  );
}
