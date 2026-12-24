/** Every chat in a table: sort, multi-select, and act on many at once. */
import { useMemo, useState } from "react";
import { MessagesSquare, Pin, Plus } from "lucide-react";
import { PageFrame, PageState, Spacer, Table } from "../kit/page";
import { useCollection } from "../kit/use-collection";
import { KindIcon, kindName } from "../workbench/history/chat-kind";
import { chatMenu, deleteRows } from "../workbench/history/history-actions";
import { filterRows, sortRows, timeLabel } from "../workbench/history/history-model";
import { RenameField } from "../workbench/history/chat-list";
import { openRow, useHistoryList } from "../workbench/history/history-provider";
import { toggleNewChat } from "../workbench/new-chat";
import { SearchBox, Tabs } from "../workbench/controls";

const COLUMNS = [["title", "Name", { sort: "up" }], ["kind", "Kind", { sort: "up", width: 120, min: 480 }], ["folder", "Folder", { sort: "up", width: 180, min: 640 }], ["at", "Last active", { sort: "down", width: 130 }]];
const VIEWS = [["all", "All"], ["chat", "Quick"], ["agentic", "Agentic"], ["compare", "Compare"], ["archived", "Archived"]];

export default function HistoryScreen() {
  const history = useHistoryList();
  const [text, setText] = useState("");
  const [view, setView] = useState("all");
  const [sort, setSort] = useState({ by: "at", down: true });
  const [editing, setEditing] = useState(null);

  const rows = useMemo(() => sortRows(filterRows(history.rows, { text, kind: view === "archived" ? "all" : view, archived: view === "archived" }), sort), [history.rows, text, view, sort]);
  const menu = (list) => chatMenu(history, list, { rename: (row) => setEditing(row.key) });
  const collection = useCollection(rows, {
    keyOf: (r) => r.key,
    onOpen: openRow,
    onMenu: (list) => void menu(list),
    onDelete: (list) => void deleteRows(history, list),
    onKey: (e, row) => e.key === "F2" && (setEditing(row.key), true),
  });
  const { selected } = collection;
  const cells = {
    title: (row) => editing === row.key ? (
      <RenameField row={row} onDone={(title) => {
        setEditing(null);
        if (title !== null) void history.rename(row, title);
      }} />
    ) : <span className="kit-cell-name">{row.pinned ? <Pin aria-label="Pinned" /> : null}<span className="truncate">{row.title || "Untitled"}</span></span>,
    kind: (row) => <span className="kit-cell-name"><KindIcon kind={row.kind} />{kindName(row.kind)}</span>,
    folder: (row) => row.folder,
    at: (row) => timeLabel(row.at),
  };

  return (
    <PageFrame
      title="History"
      data-testid="history-screen"
      tools={<><SearchBox page className="kit-search" value={text} onChange={setText} placeholder="Search history" onDown={collection.focus} /><button type="button" className="wb-button kit-new" aria-haspopup="menu" aria-controls="new-chat-menu" onClick={(e) => toggleNewChat(e.currentTarget)}><Plus aria-hidden />New chat</button></>}
      scope={<Tabs label="Show" tabs={VIEWS} value={view} onChange={setView} />}
      status={<>
        <span aria-live="polite">{selected.length ? `${selected.length} selected` : `${rows.length}${history.more ? "+" : ""} ${rows.length === 1 ? "chat" : "chats"}`}</span>
        <Spacer />
        {selected.length ? <>
          <button type="button" className="kit-text" onClick={() => menu(selected)}>Actions…</button>
          <button type="button" className="kit-text" onClick={() => deleteRows(history, selected)}>Delete…</button>
        </> : null}
      </>}
    >
      <Table label="All chats" items={rows} collection={collection} sort={sort} onSort={setSort} columns={COLUMNS.map(([id, label, rest]) => ({ id, label, cell: cells[id], ...rest }))} />
      {history.loaded && !rows.length ? <PageState icon={MessagesSquare} title={text ? "No chats match." : view === "archived" ? "Nothing is archived." : "No chats yet."} /> : null}
      {history.more ? <button type="button" className="wb-link px-4 py-3" onClick={history.showMore}>Load more</button> : null}
    </PageFrame>
  );
}