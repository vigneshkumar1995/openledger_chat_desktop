/** One box for everything: chats (titles and messages), tools, settings and commands. Type ">" for commands only. */
import { useEffect, useMemo, useRef, useState } from "react";
import { createDeviceRepository } from "@/lib/agentic-v2/thread-repository";
import { agenticApi } from "@/lib/agentic-v2/agentic-api";
import { searchAgenticThreads } from "@/lib/agentic-v2/sidebar-search";
import { getConversationRepository } from "@/lib/chat/conversation-repository";
import { toolPath } from "@/lib/tools-hub/contract";
import { COMMANDS, keysLabel } from "../../common/commands.js";
import { allTools, useToolText } from "../app/tools-catalog";
import { runCommand } from "./command-runner";
import { go, openRow, useHistoryList } from "./history/history-provider";
import { timeLabel } from "./history/history-model";
import { moveIndex } from "./list-keys";
import { rank } from "./palette-model";
import { closePalette, usePalette } from "./palette-state";
import { settingsFor } from "./settings-sections";
import { useSettingsAccess } from "./settings-pane";

const mac = window.heyopen.platform === "darwin";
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

function Search({ commandsOnly }) {
  const history = useHistoryList();
  const access = useSettingsAccess();
  const localize = useToolText();
  const [text, setText] = useState(commandsOnly ? ">" : "");
  const [index, setIndex] = useState(0);
  const only = text.startsWith(">");
  const query = only ? text.slice(1) : text;
  const hits = useMessageHits(only ? "" : query, access.signedIn);

  const sections = useMemo(() => {
    const commands = { id: "commands", label: "Commands", initial: only ? 60 : 5, items: COMMANDS.filter((c) => !c.id.startsWith("palette.")).map((c) => ({ id: c.id, label: c.label, side: keysLabel(c.keys, mac), run: () => runCommand(c.id) })) };
    if (only) return rank(query, [commands], { limit: 60 });
    const known = new Map(history.rows.map((r) => [r.id, r]));
    const titled = new Set(history.rows.filter((r) => rank(query, [{ items: [{ label: r.title }] }]).length).map((r) => r.id));
    return rank(query, [
      { id: "chats", label: "Chats", initial: 7, items: history.rows.filter((r) => query || !r.archived).map((r) => ({ id: r.key, label: r.title || "Untitled", side: timeLabel(r.at), run: (o) => openRow(r, o) })) },
      { id: "messages", label: "In messages", items: hits.filter((h) => known.has(h.id) && !titled.has(h.id)).map((h) => ({ id: `m:${h.id}`, label: h.title || "Untitled", hint: plain(h.snippet), found: true, run: (o) => openRow(known.get(h.id), o) })) },
      { id: "tools", label: "Tools", initial: 0, items: allTools().map(localize).map((tool) => ({ id: tool.slug, label: tool.name, hint: tool.summary, run: (o) => (o?.newWindow ? window.heyopen.openWindow(toolPath(tool.slug)) : go(toolPath(tool.slug))) })) },
      { id: "settings", label: "Settings", initial: 0, items: settingsFor(access).flatMap((g) => g.items).map((i) => ({ id: i.id, label: i.label, run: () => go(i.to) })) },
      commands,
    ]);
  }, [query, only, history.rows, hits, access.signedIn, access.agentic, localize]); // eslint-disable-line react-hooks/exhaustive-deps
  const items = sections.flatMap((s) => s.items);
  const at = Math.min(index, Math.max(0, items.length - 1));

  const choose = (item, options) => {
    closePalette();
    /* After the dialog has given focus back, so a "focus…" command keeps it. */
    if (item) setTimeout(() => item.run(options));
  };
  const onKeyDown = (e) => {
    const next = ["Home", "End"].includes(e.key) ? null : moveIndex(e.key, at, items.length);
    if (next !== null) setIndex(next);
    else if (e.key === "Enter" && !e.nativeEvent.isComposing) choose(items[at], { newWindow: e.metaKey || e.ctrlKey });
    else return;
    e.preventDefault();
  };
  let n = -1;
  return (
    <Dialog label="Search everything" className="wb-palette">
      <input
        autoFocus
        role="combobox"
        aria-expanded="true"
        aria-controls="palette-list"
        aria-activedescendant={items.length ? `palette-${at}` : undefined}
        aria-label={only ? "Run a command" : "Search chats, tools, settings and commands"}
        placeholder={only ? "Run a command" : "Search chats, tools, settings and commands"}
        value={text}
        spellCheck={false}
        className="h-11 w-full shrink-0 border-b border-line bg-transparent px-4 text-sm text-ink outline-none placeholder:text-muted"
        onChange={(e) => {
          setText(e.target.value);
          setIndex(0);
        }}
        onKeyDown={onKeyDown}
      />
      <div id="palette-list" role="listbox" aria-label="Results" className="wb-scroll min-h-0 flex-1 p-1.5">
        {sections.map((section) => (
          <div key={section.id} role="group" aria-label={section.label}>
            <h3 className="px-2 pb-1 pt-2 text-xs text-muted">{section.label}</h3>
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
                  className="wb-row"
                  onMouseMove={() => mine !== at && setIndex(mine)}
                  onClick={(e) => choose(item, { newWindow: e.metaKey || e.ctrlKey })}
                >
                  <span className="shrink-0 truncate">{item.label}</span>
                  <span className="min-w-0 flex-1 truncate text-xs text-muted">{item.hint}</span>
                  {item.side ? <kbd>{item.side}</kbd> : null}
                </div>
              );
            })}
          </div>
        ))}
        {items.length ? null : <p className="px-2 py-6 text-center text-sm text-muted">Nothing matches “{query}”.</p>}
      </div>
      <footer className="flex h-8 shrink-0 items-center gap-4 border-t border-line px-4 text-xs text-muted">
        <span><kbd>↵</kbd> open</span>
        <span><kbd>{keysLabel("CmdOrCtrl", mac)} ↵</kbd> new window</span>
        <span><kbd>&gt;</kbd> commands</span>
      </footer>
    </Dialog>
  );
}

const IN_LISTS = [["Enter", "Open"], ["CmdOrCtrl+Enter", "Open in new window"], ["F2", "Rename"], ["Delete", "Delete"], ["Shift+F10", "Open the menu"], ["↑ ↓", "Move"]];
function Shortcuts() {
  const groups = Object.entries(Object.groupBy(COMMANDS.filter((c) => c.keys), (c) => c.group));
  return (
    <Dialog label="Keyboard shortcuts" className="w-[720px]">
      <header className="flex items-center justify-between">
        <h2 className="text-sm font-semibold text-ink">Keyboard shortcuts</h2>
        <button type="button" autoFocus className="wb-button" onClick={closePalette}>Close</button>
      </header>
      <div className="wb-scroll mt-3 max-h-[70vh] columns-2 gap-8">
        {[...groups.map(([name, list]) => [name, list.map((c) => [c.keys, c.label])]), ["In the chat list", IN_LISTS]].map(([name, list]) => (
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
