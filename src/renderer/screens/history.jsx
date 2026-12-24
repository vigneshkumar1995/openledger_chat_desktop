/** Every chat in a table: sort, multi-select, and act on many at once. */
import { useMemo, useRef, useState } from "react";
import { ArrowDown, ArrowUp, Bot, MessageSquare, Pin } from "lucide-react";
import { KIND_AGENTIC } from "@/lib/chat/unified-history";
import { chatMenu, deleteRows } from "../workbench/history/history-actions";
import { filterRows, selectWith, sortRows, timeLabel } from "../workbench/history/history-model";
import { FilterInput, RenameField } from "../workbench/history/history-pane";
import { openRow, useHistoryList } from "../workbench/history/history-provider";
import { moveIndex } from "../workbench/list-keys";

const COLUMNS = [["title", "Name"], ["kind", "Kind"], ["folder", "Folder"], ["at", "Last active"]];
const VIEWS = [["all", "All"], ["chat", "Quick"], ["agentic", "Agentic"], ["archived", "Archived"]];

export default function HistoryScreen() {
  const history = useHistoryList();
  const [text, setText] = useState("");
  const [view, setView] = useState("all");
  const [sort, setSort] = useState({ by: "at", down: true });
  const [pick, setPick] = useState({ selected: new Set(), anchor: null });
  const [cursor, setCursor] = useState(null);
  const [editing, setEditing] = useState(null);
  const body = useRef(null);

  const rows = useMemo(() => sortRows(filterRows(history.rows, { text, kind: view === "archived" ? "all" : view, archived: view === "archived" }), sort), [history.rows, text, view, sort]);
  const keys = rows.map((r) => r.key);
  const selected = rows.filter((r) => pick.selected.has(r.key));
  const focusKey = keys.includes(cursor) ? cursor : keys[0];

  const select = (key, options) => {
    setPick((p) => selectWith({ keys, ...p }, key, options));
    setCursor(key);
  };
  const focusRow = (key) => body.current?.querySelector(`[data-key="${CSS.escape(key)}"]`)?.focus();
  /* Acting on a row outside the selection acts on that row alone, as file managers do. */
  const targets = (row) => (pick.selected.has(row.key) ? selected : [row]);
  const menu = (list) => chatMenu(history, list, { rename: (row) => setEditing(row.key) });

  const onKeyDown = (e, row) => {
    const next = moveIndex(e.key, keys.indexOf(row.key), keys.length);
    const primary = e.metaKey || e.ctrlKey;
    if (next !== null) {
      select(keys[next], { range: e.shiftKey });
      focusRow(keys[next]);
    } else if (e.key === " ") select(row.key, { toggle: true });
    else if (primary && e.key.toLowerCase() === "a") setPick({ selected: new Set(keys), anchor: row.key });
    else if (e.key === "Escape") setPick({ selected: new Set(), anchor: null });
    else if (e.key === "Enter") openRow(row, { newWindow: primary });
    else if (e.key === "F2") setEditing(row.key);
    else if (e.key === "Delete" || (e.key === "Backspace" && e.metaKey)) void deleteRows(history, targets(row));
    else if (e.key === "ContextMenu" || (e.key === "F10" && e.shiftKey)) void menu(targets(row));
    else return;
    e.preventDefault();
  };

  return (
    <div className="flex h-full min-h-0 flex-col" data-testid="history-screen">
      <div className="flex shrink-0 items-center gap-2 border-b border-line px-3 py-2">
        <div className="w-64"><FilterInput value={text} onChange={setText} placeholder="Filter by name or folder" onDown={() => focusKey && focusRow(focusKey)} /></div>
        <div className="wb-segments !w-auto" role="group" aria-label="Show">
          {VIEWS.map(([id, label]) => <button key={id} type="button" className="px-3" aria-pressed={view === id} onClick={() => setView(id)}>{label}</button>)}
        </div>
        <span className="flex-1" />
        <span className="text-xs text-muted" aria-live="polite">{selected.length ? `${selected.length} selected` : ""}</span>
        <button type="button" className="wb-button" disabled={!selected.length} onClick={() => menu(selected)}>Actions…</button>
        <button type="button" className="wb-button" disabled={!selected.length} onClick={() => deleteRows(history, selected)}>Delete…</button>
      </div>
      <div className="wb-scroll min-h-0 flex-1">
        <table className="wb-table" role="grid" aria-multiselectable="true" aria-label="All chats">
          <thead>
            <tr>
              {COLUMNS.map(([by, label]) => (
                <th key={by} aria-sort={sort.by === by ? (sort.down ? "descending" : "ascending") : "none"}>
                  <button type="button" onClick={() => setSort((s) => ({ by, down: s.by === by ? !s.down : by === "at" }))}>
                    {label} {sort.by === by ? sort.down ? <ArrowDown aria-hidden /> : <ArrowUp aria-hidden /> : null}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody ref={body}>
            {rows.map((row) => (
              <tr
                key={row.key}
                data-key={row.key}
                tabIndex={row.key === focusKey ? 0 : -1}
                aria-selected={pick.selected.has(row.key)}
                onClick={(e) => select(row.key, { toggle: e.metaKey || e.ctrlKey, range: e.shiftKey })}
                onDoubleClick={() => openRow(row)}
                onKeyDown={(e) => onKeyDown(e, row)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  if (!pick.selected.has(row.key)) select(row.key);
                  void menu(targets(row));
                }}
              >
                <td>
                  {editing === row.key ? (
                    <RenameField row={row} onDone={(title) => {
                      setEditing(null);
                      if (title !== null) void history.rename(row, title);
                    }} />
                  ) : <span className="flex items-center gap-2">{row.pinned ? <Pin aria-label="Pinned" /> : null}<span className="truncate">{row.title || "Untitled"}</span></span>}
                </td>
                <td><span className="flex items-center gap-2">{row.kind === KIND_AGENTIC ? <><Bot aria-hidden />Agentic</> : <><MessageSquare aria-hidden />Quick</>}</span></td>
                <td>{row.folder}</td>
                <td className="tabular-nums">{timeLabel(row.at)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {history.loaded && !rows.length ? <p className="px-4 py-8 text-center text-sm text-muted">{text ? "No chats match." : view === "archived" ? "Nothing is archived." : "No chats yet. Start one with New chat."}</p> : null}
        {history.more ? <button type="button" className="wb-link px-4 py-3" onClick={history.showMore}>Load more</button> : null}
      </div>
    </div>
  );
}
