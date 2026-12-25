/** The sidebar's chats: pinned, folders, recents. Actions on each row and by right-click, keyboard, and drag to a folder. */
import { useMemo, useRef, useState } from "react";
import { ChevronDown, Ellipsis, FolderPlus } from "lucide-react";
import { useStorageNotice } from "@/lib/chat/storage-notice";
import { askText } from "../ask-text";
import { IconButton } from "../controls";
import { moveFocus } from "../list-keys";
import { KindIcon, kindName } from "./chat-kind";
import { chatMenu, deleteRows } from "./history-actions";
import { filterRows, sidebarGroups } from "./history-model";
import { go, openRow, useHistoryList } from "./history-provider";

const RECENTS_SHOWN = 60;

export function ChatList() {
  const history = useHistoryList();
  const [closed, setClosed] = useState(() => new Set());
  const [editing, setEditing] = useState(null);
  const [dropOn, setDropOn] = useState(null);
  const [menuOf, setMenuOf] = useState(null); // its button stays while the menu is open
  const list = useRef(null);

  const shown = useMemo(() => filterRows(history.rows), [history.rows]);
  const groups = useMemo(() => sidebarGroups(shown, { created: history.created }), [shown, history.created]);
  const visible = groups.flatMap((g) => (closed.has(g.id) ? [] : g.rows));
  const tabStop = visible.find((r) => r.id === history.activeId)?.key ?? visible[0]?.key;

  const toggle = (id) => setClosed((s) => {
    const next = new Set(s);
    if (!next.delete(id)) next.add(id);
    return next;
  });
  const menu = async (row) => {
    setMenuOf(row.key);
    try {
      await chatMenu(history, [row], { rename: (r) => setEditing(r.key) });
    } finally {
      setMenuOf(null);
    }
  };

  const onRowKey = (e, row) => {
    if (e.key === "Enter") openRow(row, { newWindow: e.metaKey || e.ctrlKey });
    else if (e.key === "F2") setEditing(row.key);
    else if (e.key === "Delete" || (e.key === "Backspace" && e.metaKey)) void deleteRows(history, [row]);
    else if (e.key === "ContextMenu" || (e.key === "F10" && e.shiftKey)) void menu(row);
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

  const newFolder = async () => {
    const name = await askText({ title: "New folder", label: "Name", confirm: "Create folder" });
    if (name) history.addFolder(name);
  };

  return (
    <div ref={list} role="tree" aria-label="Chats" className="wb-scroll min-h-0 flex-1 px-2 pb-3" data-testid="chat-list" onKeyDown={moveFocus}>
      <StorageNote />
      {groups.map((group) => (
        <div key={group.id} role="group" aria-label={group.label} data-drop={dropOn === group.id || undefined} className="wb-group" {...folderDrop(group)}>
          <div className="wb-group-head">
            <button
              type="button"
              aria-expanded={!closed.has(group.id)}
              onClick={() => toggle(group.id)}
              onContextMenu={(e) => {
                e.preventDefault();
                if (group.folder) void folderMenu(group);
              }}
            >
              <span className="truncate">{group.label}</span> <ChevronDown aria-hidden />
            </button>
            {group.id === "recents" ? <IconButton label="New folder" onClick={newFolder}><FolderPlus /></IconButton> : null}
          </div>
          {closed.has(group.id) ? null : group.rows.slice(0, group.id === "recents" ? RECENTS_SHOWN : undefined).map((row) =>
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
                aria-label={`${row.title || "Untitled"}, ${kindName(row.kind)}`}
                aria-selected={row.id === history.activeId}
                tabIndex={row.key === tabStop ? 0 : -1}
                title={row.title}
                draggable
                className="wb-row"
                data-menu={menuOf === row.key || undefined}
                onDragStart={(e) => e.dataTransfer.setData("application/x-heyopen-chat", row.key)}
                onClick={(e) => openRow(row, { newWindow: e.metaKey || e.ctrlKey })}
                onAuxClick={(e) => e.button === 1 && openRow(row, { newWindow: true })}
                onKeyDown={(e) => onRowKey(e, row)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  void menu(row);
                }}
              >
                <KindIcon kind={row.kind} />
                <span className="wb-fade">{row.title || "Untitled"}</span>
                <IconButton
                  label="Chat actions"
                  aria-haspopup="menu"
                  tabIndex={-1}
                  onClick={(e) => {
                    e.stopPropagation();
                    void menu(row);
                  }}
                  onAuxClick={(e) => e.stopPropagation()}
                >
                  <Ellipsis />
                </IconButton>
              </div>
            ),
          )}
          {group.folder && !group.rows.length && !closed.has(group.id) ? <p className="px-2 py-1 text-xs text-muted">Drag a chat here.</p> : null}
          {group.id === "recents" && group.rows.length > RECENTS_SHOWN ? <button type="button" className="wb-link px-2 py-1" onClick={() => go("/history")}>See all in History</button> : null}
        </div>
      ))}
      {history.loaded && !shown.length ? <p className="px-2 py-1 text-xs text-muted">Your chats will be listed here.</p> : null}
      {history.unreachable ? <p className="px-2 py-2 text-xs text-muted">Your synced chats couldn’t be loaded. They’ll appear when the connection is back.</p> : null}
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
