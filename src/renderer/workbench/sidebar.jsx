/**
 * The one sidebar, the same on every screen: window controls and the chat
 * mode on top, then places, then chats, then the account.
 */
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { ArrowLeft, ArrowRight, Bot, CalendarClock, ChevronDown, ChevronRight, Columns2, Drama, Globe, History, Images, LayoutGrid, MessageSquare, NotebookPen, PanelLeft, Plug, Plus, Search, Users, WandSparkles } from "lucide-react";
import { commandById } from "../../common/commands.js";
import { AccountMenu } from "./account-menu";
import { isAgenticRoomsEnabled } from "@/lib/agentic-v2/flags";
import { runCommand } from "./command-runner";
import { IconButton, keysOf, tip } from "./controls";
import { ChatList } from "./history/chat-list";
import { go } from "./history/history-provider";
import { useLayout } from "./layout";
import { toggleNewChat, useNewChatOpen } from "./new-chat";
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
  [null, "palette.open", Search, "Search"],
  ["compare", "go.compare", Columns2, "Compare"],
  ["souls", "go.souls", Drama, "Souls"],
  ["tools", "go.tools", LayoutGrid, "AI Tools"],
  ["library", "go.library", Images, "Library"],
  ["feed", "go.feed", Globe, "Community Feed"],
  ["history", "go.history", History, "History"],
  ["connections", "go.connections", Plug, "Connected apps"],
];
/** Agentic Chat's other pages. Folded away, so the chats keep the room. */
const MORE = [
  ["scheduled", "go.scheduled", CalendarClock, "Scheduled"],
  ["notes", "go.notes", NotebookPen, "Meeting notes"],
  ["styles", "go.styles", WandSparkles, "Photo styles"],
  ...(isAgenticRoomsEnabled() ? [["rooms", null, Users, "Team chats", "/agentic-chat/rooms"]] : []),
];

/** Opens the choice of chat beside it (new-chat.jsx), as a submenu does. */
function NewButton({ here }) {
  const open = useNewChatOpen();
  return (
    <button type="button" data-new-chat className="wb-row wb-place w-full" aria-label="New" title={tip("chat.new")} aria-haspopup="menu" aria-expanded={open} aria-controls="new-chat-menu" aria-current={here ? "page" : undefined} onClick={(e) => toggleNewChat(e.currentTarget)} onKeyDown={(e) => {
      if (e.key !== "ArrowRight" || open) return;
      e.preventDefault();
      toggleNewChat(e.currentTarget);
    }}>
      <Plus aria-hidden /> <span className="flex-1 truncate text-left">New</span> <kbd>{keysOf("chat.new")}</kbd> <ChevronRight aria-hidden className="wb-chevron" />
    </button>
  );
}

function Place({ item: [id, command, Icon, label, to], here, inner = false }) {
  return (
    <button type="button" className="wb-row wb-place w-full" data-inner={inner || undefined} aria-label={label} title={command ? tip(command) : label} aria-current={id && id === here ? "page" : undefined} onClick={() => (command ? runCommand(command) : go(to))}>
      <Icon aria-hidden /> <span className="flex-1 truncate text-left">{label}</span> <kbd>{command ? keysOf(command) : ""}</kbd>
    </button>
  );
}

let moreOpen = false; // for as long as the window is open: the sidebar mounts again when it is hidden and shown
function More({ here }) {
  const inside = MORE.some(([id]) => id === here);
  const [open, setOpen] = useState(moreOpen);
  const shown = open || inside;
  return (
    <>
      <button type="button" className="wb-row wb-place wb-more w-full" aria-expanded={shown} disabled={inside} onClick={() => setOpen((moreOpen = !open))}>
        <ChevronDown aria-hidden /> <span className="flex-1 truncate text-left">More</span>
      </button>
      {shown ? MORE.map((item) => <Place key={item[0]} item={item} here={here} inner />) : null}
    </>
  );
}

export function Sidebar({ area }) {
  const pathname = usePathname();
  const { agentic } = useAccess();
  const here = isStart(pathname) ? "start" : area;
  const [update, setUpdate] = useState(null);
  useEffect(() => window.heyopen.updates.onState(setUpdate), []);
  return (
    <div className="flex h-full min-h-0 flex-col" data-testid="sidebar">
      <div className="wb-drag wb-side-head"><WindowControls open /></div>
      <div className="wb-side-body">
        <nav aria-label="Places" className="shrink-0 px-2 pt-1">
          <NewButton here={here === "start"} />
          {PLACES.filter(([id]) => id !== "connections" || agentic).map((item) => <Place key={item[1]} item={item} here={here} />)}
          {agentic ? <More here={here} /> : null}
        </nav>
        <ChatList />
      </div>
      <footer className="shrink-0 border-t border-line p-2">
        {update?.status === "ready" ? <button type="button" className="wb-button mb-2 w-full" onClick={() => window.heyopen.updates.install()}>Restart to update</button> : null}
        <AccountMenu />
      </footer>
    </div>
  );
}
