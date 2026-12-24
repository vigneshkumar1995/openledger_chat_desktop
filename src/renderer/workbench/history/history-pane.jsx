/** The sidebar's chat list: filter, folders, keyboard, right-click and drag to a folder. */
import { useMemo, useRef, useState } from "react";
import { Bot, ChevronRight, FolderPlus, MessageSquare, Pin, SquarePen } from "lucide-react";
import { KIND_AGENTIC, KIND_QUICK } from "@/lib/chat/unified-history";
import { useStorageNotice } from "@/lib/chat/storage-notice";
import { askText } from "../ask-text";
import { focusFirstItem, moveFocus } from "../list-keys";
import { chatMenu, deleteRows } from "./history-actions";
import { filterRows, groupHistory, timeLabel } from "./history-model";
import { go, openRow, startNew, useHistoryList } from "./history-provider";

const KINDS = [["all", "All"], ["chat", "Quick"], ["agentic", "Agentic"]];
const OLDER_SHOWN = 100;

export function HistoryPane({ area }) {
  const history = useHistoryList();
  const [text, setText] = useState("");
  const [kind, setKind] = useState("all");
  const [closed, setClosed] = useState(() => new Set());
  const [editing, setEditing] = useState(null);
  const [dropOn, setDropOn] = useState(null);
  const list = useRef(null);

  const shown = useMemo(() => filterRows(history.rows, { kind, text }), [history.rows, kind, text]);
  const groups = useMemo(() => groupHistory(shown, { created: text || kind !== "all" ? [] : history.created }), [shown, history.created, text, kind]);
  const visible = groups.flatMap((g) => (closed.has(g.id) ? [] : g.rows));
  const tabStop = visible.find((r) => r.id === history.activeId)?.key ?? visible[0]?.key;

  const toggle = (id) => setClosed((s) => {
    const next = new Set(s);
    if (!next.delete(id)) next.add(id);
    return next;
  });
  const menu = (rows) => chatMenu(history, rows, { rename: (row) => setEditing(row.key) });

  const onRowKey = (e, row) => {
    if (e.key === "Enter") openRow(row, { newWindow: e.metaKey || e.ctrlKey });
    else if (e.key === "F2") setEditing(row.key);
    else if (e.key === "Delete" || (e.key === "Backspace" && e.metaKey)) void deleteRows(history, [row]);
    else if (e.key === "ContextMenu" || (e.key === "F10" && e.shiftKey)) void menu([row]);
    else return;
    e.preventDefault();
    e.stopPropagation();
  };
  const folderDrop = (group) =>
    group.folder
      ? {
          onDragOver: (e) => {
            if (!e.dataTransfer.types.includes("application/x-heyopen-chat")) return;
            e.preventDefault();
            setDropOn(group.id);
          },
          onDragLeave: (e) => e.currentTarget.contains(e.relatedTarget) || setDropOn(null),
          onDrop: (e) => {
            setDropOn(null);
            const row = history.rows.find((r) => r.key === e.dataTransfer.getData("application/x-heyopen-chat"));
            if (row) void history.setFolder([row], group.folder);
          },
        }
      : {};
  const folderMenu = async (group) => {
    const choice = await window.heyopen.menu([{ id: "remove", label: "Remove folder, keep its chats" }]);
    if (choice) void history.removeFolder(group.folder);
  };

  return (
    <div className="flex h-full min-h-0 flex-col" data-testid="history-pane">
      <PaneHeader title="Chats">
        <IconButton label="New folder" onClick={async () => history.addFolder(await askText({ title: "New folder", label: "Name", confirm: "Create folder" }))}><FolderPlus /></IconButton>
        <IconButton label={area === "agentic" ? "New agentic chat" : "New chat"} onClick={() => startNew(area === "agentic" ? KIND_AGENTIC : KIND_QUICK)}><SquarePen /></IconButton>
      </PaneHeader>
      <div className="flex flex-col gap-1.5 px-2 pb-2">
        <FilterInput value={text} onChange={setText} placeholder="Filter chats" onDown={() => focusFirstItem(list.current)} />
        <div className="wb-segments" role="group" aria-label="Kind of chat">
          {KINDS.map(([id, label]) => <button key={id} type="button" aria-pressed={kind === id} onClick={() => setKind(id)}>{label}</button>)}
        </div>
      </div>
      <StorageNote />
      <div ref={list} role="tree" aria-label="Chats" className="wb-scroll flex-1 px-1.5 pb-3" onKeyDown={moveFocus}>
        {groups.map((group) => (
          <div key={group.id} role="group" aria-label={group.label} data-drop={dropOn === group.id || undefined} className="wb-group" {...folderDrop(group)}>
            <button
              type="button"
              className="wb-group-head"
              aria-expanded={!closed.has(group.id)}
              onClick={() => toggle(group.id)}
              onContextMenu={(e) => {
                e.preventDefault();
                if (group.folder) void folderMenu(group);
              }}
            >
              <ChevronRight aria-hidden /> <span className="truncate">{group.label}</span>
              {group.folder ? <span className="wb-count">{group.rows.length}</span> : null}
            </button>
            {closed.has(group.id) ? null : group.rows.slice(0, group.id === "Older" && !text ? OLDER_SHOWN : undefined).map((row) =>
              editing === row.key ? (
                <RenameField key={row.key} row={row} onDone={(title) => {
                  setEditing(null);
                  if (title !== null) void history.rename(row, title);
                }} />
              ) : (
                <div
                  key={row.key}
                  role="treeitem"
                  data-item
                  aria-selected={row.id === history.activeId}
                  tabIndex={row.key === tabStop ? 0 : -1}
                  title={row.title}
                  draggable
                  className="wb-row"
                  onDragStart={(e) => e.dataTransfer.setData("application/x-heyopen-chat", row.key)}
                  onClick={(e) => openRow(row, { newWindow: e.metaKey || e.ctrlKey })}
                  onAuxClick={(e) => e.button === 1 && openRow(row, { newWindow: true })}
                  onDoubleClick={() => setEditing(row.key)}
                  onKeyDown={(e) => onRowKey(e, row)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    void menu([row]);
                  }}
                >
                  {row.kind === KIND_AGENTIC ? <Bot aria-label="Agentic" /> : <MessageSquare aria-label="Quick" />}
                  <span className="min-w-0 flex-1 truncate">{row.title || "Untitled"}</span>
                  {row.pinned ? <Pin aria-label="Pinned" className="!size-3" /> : null}
                  <time>{timeLabel(row.at)}</time>
                </div>
              ),
            )}
            {group.id === "Older" && !text && group.rows.length > OLDER_SHOWN ? <button type="button" className="wb-link px-2 py-1" onClick={() => go("/history")}>See all in History</button> : null}
          </div>
        ))}
        {history.loaded && !shown.length ? <p className="px-2 py-3 text-xs text-muted">{text ? "No chats match." : "No chats yet."}</p> : null}
        {history.unreachable ? <p className="px-2 py-2 text-xs text-muted">Your synced chats couldn’t be loaded. They’ll appear when the connection is back.</p> : null}
        {history.more && !text ? <button type="button" className="wb-link px-2 py-1" onClick={history.showMore}>Load more</button> : null}
      </div>
    </div>
  );
}

/** Losing chats to a full disk must be said, not guessed. The kinds come from lib/chat/conversation-store-idb.js. */
const STORAGE = {
  evicted: ({ count }) => `Storage was full, so ${count === 1 ? "1 older chat was" : `${count} older chats were`} removed to free up space.`,
  unavailable: () => "Chats can’t be saved on this computer right now. Restart HeyOpen to try again.",
  "not-saved": () => "Your account is still loading, so new chats aren’t saved yet. If this message stays, reload the window.",
  full: () => "This computer is out of storage, so new messages aren’t being saved.",
};
function StorageNote() {
  const notice = useStorageNotice();
  if (!notice) return null;
  return <p role="status" className="mx-2 mb-2 rounded-md border border-line px-2 py-1.5 text-xs text-ink">{(STORAGE[notice.kind] ?? STORAGE.full)(notice)}</p>;
}

export function RenameField({ row, onDone }) {
  const done = useRef(false);
  const finish = (value) => {
    if (done.current) return;
    done.current = true;
    onDone(value);
  };
  return (
    <input
      autoFocus
      aria-label="Chat name"
      defaultValue={row.title}
      maxLength={120}
      className="wb-input w-full"
      onFocus={(e) => e.target.select()}
      onBlur={(e) => finish(e.target.value)}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Enter" && !e.nativeEvent.isComposing) finish(e.currentTarget.value);
        if (e.key === "Escape") finish(null);
      }}
    />
  );
}

export const PaneHeader = ({ title, children }) => (
  <header className="flex h-9 shrink-0 items-center gap-1 pl-3 pr-2">
    <h2 className="min-w-0 flex-1 truncate text-xs font-semibold text-ink">{title}</h2>
    {children}
  </header>
);
export const IconButton = ({ label, children, className = "", ...rest }) => (
  <button type="button" aria-label={label} title={rest.title ?? label} className={`wb-icon ${className}`} {...rest}>{children}</button>
);
export function FilterInput({ value, onChange, placeholder, onDown }) {
  return (
    <input
      type="search"
      data-pane-filter
      value={value}
      placeholder={placeholder}
      aria-label={placeholder}
      className="wb-input w-full"
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === "ArrowDown") {
          e.preventDefault();
          onDown?.();
        } else if (e.key === "Escape" && value) {
          e.stopPropagation();
          onChange("");
        }
      }}
    />
  );
}
