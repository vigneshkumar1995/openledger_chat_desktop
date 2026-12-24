/**
 * The one sidebar, the same on every screen: window controls and the chat
 * mode on top, then places, then chats, then the account.
 */
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { ArrowLeft, ArrowRight, Bot, History, LayoutGrid, MessageSquare, PanelLeft, Plug, Plus, Search } from "lucide-react";
import { commandById } from "../../common/commands.js";
import { AccountMenu } from "./account-menu";
import { runCommand } from "./command-runner";
import { IconButton, keysOf, tip } from "./controls";
import { ChatList } from "./history/chat-list";
import { useLayout } from "./layout";
import { useAccess } from "./use-access";
import { isStart } from "./views";

const MODES = [["chat", "go.chat", MessageSquare], ["agentic", "go.agentic", Bot]];

/** On the sidebar when it is open, on the header when it is not, so they never move. */
export function WindowControls({ open }) {
  const { mode } = useLayout();
  return (
    <div className="wb-controls">
      <IconButton label="Toggle sidebar" title={tip("sidebar.toggle")} aria-pressed={open} onClick={() => runCommand("sidebar.toggle")}><PanelLeft /></IconButton>
      <IconButton label="Back" title={tip("go.back")} onClick={() => runCommand("go.back")}><ArrowLeft /></IconButton>
      <IconButton label="Forward" title={tip("go.forward")} onClick={() => runCommand("go.forward")}><ArrowRight /></IconButton>
      <div className="wb-segments wb-modes" role="group" aria-label="Chat mode">
        {MODES.map(([id, command, Icon]) => <button key={id} type="button" aria-label={commandById(command).label} title={tip(command)} aria-pressed={mode === id} onClick={() => runCommand(command)}><Icon /></button>)}
      </div>
    </div>
  );
}

const PLACES = [
  ["start", "chat.new", Plus, "New"],
  [null, "palette.open", Search, "Search"],
  ["tools", "go.tools", LayoutGrid, "AI Tools"],
  ["history", "go.history", History, "History"],
  ["connections", "go.connections", Plug, "Connected apps"],
];

export function Sidebar({ area }) {
  const pathname = usePathname();
  const { agentic } = useAccess();
  const here = isStart(pathname) ? "start" : area;
  const [update, setUpdate] = useState(null);
  useEffect(() => window.heyopen.updates.onState(setUpdate), []);
  return (
    <div className="flex h-full min-h-0 flex-col" data-testid="sidebar">
      <div className="wb-drag wb-side-head"><WindowControls open /></div>
      <nav aria-label="Places" className="shrink-0 px-2 pt-1">
        {PLACES.filter(([id]) => id !== "connections" || agentic).map(([id, command, Icon, label]) => (
          <button key={command} type="button" className="wb-row wb-place w-full" aria-label={label} title={tip(command)} aria-current={id && id === here ? "page" : undefined} onClick={() => runCommand(command)}>
            <Icon aria-hidden /> <span className="flex-1 truncate text-left">{label}</span> <kbd>{keysOf(command)}</kbd>
          </button>
        ))}
      </nav>
      <ChatList />
      <footer className="shrink-0 border-t border-line p-2">
        {update?.status === "ready" ? <button type="button" className="wb-button mb-2 w-full" onClick={() => window.heyopen.updates.install()}>Restart to update</button> : null}
        <AccountMenu />
      </footer>
    </div>
  );
}
