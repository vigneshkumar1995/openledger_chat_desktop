/** Search: chats (titles and messages), tools, settings and commands in one box. Tab narrows it to one type. */
import { useEffect, useMemo, useRef, useState } from "react";
import { Command, CornerDownLeft, LayoutGrid, X } from "lucide-react";
import { createDeviceRepository } from "@/lib/agentic-v2/thread-repository";
import { agenticApi } from "@/lib/agentic-v2/agentic-api";
import { searchAgenticThreads } from "@/lib/agentic-v2/sidebar-search";
import { getConversationRepository } from "@/lib/chat/conversation-repository";
import { toolPath } from "@/lib/tools-hub/contract";
import { COMMANDS, keysLabel } from "../../common/commands.js";
import { allTools, useToolText } from "../app/tools-catalog";
import { runCommand } from "./command-runner";
import { go, openRow, useHistoryList } from "./history/history-provider";
import { kindIcon } from "./history/chat-kind";
import { timeLabel } from "./history/history-model";
import { moveIndex } from "./list-keys";
import { rank, score } from "./palette-model";
import { closePalette, usePalette } from "./palette-state";
import { settingsFor } from "./settings-sections";
import { openSettings } from "./overlay-state";
import { useAccess } from "./use-access";
import { IconButton, mac } from "./controls";

const plain = (s) => String(s ?? "").replace(/<[^>]*>|\[\[|\]\]/g, "");

/** Message matches, from this computer and from the account. */
function useMessageHits(query, signedIn) {
  const [hits, setHits] = useState([]);
  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) {
      setHits([]);
      return undefined;
    }
    let live = true;
    const timer = setTimeout(async () => {
      const [classic, agentic] = await Promise.all([
        getConversationRepository().search(q).catch(() => []),
        searchAgenticThreads(q, { api: agenticApi(), device: createDeviceRepository(), signedIn }).catch(() => []),
      ]);
      if (live) setHits([...classic.filter((h) => h.match === "message"), ...agentic.filter((h) => h.matched === "message")]);
    }, 150);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [query, signedIn]);
  return hits;
}

export function Palette() {
  const mode = usePalette();
  if (!mode) return null;
  return mode === "shortcuts" ? <Shortcuts /> : <Search key={mode} commandsOnly={mode === "commands"} />;
}

function Dialog({ label, children, className }) {
  const ref = useRef(null);
  useEffect(() => {
    const before = document.activeElement;
    ref.current.showModal();
    return () => before?.isConnected && before.focus?.();
  }, []);
  return (
    <dialog ref={ref} aria-label={label} className={`wb-dialog ${className}`} onCancel={closePalette} onClose={closePalette} onMouseDown={(e) => e.target === ref.current && closePalette()}>
      {children}
    </dialog>
  );
}

const TYPES = [["all", "All"], ["chats", "Chats"], ["tools", "Tools"], ["settings", "Settings"], ["commands", "Commands"]];
const COMMAND_ITEMS = COMMANDS.filter((c) => !c.id.startsWith("palette.") && c.id !== "chat.new").map((c) => ({ id: c.id, label: c.label, icon: Command, side: keysLabel(c.keys, mac), run: () => runCommand(c.id) }));
const ACTIONS = new Set(["chat.quick", "agentic.new", "window.new"]);

function Search({ commandsOnly }) {
  const history = useHistoryList();
  const access = useAccess();
  const localize = useToolText();
  const [type, setType] = useState(commandsOnly ? "commands" : "all");
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const input = useRef(null);
  const hits = useMessageHits(type === "all" || type === "chats" ? query : "", access.signedIn);

  const sections = useMemo(() => {
    const known = new Map(history.rows.map((r) => [r.id, r]));
    const titled = new Set(history.rows.filter((r) => score(query, r.title)).map((r) => r.id));
    const chat = (r) => ({ id: r.key, label: r.title || "Untitled", icon: kindIcon(r.kind), side: timeLabel(r.at), run: (o) => openRow(r, o) });
    const every = [
      { id: "chats", label: query ? "Chats" : "Recents", initial: 7, items: history.rows.filter((r) => query || !r.archived).map(chat) },
      { id: "messages", type: "chats", label: "In messages", items: hits.filter((h) => known.has(h.id) && !titled.has(h.id)).map((h) => ({ ...chat(known.get(h.id)), id: `m:${h.id}`, hint: plain(h.snippet), found: true })) },
      { id: "tools", label: "Tools", initial: 0, items: allTools().map(localize).map((tool) => ({ id: tool.slug, label: tool.name, icon: LayoutGrid, hint: tool.summary, run: (o) => (o?.newWindow ? window.heyopen.openWindow(toolPath(tool.slug)) : go(toolPath(tool.slug))) })) },
      { id: "settings", label: "Settings", initial: 0, items: settingsFor(access).flat().map((i) => ({ id: i.id, label: i.label, icon: i.icon, hint: i.words, hideHint: true, run: () => (i.to ? go(i.to) : openSettings(i.id)) })) },
      { id: "commands", label: query || type !== "all" ? "Commands" : "Actions", items: query || type !== "all" ? COMMAND_ITEMS : COMMAND_ITEMS.filter((c) => ACTIONS.has(c.id)) },
    ];
    if (type === "all") return rank(query, every);
    return rank(query, every.filter((s) => (s.type ?? s.id) === type).map((s) => ({ ...s, initial: 60 })), { limit: 60 });
  }, [query, type, history.rows, hits, access.signedIn, access.agentic, localize]); // eslint-disable-line react-hooks/exhaustive-deps
  const items = sections.flatMap((s) => s.items);
  const at = Math.min(index, Math.max(0, items.length - 1));

  const choose = (item, options) => {
    closePalette();
    /* After the dialog has given focus back, so a "focus…" command keeps it. */
    if (item) setTimeout(() => item.run(options));
  };
  const show = (id) => {
    setType(id);
    setIndex(0);
    input.current.focus();
  };
  const onKeyDown = (e) => {
    const next = ["Home", "End"].includes(e.key) ? null : moveIndex(e.key, at, items.length);
    if (next !== null) setIndex(next);
    else if (e.key === "Tab") show(TYPES[(TYPES.findIndex(([id]) => id === type) + (e.shiftKey ? -1 : 1) + TYPES.length) % TYPES.length][0]);
    else if (e.key === "Enter" && !e.nativeEvent.isComposing) choose(items[at], { newWindow: e.metaKey || e.ctrlKey });
    else return;
    e.preventDefault();
  };
  let n = -1;
  return (
    <Dialog label="Search" className="wb-palette">
      <div className="flex shrink-0 items-center pl-5 pr-3 pt-2.5">
        <input
          ref={input}
          autoFocus
          role="combobox"
          aria-expanded="true"
          aria-controls="palette-list"
          aria-activedescendant={items.length ? `palette-${at}` : undefined}
          aria-label="Search"
          placeholder="Search"
          value={query}
          spellCheck={false}
          className="h-9 min-w-0 flex-1 bg-transparent text-[15px] text-ink outline-none placeholder:text-muted"
          onChange={(e) => {
            const { value } = e.target;
            /* ">" is the usual way into commands. */
            if (value === ">") setType("commands");
            setQuery(value === ">" ? "" : value);
            setIndex(0);
          }}
          onKeyDown={onKeyDown}
        />
        <IconButton label="Close search" tabIndex={-1} onClick={closePalette}><X /></IconButton>
      </div>
      <div role="group" aria-label="Type" className="wb-types">
        {TYPES.map(([id, label]) => <button key={id} type="button" tabIndex={-1} aria-pressed={type === id} onClick={() => show(id)}>{label}</button>)}
      </div>
      <div id="palette-list" role="listbox" aria-label="Results" className="wb-scroll min-h-0 flex-1 px-2.5 pb-2">
        {sections.map((section) => (
          <div key={section.id} role="group" aria-label={section.label}>
            <h3 className="px-2.5 pb-1 pt-3 text-xs text-muted">{section.label}</h3>
            {section.items.map((item) => {
              n += 1;
              const mine = n;
              return (
                <div
                  key={item.id}
                  id={`palette-${mine}`}
                  role="option"
                  aria-selected={mine === at}
                  ref={mine === at ? (el) => el?.scrollIntoView({ block: "nearest" }) : undefined}
                  className="wb-row wb-result"
                  onMouseMove={() => mine !== at && setIndex(mine)}
                  onClick={(e) => choose(item, { newWindow: e.metaKey || e.ctrlKey })}
                >
                  <item.icon aria-hidden />
                  <span className="shrink-0 truncate">{item.label}</span>
                  <span className="min-w-0 flex-1 truncate text-xs text-muted">{item.hideHint ? null : item.hint}</span>
                  {item.side ? <span className="wb-side-text">{item.side}</span> : null}
                  {mine === at ? <CornerDownLeft aria-hidden className="wb-enter" /> : null}
                </div>
              );
            })}
          </div>
        ))}
        {items.length ? null : <p className="px-2 py-8 text-center text-sm text-muted">{query ? `Nothing matches “${query}”.` : "Nothing here yet."}</p>}
      </div>
      <footer className="wb-hints">
        <span>Close <kbd>Esc</kbd></span>
        <span>Change type <kbd>Tab</kbd></span>
        <span>Open in new window <kbd>{mac ? "⌘↵" : "Ctrl+Enter"}</kbd></span>
      </footer>
    </Dialog>
  );
}

const ON_PAGES = [["Space", "Preview"], ["Enter", "Open or edit"], ["Shift+↑ ↓", "Select several"], ["CmdOrCtrl+A", "Select all"], ["CmdOrCtrl+C", "Copy the picture"], ["Delete", "Delete"], ["Shift+F10", "Actions"]];
const IN_VIEWER = [["← →", "Previous or next"], ["+ −", "Zoom"], ["0", "Fit in the window"], ["1", "Actual size"], ["R", "Turn, or repeat a video"], ["F", "Full screen"], ["K", "Play or pause"], ["J L", "Back or on 10 seconds"], ["M", "Mute"], ["Esc", "Close"]];
const IN_LISTS = [["Enter", "Open"], ["CmdOrCtrl+Enter", "Open in new window"], ["F2", "Rename"], ["Delete", "Delete"], ["Shift+F10", "Actions"], ["↑ ↓", "Move"]];
function Shortcuts() {
  const groups = Object.entries(Object.groupBy(COMMANDS.filter((c) => c.keys), (c) => c.group));
  return (
    <Dialog label="Keyboard shortcuts" className="w-[720px]">
      <header className="flex items-center justify-between">
        <h2 className="text-sm font-semibold text-ink">Keyboard shortcuts</h2>
        <button type="button" autoFocus className="wb-button" onClick={closePalette}>Close</button>
      </header>
      <div className="wb-scroll mt-3 max-h-[70vh] columns-2 gap-8">
        {[...groups.map(([name, list]) => [name, list.map((c) => [c.keys, c.label])]), ["In the chat list", IN_LISTS], ["In the Library, the feed and other lists", ON_PAGES], ["Viewer and player", IN_VIEWER]].map(([name, list]) => (
          <section key={name} className="mb-4 break-inside-avoid">
            <h3 className="pb-1 text-xs font-medium text-muted">{name}</h3>
            <dl>
              {list.map(([keys, label]) => (
                <div key={label} className="flex items-center justify-between py-1 text-[13px] text-ink"><dt>{label}</dt><dd><kbd>{keysLabel(keys, mac)}</kbd></dd></div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </Dialog>
  );
}
