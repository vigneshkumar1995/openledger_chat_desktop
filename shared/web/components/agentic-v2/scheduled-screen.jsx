"use client";

/**
 * Scheduled (Phase 5 S4, plan §3.5): every reminder and scheduled task,
 * with the next time, the last result (a link to its chat) and the status.
 * Filters: All / Reminders / Tasks / Paused. Per item: Pause/Resume, Edit
 * (the same editor as the chat card), Run now (tasks only; counts toward
 * the daily limit) and Delete. "New" opens the editor for a new one.
 */

import { useCallback, useEffect, useMemo, useState } from "react";
import { AlarmClock, CalendarClock, Loader2, Pause, Pencil, Play, Plus, Trash2, Zap } from "lucide-react";
import { useTranslation } from "react-i18next";
import { tx } from "@/lib/i18n/translate";
import { AGENTIC_CHAT_PATH } from "@/lib/agentic-chat/constants";
import { agenticApi } from "@/lib/agentic-v2/agentic-api";
import { TASK_FILTERS, filterTasks, formatWhen, scheduleTextOf, sortTasks, statusWords } from "@/lib/agentic-v2/scheduled";
import { StatusBadge } from "./cards/card-shell";
import { Modal, btn, btnDanger, btnPrimary } from "./modal";
import { ScheduleEditorModal } from "./schedule-editor";
import { V2Page } from "./v2-page";
import { friendlyError } from "@/lib/agentic-v2/friendly-error";

function lastResult(t) {
  if (t.last_status === "failed") return { text: t.last_error || tx("agents:scheduledScreen.last.failed", "The last run didn't finish."), tone: "danger" };
  if (t.last_status === "skipped") return { text: t.last_error || tx("agents:scheduledScreen.last.skipped", "The last run was skipped."), tone: "muted" };
  if (t.last_status === "ok" && t.last_run_at) return { text: tx("agents:scheduledScreen.last.ran", "Last ran {{when}}", { when: formatWhen(t.last_run_at, t.timezone) }), tone: "muted" };
  return null;
}

export function ScheduledScreen({ api: injectedApi, skipGates = false }) {
  const { t } = useTranslation("agents");
  const api = useMemo(() => injectedApi || agenticApi(), [injectedApi]);
  const [tasks, setTasks] = useState(null);
  const [filter, setFilter] = useState("all");
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);
  const [editing, setEditing] = useState(null); // {task} | {task:null}
  const [confirm, setConfirm] = useState(null);
  const [busy, setBusy] = useState(null); // task id

  const refresh = useCallback(
    () =>
      api
        .listTasks()
        .then((list) => {
          setTasks(sortTasks(list));
          setError(null);
        })
        .catch(() => {
          setTasks((cur) => cur || []);
          setError(t("scheduledScreen.errors.load", "Could not load your reminders and tasks. Try again."));
        }),
    [api, t],
  );
  useEffect(() => {
    refresh();
  }, [refresh]);

  const replace = (next) => next && setTasks((cur) => sortTasks((cur || []).map((task) => (task.id === next.id ? { ...task, ...next } : task))));

  async function act(task, fn, done) {
    setBusy(task.id);
    setError(null);
    setNotice(null);
    try {
      const res = await fn();
      replace(res);
      if (done) setNotice(done);
    } catch (err) {
      setError(friendlyError(err, t("scheduledScreen.errors.action", "That didn't work. Try again.")));
    } finally {
      setBusy(null);
    }
  }

  async function remove(task) {
    setConfirm(null);
    await act(task, async () => {
      await api.deleteTask(task.id);
      setTasks((cur) => (cur || []).filter((x) => x.id !== task.id));
      return null;
    });
  }

  async function save(value) {
    if (editing?.task) {
      replace(await api.updateTask(editing.task.id, value));
    } else {
      const task = await api.createTask(value);
      if (task) setTasks((cur) => sortTasks([task, ...(cur || [])]));
    }
    setEditing(null);
  }

  const shown = filterTasks(tasks || [], filter);
  return (
    <V2Page
      title={t("scheduledScreen.title", "Scheduled")}
      subtitle={t("scheduledScreen.subtitle", "Your reminders and the tasks that run on their own.")}
      skipGates={skipGates}
      testId="scheduled-screen"
      actions={
        <button type="button" className={btnPrimary} onClick={() => setEditing({ task: null })} data-testid="scheduled-new">
          <Plus className="h-3.5 w-3.5" aria-hidden /> {t("scheduledScreen.new", "New")}
        </button>
      }
    >
      <div className="mb-4 flex gap-1" role="tablist" aria-label={t("scheduledScreen.filters.aria", "Show")}>
        {TASK_FILTERS.map((f) => (
          <button key={f.id} type="button" role="tab" aria-selected={filter === f.id} onClick={() => setFilter(f.id)} className={`rounded-lg px-2.5 py-1 text-xs ${filter === f.id ? "bg-selected text-ink" : "text-muted hover:text-ink"}`} data-testid={`filter-${f.id}`}>
            {f.label}
          </button>
        ))}
      </div>
      {error ? (
        <p role="alert" className="mb-3 text-sm text-danger" data-testid="scheduled-error">
          {error}
        </p>
      ) : null}
      {notice ? (
        <p role="status" className="mb-3 text-sm text-muted" data-testid="scheduled-notice">
          {notice}
        </p>
      ) : null}
      {tasks === null ? (
        <p className="py-10 text-center text-sm text-faint">{t("scheduledScreen.loading", "Loading…")}</p>
      ) : !shown.length ? (
        <p className="py-10 text-center text-sm text-faint" data-testid="scheduled-empty">
          {tasks.length
            ? t("scheduledScreen.empty.filtered", "Nothing here.")
            : t("scheduledScreen.empty.none", "Nothing scheduled yet. Ask in a chat — “remind me at 6 pm to call mum” — or press New.")}
        </p>
      ) : (
        <ul className="flex flex-col gap-2" data-testid="scheduled-list">
          {shown.map((task) => {
            const st = statusWords(task);
            const last = lastResult(task);
            const Icon = task.kind === "run" ? CalendarClock : AlarmClock;
            // A stopped task (3 failed runs) can be resumed like a paused one.
            const resumable = task.status === "paused" || task.status === "failed";
            const live = task.status === "active" || resumable;
            const resultThread = task.last_result_thread_id || task.thread_id;
            return (
              <li key={task.id} className="rounded-2xl border border-line bg-raised px-4 py-3 text-sm" data-testid="scheduled-row" data-kind={task.kind} data-status={task.status}>
                <div className="flex items-start gap-3">
                  <Icon className="mt-0.5 h-4 w-4 shrink-0 text-accent" aria-hidden />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="break-words font-medium text-ink">{task.title}</span>
                      <StatusBadge tone={st.tone}>{st.label}</StatusBadge>
                    </div>
                    <div className="text-muted">
                      {scheduleTextOf(task)}
                      {task.status === "active" && task.next_run_at ? ` · ${t("scheduledScreen.next", "Next: {{when}}", { when: formatWhen(task.next_run_at, task.timezone) })}` : ""}
                    </div>
                    {last ? (
                      <div className={`text-xs ${last.tone === "danger" ? "text-danger" : "text-faint"}`}>
                        {last.text}
                        {resultThread && task.kind === "run" && task.last_status === "ok" ? (
                          <>
                            {" · "}
                            <a href={`${AGENTIC_CHAT_PATH}/${resultThread}`} className="underline hover:text-ink" data-testid="scheduled-result">
                              {t("scheduledScreen.seeAnswer", "See the answer")}
                            </a>
                          </>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                </div>
                <div className="mt-2 flex flex-wrap gap-2">
                  {live ? (
                    <button type="button" className={btn} disabled={busy === task.id} onClick={() => act(task, () => api.updateTask(task.id, { status: resumable ? "active" : "paused" }))} data-testid="scheduled-pause">
                      {busy === task.id ? <Loader2 className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" aria-hidden /> : resumable ? <Play className="h-3.5 w-3.5" aria-hidden /> : <Pause className="h-3.5 w-3.5" aria-hidden />}
                      {resumable ? t("scheduledScreen.resume", "Resume") : t("scheduledScreen.pause", "Pause")}
                    </button>
                  ) : null}
                  <button type="button" className={btn} disabled={busy === task.id} onClick={() => setEditing({ task })} data-testid="scheduled-edit">
                    <Pencil className="h-3.5 w-3.5" aria-hidden /> {t("common:actions.edit", "Edit")}
                  </button>
                  {task.kind === "run" ? (
                    <button type="button" className={btn} disabled={busy === task.id} onClick={() => act(task, () => api.runTask(task.id), t("scheduledScreen.runStarted", "Started. The answer will show up in your notifications."))} data-testid="scheduled-run">
                      <Zap className="h-3.5 w-3.5" aria-hidden /> {t("scheduledScreen.runNow", "Run now")}
                    </button>
                  ) : null}
                  <button type="button" className={btnDanger} disabled={busy === task.id} onClick={() => setConfirm(task)} data-testid="scheduled-delete">
                    <Trash2 className="h-3.5 w-3.5" aria-hidden /> {t("common:actions.delete", "Delete")}
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {editing ? <ScheduleEditorModal task={editing.task} onClose={() => setEditing(null)} onSave={save} /> : null}
      {confirm ? (
        <Modal title={t("scheduledScreen.confirm.title", "Delete “{{title}}”?", { title: confirm.title })} onClose={() => setConfirm(null)} testId="scheduled-confirm">
          <p className="mb-3 text-sm text-muted">{confirm.kind === "run" ? t("scheduledScreen.confirm.run", "It won't run again.") : t("scheduledScreen.confirm.reminder", "You won't be reminded.")}</p>
          <div className="flex justify-end gap-2">
            <button type="button" className={btn} onClick={() => setConfirm(null)}>
              {t("common:actions.cancel", "Cancel")}
            </button>
            <button type="button" className={btnDanger} onClick={() => remove(confirm)} data-testid="scheduled-confirm-delete">
              {t("common:actions.delete", "Delete")}
            </button>
          </div>
        </Modal>
      ) : null}
    </V2Page>
  );
}
