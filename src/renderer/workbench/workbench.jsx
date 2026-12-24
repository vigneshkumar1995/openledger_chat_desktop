/**
 * The window: toolbar, activity rail, sidebar, the screen, inspector, status
 * bar. It mounts once; only the screen inside changes.
 */
import { useEffect, useRef, useState } from "react";
import { useSelector } from "react-redux";
import { useTranslation } from "react-i18next";
import { usePathname } from "next/navigation";
import { ArrowLeft, ArrowRight, Bot, Check, History, MessageSquare, PanelLeft, PanelRight, Search, Settings, Share2, UserRound, Wrench } from "lucide-react";
import { useDisplayIdentity } from "@/components/auth/use-display-name";
import { useWalletSession } from "@/components/providers/wallet-session-provider";
import { whenLogoutAllowed } from "@/lib/generation/leave-guard";
import { useOpenSettingsListener } from "@/lib/settings-open";
import { commandById, keysLabel } from "../../common/commands.js";
import { findTool, useToolText } from "../app/tools-catalog";
import { AskTextHost } from "./ask-text";
import { installKeys, runCommand, setCommandHistory } from "./command-runner";
import { IconButton, HistoryPane } from "./history/history-pane";
import { HistoryProvider, go, useHistoryList } from "./history/history-provider";
import { Inspector } from "./inspector";
import { LIMITS, fitLayout, layoutStore, useLayout } from "./layout";
import { Palette } from "./palette";
import { screenHandlers, slotRef, useScreenControls } from "./screen-controls";
import { settingsHref, SETTINGS } from "./settings-sections";
import { SettingsPane } from "./settings-pane";
import { Splitter } from "./splitter";
import { StatusBar } from "./status-bar";
import { ToolsPane } from "./tools-pane";
import { viewFor } from "./views";

const mac = window.heyopen.platform === "darwin";
const withKeys = (id) => {
  const { label, keys } = commandById(id);
  return keys ? `${label} (${keysLabel(keys, mac)})` : label;
};
const toolbarSlot = slotRef("toolbar");
const PANES = { history: HistoryPane, tools: ToolsPane, settings: SettingsPane };

export function Workbench({ children }) {
  return (
    <HistoryProvider>
      <Frame>{children}</Frame>
      <Palette />
      <AskTextHost />
    </HistoryProvider>
  );
}

function useWindowWidth() {
  const [width, setWidth] = useState(window.innerWidth);
  useEffect(() => {
    const onResize = () => setWidth(window.innerWidth);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  return width;
}

function Frame({ children }) {
  const view = viewFor(usePathname());
  const layout = useLayout();
  const width = useWindowWidth();
  const history = useHistoryList();
  const fit = fitLayout(layout, width, { sidebar: Boolean(view.sidebar), inspector: Boolean(view.inspector) });
  const Pane = PANES[view.sidebar];

  useEffect(() => installKeys(), []);
  useEffect(() => setCommandHistory(history), [history]);
  useOpenSettingsListener((tab) => go(settingsHref(tab)));

  return (
    <div className="wb" data-area={view.area}>
      <Toolbar view={view} sidebar={fit.sidebar > 0} inspector={fit.inspector > 0} />
      <div className="flex min-h-0 flex-1">
        <Rail area={view.area} />
        {Pane && fit.sidebar ? (
          <>
            <aside data-pane="sidebar" style={{ width: fit.sidebar }} className="wb-side"><Pane area={view.area} /></aside>
            <Splitter label="Resize sidebar" value={fit.sidebar} limit={LIMITS.sidebar} onChange={(sidebar) => layoutStore.set({ sidebar })} onCollapse={() => layoutStore.set({ sidebarOpen: false })} />
          </>
        ) : null}
        <main data-pane="main" tabIndex={-1} data-wide={layout.wide || undefined} className="wb-main">{children}</main>
        {fit.inspector ? (
          <>
            <Splitter reverse label="Resize inspector" value={fit.inspector} limit={LIMITS.inspector} onChange={(inspector) => layoutStore.set({ inspector })} onCollapse={() => layoutStore.set({ inspectorOpen: false })} />
            <aside data-pane="inspector" aria-label="Inspector" style={{ width: fit.inspector }} className="wb-side"><Inspector kind={view.inspector} /></aside>
          </>
        ) : null}
      </div>
      <StatusBar area={view.area} />
    </div>
  );
}

const AREAS = { chat: "New chat", agentic: "New agentic chat", tools: "AI Tools", history: "History", settings: "Settings", account: "HeyOpen" };
function useTitle(area) {
  const pathname = usePathname();
  const { rows, activeId } = useHistoryList();
  const localize = useToolText();
  if (area === "chat" || area === "agentic") return rows.find((r) => r.id === activeId)?.title || AREAS[area];
  if (area === "tools") {
    const tool = findTool(pathname.split("/")[2] ?? "");
    return tool ? localize(tool).name : AREAS.tools;
  }
  if (area === "settings") return SETTINGS.flatMap((g) => g.items).find((i) => i.to === pathname)?.label ?? AREAS.settings;
  return AREAS[area];
}

function Toolbar({ view, sidebar, inspector }) {
  const { t } = useTranslation("common");
  const { canShare, shareCopied } = useScreenControls();
  const title = useTitle(view.area);
  useEffect(() => {
    document.title = title === "HeyOpen" ? title : `${title} - HeyOpen`;
  }, [title]);
  return (
    <header className="wb-toolbar">
      <IconButton label="Toggle sidebar" title={withKeys("sidebar.toggle")} aria-pressed={sidebar} disabled={!view.sidebar} onClick={() => runCommand("sidebar.toggle")}><PanelLeft /></IconButton>
      <IconButton label="Back" title={withKeys("go.back")} onClick={() => runCommand("go.back")}><ArrowLeft /></IconButton>
      <IconButton label="Forward" title={withKeys("go.forward")} onClick={() => runCommand("go.forward")}><ArrowRight /></IconButton>
      <h1 className="wb-title" data-testid="window-title">{title}</h1>
      <button type="button" className="wb-search" onClick={() => runCommand("palette.open")}>
        <Search aria-hidden /> <span className="flex-1 truncate text-left">Search everything</span> <kbd>{keysLabel("CmdOrCtrl+K", mac)}</kbd>
      </button>
      <div ref={toolbarSlot} className="wb-actions" />
      {canShare ? <IconButton label={shareCopied ? t("actions.copied", "Copied") : t("actions.share", "Share")} onClick={() => screenHandlers().share?.()}>{shareCopied ? <Check /> : <Share2 />}</IconButton> : null}
      <IconButton label="Toggle inspector" title={withKeys("inspector.toggle")} aria-pressed={inspector} disabled={!view.inspector} onClick={() => runCommand("inspector.toggle")}><PanelRight /></IconButton>
    </header>
  );
}

const PLACES = [
  ["chat", "go.chat", MessageSquare],
  ["agentic", "go.agentic", Bot],
  ["tools", "go.tools", Wrench],
  ["history", "go.history", History],
];
function Rail({ area }) {
  return (
    <nav aria-label="Areas" className="wb-rail">
      {PLACES.map(([id, command, Icon]) => (
        <IconButton key={id} label={commandById(command).label} title={withKeys(command)} aria-current={area === id ? "page" : undefined} onClick={() => runCommand(command)}><Icon /></IconButton>
      ))}
      <span className="flex-1" />
      <IconButton label="Settings" title={withKeys("settings.open")} aria-current={area === "settings" ? "page" : undefined} onClick={() => runCommand("settings.open")}><Settings /></IconButton>
      <AccountButton />
    </nav>
  );
}

function AccountButton() {
  const { t } = useTranslation(["chat", "app"]);
  const signedIn = Boolean(useSelector((s) => s.auth.authToken));
  const userInfo = useSelector((s) => s.auth.userInfo);
  const { name } = useDisplayIdentity({ userInfo });
  const { performLogout } = useWalletSession();
  const [busy, setBusy] = useState(false);
  const button = useRef(null);
  if (!signedIn) {
    const label = t("app:auth.connectLabel", "Sign in / Sign up");
    return <IconButton label={label} onClick={() => go(`/login?from=${encodeURIComponent(window.location.pathname)}`)}><UserRound /></IconButton>;
  }
  const open = async () => {
    setBusy(true);
    const choice = await window.heyopen
      .menu([{ id: "who", label: name || "Signed in", enabled: false }, { type: "separator" }, { id: "account", label: "Profile and security" }, { id: "plans", label: "Plans" }, { id: "usage", label: "Usage" }, { type: "separator" }, { id: "out", label: t("chat:account.logOut", "Log Out") }])
      .finally(() => setBusy(false));
    button.current?.focus();
    if (choice === "out") whenLogoutAllowed(() => performLogout());
    else if (choice) go(settingsHref(choice));
  };
  return (
    <button ref={button} type="button" aria-haspopup="menu" aria-expanded={busy} aria-label={`Account: ${name || "signed in"}`} title={name} className="wb-avatar" onClick={open}>
      {(name || "?").slice(0, 1).toUpperCase()}
    </button>
  );
}
