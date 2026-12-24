"use client";

/**
 * The room's task board (plan §3.7, R7): numbered tasks in columns by
 * status. Drag a card to another column to change its status, or onto
 * another card to put it before that one; every drag has a keyboard
 * twin (the status and assignee menus on the card). A task with a reply
 * thread opens it. Changes show at once and are undone if Studio refuses.
 */

import { useMemo, useState } from "react";
import { Hash, Loader2, Plus, Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { msg, tm } from "@/lib/i18n/msg";
import { boardColumns } from "@/lib/agentic-v2/rooms/room-state";
import { MAX_TASK_TITLE } from "@/lib/agentic-v2/rooms/shapes";
import { Avatar } from "./avatar";
import { SidePanel } from "./side-panel";

export const STATUS_LABELS = {
  open: msg("agents:rooms.board.status.open", "Open"),
  claimed: msg("agents:rooms.board.status.claimed", "Claimed"),
  in_progress: msg("agents:rooms.board.status.inProgress", "In progress"),
  blocked: msg("agents:rooms.board.status.blocked", "Blocked"),
  done: msg("agents:rooms.board.status.done", "Done"),
  cancelled: msg("agents:rooms.board.status.cancelled", "Cancelled"),
};

const SELECT = "h-7 max-w-[9rem] rounded-md border border-line bg-canvas px-1.5 text-[11px] text-ink outline-none focus:border-accent";

function assigneeOf(task, members) {
  if (task.assignee_is_octo) return members.find((m) => m.is_octo) || null;
  if (task.assignee_assistant_id) return members.find((m) => m.assistant_id === task.assignee_assistant_id) || null;
  return null;
}

const assigneeValue = (task) => (task.assignee_is_octo ? "octo" : task.assignee_assistant_id || "");
const assigneeBody = (value) => (value === "" ? null : value === "octo" ? { octo: true } : { assistant_id: value });

export function BoardPanel({ roomId, state, api, dispatch, reload, onOpenThread, onClose }) {
  const { t } = useTranslation("agents");
  const { tasks } = state;
  const cols = useMemo(() => boardColumns({ tasks }), [tasks]);
  const { members } = state;
  const agents = useMemo(() => members.filter((m) => m.kind !== "user"), [members]);
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [dragging, setDragging] = useState(null);
  const [over, setOver] = useState(null);

  async function change(task, patch) {
    setError(null);
    dispatch({ type: "task", task: { ...task, ...patchToTask(patch) } });
    try {
      const saved = await api.updateTask(roomId, task.id, patch);
      if (saved) dispatch({ type: "task", task: saved });
    } catch (err) {
      dispatch({ type: "task", task });
      setError(err?.message || t("rooms.board.errors.save", "Could not save the change."));
    }
  }

  async function remove(task) {
    setError(null);
    dispatch({ type: "task", deleted: true, id: task.id });
    try {
      await api.deleteTask(roomId, task.id);
    } catch (err) {
      setError(err?.message || t("rooms.board.errors.delete", "Could not delete the task."));
      reload();
    }
  }

  async function create(e) {
    e.preventDefault();
    const name = title.trim();
    if (!name) return;
    setBusy(true);
    setError(null);
    try {
      const task = await api.createTask(roomId, { title: name });
      if (task) dispatch({ type: "task", task });
      setTitle("");
    } catch (err) {
      setError(err?.message || t("rooms.board.errors.add", "Could not add the task."));
    } finally {
      setBusy(false);
    }
  }

  /** Drop `taskId` into `status`, before `beforeTask` (or at the end). */
  function drop(taskId, status, beforeTask = null) {
    const task = state.tasks[taskId];
    if (!task) return;
    const column = cols[status].filter((x) => x.id !== taskId);
    let position;
    if (beforeTask && beforeTask.id !== taskId) position = beforeTask.position;
    else position = column.length ? column[column.length - 1].position + 1 : 0;
    const patch = {};
    if (task.status !== status) patch.status = status;
    if (task.position !== position) patch.position = Math.max(0, position);
    if (Object.keys(patch).length) change(task, patch);
  }

  return (
    <SidePanel title={t("rooms.board.title", "Board")} onClose={onClose} testId="board-panel" wide>
      <div className="flex flex-col gap-3 p-3">
        <form onSubmit={create} className="flex gap-2">
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={MAX_TASK_TITLE}
            placeholder={t("rooms.board.addPlaceholder", "Add a task")}
            aria-label={t("rooms.board.newTask", "New task")}
            className="min-w-0 flex-1 rounded-lg border border-line bg-canvas px-2.5 py-1.5 text-sm text-ink outline-none focus:border-accent"
          />
          <button type="submit" disabled={busy || !title.trim()} className="inline-flex items-center gap-1 rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-on-accent hover:bg-accent-hover disabled:opacity-50">
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" aria-hidden />} {t("rooms.board.add", "Add")}
          </button>
        </form>
        {error ? (
          <p role="alert" className="text-xs text-danger">
            {error}
          </p>
        ) : null}
        {!state.tasksLoaded ? <p className="text-xs text-faint">{t("rooms.board.loading", "Loading the board…")}</p> : null}
        {state.tasksLoaded && !Object.keys(state.tasks).length ? <p className="text-sm text-muted">{t("rooms.board.empty", "No tasks yet. Ask HeyOpen for something bigger and it will plan it here, or add one yourself.")}</p> : null}

        <div className="flex gap-3 overflow-x-auto pb-2 md:flex-col md:overflow-visible lg:flex-row lg:overflow-x-auto" data-testid="board-columns">
          {Object.keys(STATUS_LABELS).map((status) => {
            const list = cols[status];
            if (status === "cancelled" && !list.length) return null;
            return (
              <section
                key={status}
                aria-label={tm(t, STATUS_LABELS[status])}
                className={`flex w-60 shrink-0 flex-col gap-2 rounded-xl p-2 md:w-auto lg:w-56 ${over === status ? "bg-accent/10" : "bg-selected/50"}`}
                onDragOver={(e) => {
                  if (!dragging) return;
                  e.preventDefault();
                  setOver(status);
                }}
                onDragLeave={() => setOver((o) => (o === status ? null : o))}
                onDrop={(e) => {
                  e.preventDefault();
                  setOver(null);
                  if (dragging) drop(dragging, status);
                  setDragging(null);
                }}
                data-testid="board-column"
                data-status={status}
              >
                <h3 className="flex items-center justify-between px-1 text-xs font-medium text-muted">
                  {tm(t, STATUS_LABELS[status])} <span className="text-faint">{list.length}</span>
                </h3>
                <ul className="flex flex-col gap-2">
                  {list.map((task) => {
                    const who = assigneeOf(task, members);
                    return (
                      <li
                        key={task.id}
                        draggable
                        onDragStart={(e) => {
                          setDragging(task.id);
                          e.dataTransfer.effectAllowed = "move";
                          e.dataTransfer.setData("text/plain", task.id);
                        }}
                        onDragEnd={() => {
                          setDragging(null);
                          setOver(null);
                        }}
                        onDragOver={(e) => dragging && dragging !== task.id && e.preventDefault()}
                        onDrop={(e) => {
                          if (!dragging || dragging === task.id) return;
                          e.preventDefault();
                          e.stopPropagation();
                          setOver(null);
                          drop(dragging, status, task);
                          setDragging(null);
                        }}
                        className={`cursor-grab rounded-lg border border-line bg-raised p-2 text-sm shadow-sm active:cursor-grabbing ${dragging === task.id ? "opacity-50" : ""}`}
                        data-testid="board-task"
                        data-task-id={task.id}
                      >
                        <p className="text-ink">
                          <span className="mr-1 text-xs text-faint">#{task.number}</span>
                          {task.title}
                        </p>
                        <div className="mt-2 flex flex-wrap items-center gap-1.5">
                          {who ? <Avatar size="sm" author={{ kind: "agent", is_octo: who.is_octo }} member={who} /> : null}
                          <select className={SELECT} value={assigneeValue(task)} onChange={(e) => change(task, { assignee: assigneeBody(e.target.value) })} aria-label={t("rooms.board.assigneeLabel", "Assignee for task {{number}}", { number: task.number })}>
                            <option value="">{t("rooms.board.unassigned", "Unassigned")}</option>
                            {agents.map((m) => (
                              <option key={m.id} value={m.is_octo ? "octo" : m.assistant_id || ""}>
                                {m.name}
                              </option>
                            ))}
                          </select>
                          <select className={SELECT} value={task.status} onChange={(e) => drop(task.id, e.target.value)} aria-label={t("rooms.board.statusLabel", "Status of task {{number}}", { number: task.number })}>
                            {Object.entries(STATUS_LABELS).map(([k, v]) => (
                              <option key={k} value={k}>
                                {tm(t, v)}
                              </option>
                            ))}
                          </select>
                          <span className="ml-auto flex gap-0.5">
                            {task.thread_message_id ? (
                              <button type="button" aria-label={t("rooms.board.openThreadLabel", "Open the thread of task {{number}}", { number: task.number })} title={t("rooms.board.openThread", "Open its thread")} onClick={() => onOpenThread(task.thread_message_id)} className="grid h-6 w-6 place-items-center rounded-md text-muted hover:bg-selected hover:text-ink">
                                <Hash className="h-3.5 w-3.5" />
                              </button>
                            ) : null}
                            <button type="button" aria-label={t("rooms.board.deleteLabel", "Delete task {{number}}", { number: task.number })} title={t("common:actions.delete", "Delete")} onClick={() => remove(task)} className="grid h-6 w-6 place-items-center rounded-md text-muted hover:bg-selected hover:text-danger">
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </span>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </section>
            );
          })}
        </div>
      </div>
    </SidePanel>
  );
}

function patchToTask(patch) {
  const out = { ...patch };
  if (patch.assignee !== undefined) {
    delete out.assignee;
    out.assignee_is_octo = Boolean(patch.assignee?.octo);
    out.assignee_assistant_id = patch.assignee?.assistant_id || null;
  }
  return out;
}
