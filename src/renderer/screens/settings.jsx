/** Settings: one address per section, chosen in the sidebar. The bodies are the web app's own; the frame is not. */
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { AccountPanel } from "@/components/account/account-panel";
import { AgenticMemoryBody } from "@/components/agentic-v2/memory-panel";
import { AgenticPrivacyBody } from "@/components/agentic-v2/privacy-panel";
import { LanguageSwitcher } from "@/components/i18n/language-switcher";
import { BillingTab } from "@/components/modals/billing-tab";
import { CreditsTab } from "@/components/modals/credits-tab";
import { MemoryPanel } from "@/components/modals/memory-modal";
import { StorageTab } from "@/components/modals/storage-tab";
import { UsagePage } from "@/components/modals/usage-page";
import { agenticApi } from "@/lib/agentic-v2/agentic-api";
import { announcePreferences } from "@/lib/agentic-v2/preferences-events";
import { openSubscriptionPage } from "@/lib/billing/subscription-nav";
import { settingsRequest } from "@/lib/settings-open";
import { useTheme } from "@/lib/theme";
import { ScreenNotFound } from "../app/screen-states";
import { navigate } from "../next/location-store";
import { agenticHistory } from "../workbench/history/agentic-history";
import { go } from "../workbench/history/history-provider";
import { settingsHref } from "../workbench/settings-sections";
import { useSettingsAccess } from "../workbench/settings-pane";

const api = agenticApi();
const usagePreferences = {
  load: () => api.preferences(),
  save: async (usd) => {
    const out = await api.setPreferences({ approval_usd: usd });
    announcePreferences({ approval_usd: out?.approval_usd ?? usd });
    return out;
  },
};

const BODIES = {
  general: General,
  storage: StorageTab,
  account: ({ query }) => <AccountPanel initialTab={query.get("tab") === "security" ? "security" : "profile"} />,
  billing: () => <BillingTab onNavigateTab={(tab) => go(settingsHref(settingsRequest(tab).tab))} onOpenPlans={openSubscriptionPage} onCancelled={(href) => navigate(href)} />,
  usage: ({ agentic }) => <UsagePage preferences={agentic ? usagePreferences : undefined} />,
  credits: CreditsTab,
  memory: Memory,
  privacy: ({ agentic }) => (agentic ? <AgenticPrivacyBody api={api} onDeleted={() => agenticHistory.refresh()} onMatureChange={(mature) => announcePreferences({ mature_content: mature })} /> : <Unavailable />),
};
const NEEDS_ACCOUNT = new Set(["account", "billing", "credits"]);
const Unavailable = () => <p className="text-sm text-muted">This is part of Agentic Chat, which comes with paid plans.</p>;

export default function SettingsScreen({ section, query }) {
  const access = useSettingsAccess();
  const Body = BODIES[section];
  if (!Body) return <ScreenNotFound />;
  return (
    <div className="wb-scroll h-full" data-testid={`settings-${section}`}>
      <div className="mx-auto max-w-3xl px-6 py-6">
        {NEEDS_ACCOUNT.has(section) && !access.signedIn ? <SignInFirst /> : <Body query={query} agentic={access.agentic} />}
      </div>
    </div>
  );
}

function SignInFirst() {
  return (
    <div className="flex flex-col items-start gap-3">
      <p className="text-sm text-muted">Sign in to see this.</p>
      <button type="button" className="wb-button wb-primary" onClick={() => navigate(`/login?from=${encodeURIComponent(window.location.pathname)}`)}>Sign in</button>
    </div>
  );
}

function Memory({ agentic }) {
  const [tab, setTab] = useState("agentic");
  if (!agentic) return <MemoryPanel heading="Memory" />;
  return (
    <>
      <div className="wb-segments mb-5 max-w-sm" role="group" aria-label="Which chats">
        <button type="button" aria-pressed={tab === "agentic"} onClick={() => setTab("agentic")}>Agentic Chat</button>
        <button type="button" aria-pressed={tab === "quick"} onClick={() => setTab("quick")}>Quick Chat</button>
      </div>
      {tab === "agentic" ? <AgenticMemoryBody api={api} /> : <MemoryPanel heading="Quick Chat memory" />}
    </>
  );
}

const TOGGLES = [
  ["launchAtLogin", "Open at login", "Start HeyOpen when you sign in to this computer."],
  ["closeToTray", "Keep running when the last window is closed", "Answers carry on, and HeyOpen stays in the menu bar or system tray."],
  ["notifications", "Notifications", "Tell me when an answer finishes while HeyOpen is in the background."],
  ["autoUpdate", "Download updates automatically", "Updates install the next time HeyOpen restarts."],
];
const THEMES = [["light", "Light"], ["dark", "Dark"], ["system", "Match system"]];
const UPDATE_TEXT = {
  checking: "Checking for updates…",
  none: "You have the latest version.",
  available: "An update is available.",
  downloading: "Downloading the update…",
  ready: "The update is ready. Restart to install it.",
  unsupported: "This build doesn’t update itself.",
  error: "Couldn’t check for updates. Try again later.",
};

function Switch({ checked, onChange, labelledBy, disabled }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-labelledby={labelledBy} disabled={disabled} onClick={() => onChange(!checked)} className="wb-switch"><span /></button>
  );
}

function General() {
  const { t } = useTranslation("app");
  const { preferences, updates, versions } = window.heyopen;
  const [prefs, setPrefs] = useState(null);
  const [update, setUpdate] = useState({ status: "idle" });
  const [theme, setTheme] = useTheme();
  useEffect(() => void preferences.get().then(setPrefs), [preferences]);
  useEffect(() => updates.onState(setUpdate), [updates]);
  const change = async (key, value) => setPrefs(await preferences.set({ [key]: value }));
  return (
    <>
      <ul className="divide-y divide-line border-y border-line">
        <li className="wb-setting">
          <span>{t("settings.appearance.theme", "Theme")}</span>
          <div className="wb-segments !w-auto" role="group" aria-label={t("settings.appearance.theme", "Theme")}>
            {THEMES.map(([value, label]) => <button key={value} type="button" className="px-3" aria-pressed={theme === value} onClick={() => setTheme(value)}>{label}</button>)}
          </div>
        </li>
        <li className="wb-setting"><span>{t("settings.appearance.language", "Language")}</span><LanguageSwitcher /></li>
        {TOGGLES.map(([key, label, hint]) => (
          <li key={key} className="wb-setting">
            <div><p id={`pref-${key}`}>{label}</p><p className="mt-0.5 text-xs text-muted">{hint}</p></div>
            <Switch checked={Boolean(prefs?.[key])} disabled={!prefs} labelledBy={`pref-${key}`} onChange={(v) => change(key, v)} />
          </li>
        ))}
      </ul>
      <div className="wb-setting">
        <p className="text-muted" aria-live="polite">HeyOpen {versions.app}. {UPDATE_TEXT[update.status] ?? ""}</p>
        {update.status === "ready" ? <button type="button" className="wb-button wb-primary" onClick={() => updates.install()}>Restart and install</button> : <button type="button" className="wb-button" disabled={update.status === "checking"} onClick={() => updates.check()}>Check for updates</button>}
      </div>
    </>
  );
}
