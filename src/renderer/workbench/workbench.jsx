/**
 * The window: one full-height sidebar, the screen under a slim header, and an
 * optional details panel. It mounts once; only the screen inside changes.
 */
import { Suspense, lazy, useEffect, useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { usePathname } from "next/navigation";
import { Check, ChevronRight, PanelRight, Share2 } from "lucide-react";
import { useCatalogStatus } from "@/lib/chat/model-store";
import { useOpenSettingsListener } from "@/lib/settings-open";
import { findTool, useToolText } from "../app/tools-catalog";
import { AskTextHost } from "./ask-text";
import { installKeys, runCommand, setCommandHistory } from "./command-runner";
import { IconButton, tip } from "./controls";
import { HistoryProvider, go, useHistoryList } from "./history/history-provider";
import { Inspector } from "./inspector";
import { LIMITS, fitLayout, layoutStore, useLayout } from "./layout";
import { useNotice } from "./notice";
import { Palette } from "./palette";
import { screenHandlers, slotRef, useScreenControls } from "./screen-controls";
import { Overlay } from "./overlay";
import { useOverlay } from "./overlay-state";
import { SettingsDialog } from "./settings-dialog";
import { settingsHref } from "./settings-sections";
import { Sidebar, WindowControls } from "./sidebar";
import { Splitter } from "./splitter";
import { StartPanel } from "./start-panel";
import { viewFor } from "./views";

const toolbarSlot = slotRef("toolbar");
const resized = (l) => {
  window.addEventListener("resize", l);
  return () => window.removeEventListener("resize", l);
};
const network = (l) => {
  window.addEventListener("online", l);
  window.addEventListener("offline", l);
  return () => {
    window.removeEventListener("online", l);
    window.removeEventListener("offline", l);
  };
};

export function Workbench({ children }) {
  return (
    <HistoryProvider>
      <Frame>{children}</Frame>
      <Overlays />
      <Palette />
      <AskTextHost />
    </HistoryProvider>
  );
}

const Plans = lazy(() => import("../screens/plans"));
function Overlays() {
  const state = useOverlay();
  if (state?.kind === "settings") return <SettingsDialog state={state} />;
  return state ? <Overlay title="Plans"><Suspense fallback={null}><Plans query={state.query} /></Suspense></Overlay> : null;
}

function Frame({ children }) {
  const view = viewFor(usePathname());
  const layout = useLayout();
  const width = useSyncExternalStore(resized, () => window.innerWidth);
  const history = useHistoryList();
  const overlay = useOverlay();
  const fit = fitLayout(layout, width, { sidebar: view.sidebar, inspector: Boolean(view.details) });

  useEffect(() => installKeys(), []);
  useEffect(() => setCommandHistory(history), [history]);
  useEffect(() => {
    if ((view.area === "chat" || view.area === "agentic") && layoutStore.get().mode !== view.area) layoutStore.set({ mode: view.area });
  }, [view.area]);
  useOpenSettingsListener((tab) => go(settingsHref(tab)));

  return (
    <div className="wb" data-area={view.area} inert={Boolean(overlay)}>
      {fit.sidebar ? (
        <>
          <aside data-pane="sidebar" aria-label="Sidebar" style={{ width: fit.sidebar }} className="wb-side wb-sidebar"><Sidebar area={view.area} /></aside>
          <Splitter label="Resize sidebar" value={fit.sidebar} limit={LIMITS.sidebar} onChange={(sidebar) => layoutStore.set({ sidebar })} onCollapse={() => layoutStore.set({ sidebarOpen: false })} />
        </>
      ) : view.sidebar ? <PeekSidebar area={view.area} width={layout.sidebar} /> : null}
      <div className="relative flex min-w-0 flex-1 flex-col">
        <Header view={view} sidebar={fit.sidebar > 0} details={fit.inspector > 0} />
        <main data-pane="main" tabIndex={-1} data-area={view.area} data-wide={layout.wide || undefined} className="wb-main">{children}</main>
        {view.area === "chat" || view.area === "agentic" ? <StartPanel /> : null}
        <Toast />
      </div>
      {fit.inspector ? (
        <>
          <Splitter reverse label="Resize details" value={fit.inspector} limit={LIMITS.inspector} onChange={(inspector) => layoutStore.set({ inspector })} onCollapse={() => layoutStore.set({ inspectorOpen: false })} />
          <aside data-pane="inspector" aria-label="Details" style={{ width: fit.inspector }} className="wb-side"><Inspector kind={view.details} /></aside>
        </>
      ) : null}
    </div>
  );
}

/** With the sidebar closed, touching the window's left edge slides it over the screen until the pointer leaves. */
function PeekSidebar({ area, width }) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  useEffect(() => setOpen(false), [pathname]);
  /* A quick swipe can leave without ever touching the panel, so its own "leave" event is not enough. */
  useEffect(() => {
    if (!open) return undefined;
    const onMove = (e) => e.clientX > width && setOpen(false);
    window.addEventListener("pointermove", onMove);
    return () => window.removeEventListener("pointermove", onMove);
  }, [open, width]);
  return (
    <>
      <div className="wb-peek-edge" data-testid="peek-edge" onPointerEnter={() => setOpen(true)} />
      {open ? <aside aria-label="Sidebar" data-testid="peek" style={{ width }} className="wb-side wb-sidebar wb-peek"><Sidebar area={area} /></aside> : null}
    </>
  );
}

const AREAS = { compare: "Compare", souls: "Souls", library: "Library", feed: "Community Feed", scheduled: "Scheduled", notes: "Meeting notes", styles: "Photo styles", rooms: "Team chats", chat: "New chat", agentic: "New agentic chat", tools: "AI Tools", history: "History", connections: "Connected apps", plans: "Credits", account: "HeyOpen" };
const CHATS = new Set(["chat", "agentic", "compare", "souls"]);
/** { name, chat, tool }: the window's name, and what the header shows. Pages carry their own title. */
function useTitle(area) {
  const pathname = usePathname();
  const { rows, activeId } = useHistoryList();
  const localize = useToolText();
  const chat = CHATS.has(area) ? rows.find((r) => r.id === activeId)?.title : null;
  const found = area === "tools" ? findTool(pathname.split("/")[2] ?? "") : null;
  const tool = found ? localize(found).name : null;
  return { chat, tool, name: chat || tool || AREAS[area] };
}

function Header({ view, sidebar, details }) {
  const { t } = useTranslation("common");
  const { canShare, shareCopied } = useScreenControls();
  const { name, chat, tool } = useTitle(view.area);
  useEffect(() => {
    document.title = name === "HeyOpen" ? name : `${name} - HeyOpen`;
  }, [name]);
  return (
    <header className="wb-drag wb-header" data-alone={sidebar ? undefined : ""}>
      {sidebar || !view.sidebar ? null : <WindowControls open={false} />}
      <div className="wb-title" data-testid="window-title">
        {tool ? <><button type="button" className="wb-crumb" onClick={() => go("/ai-tools")}>AI Tools</button><ChevronRight aria-hidden /><h1 className="truncate">{tool}</h1></> : chat ? <h1 className="truncate">{chat}</h1> : null}
      </div>
      <div ref={toolbarSlot} className="wb-actions" />
      {canShare ? <IconButton label={shareCopied ? t("actions.copied", "Copied") : t("actions.share", "Share")} onClick={() => screenHandlers().share?.()}>{shareCopied ? <Check /> : <Share2 />}</IconButton> : null}
      {view.details ? <IconButton label="Toggle details" title={tip("inspector.toggle")} aria-pressed={details} onClick={() => runCommand("inspector.toggle")}><PanelRight /></IconButton> : null}
    </header>
  );
}

/** Says something only when there is something to say. */
function Toast() {
  const notice = useNotice();
  const isOnline = useSyncExternalStore(network, () => navigator.onLine);
  const catalog = useCatalogStatus();
  const text = notice || (!isOnline ? "You’re offline. Your chats are still here; answers need a connection." : catalog === "error" ? "HeyOpen’s servers can’t be reached." : "");
  return <div role="status" className="wb-toast" data-testid="notice" data-empty={text ? undefined : ""}>{text}</div>;
}
