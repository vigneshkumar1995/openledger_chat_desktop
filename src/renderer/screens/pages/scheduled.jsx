/** Reminders and tasks that run on their own: a table, and the selected one in full on the right. */
import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { AlarmClock, CalendarClock, MessagesSquare, Pause, Pencil, Play, Plus, RefreshCw, Trash2, Zap } from "lucide-react";
import { ScheduleEditorModal } from "@/components/agentic-v2/schedule-editor";
import { useGate } from "@/components/agentic-v2/v2-page";
import { agenticApi } from "@/lib/agentic-v2/agentic-api";
import { friendlyError } from "@/lib/agentic-v2/friendly-error";
import { KIND_LABELS, TASK_FILTERS, filterTasks, formatWhen, scheduleTextOf, sortTasks, statusWords } from "@/lib/agentic-v2/scheduled";
import { ActionButtons, ActionIcons, popupActions } from "../../kit/actions";
import { useOnReconnect } from "../../app/connection";
import { Details, DetailsEmpty, Facts, PageFrame, PageState, Section, Spacer, Table } from "../../kit/page";
import { useCollection } from "../../kit/use-collection";
import { IconButton, Tabs } from "../../workbench/controls";
import { go } from "../../workbench/history/history-provider";
import { showNotice } from "../../workbench/notice";

export function Scheduled() {
  const { t } = useTranslation("agents");
  const title = t("scheduledScreen.title", "Scheduled");
  const gate = useGate();
  return gate ? <PageFrame title={title}>{gate}</PageFrame> : <Tasks title={title} />;
}

function Tasks({ title }) {
  const { t } = useTranslation("agents");
  const api = useMemo(() => agenticApi(), []);
  const [tasks, setTasks] = useState(null);
  const [failed, setFailed] = useState(false);
  const [filter, setFilter] = useState("all");
  const [editing, setEditing] = useState(null); // { task } or { task: null } for a new one
  const [busy, setBusy] = useState(null);

  const refresh = useCallback(async () => {
    try {
      setTasks(sortTasks(await api.listTasks()));
      setFailed(false);
    } catch {
      setTasks((now) => now ?? []);
      setFailed(true);
    }
  }, [api]);
  useEffect(() => void refresh(), [refresh]);
  useOnReconnect(refresh);

  const put = (next) => next && setTasks((now) => sortTasks((now ?? []).map((task) => (task.id === next.id ? { ...task, ...next } : task))));
  const act = async (task, work, done) => {
    setBusy(task.id);
    try {
      put(await work());
      if (done) showNotice(done, 5000);
    } catch (err) {
      showNotice(friendlyError(err, t("scheduledScreen.errors.action", "That didn't work. Try again.")));
    } finally {
      setBusy(null);
    }
  };
  const remove = async (task) => {
    const yes = await window.heyopen.confirm({ message: t("scheduledScreen.confirm.title", "Delete “{{title}}”?", { title: task.title }), detail: task.kind === "run" ? t("scheduledScreen.confirm.run", "It won't run again.") : t("scheduledScreen.confirm.reminder", "You won't be reminded."), confirm: t("common:actions.delete", "Delete"), danger: true });
    if (!yes) return;
    await act(task, async () => {
      await api.deleteTask(task.id);
      setTasks((now) => (now ?? []).filter((x) => x.id !== task.id));
    });
  };
  const save = async (value) => {
    if (editing.task) put(await api.updateTask(editing.task.id, value));
    else {
      const task = await api.createTask(value);
      if (task) setTasks((now) => sortTasks([task, ...(now ?? [])]));
    }
    setEditing(null);
  };

  const canResume = (task) => task.status === "paused" || task.status === "failed"; // three failed runs stop a task
  const answerOf = (task) => (task.kind === "run" && task.last_status === "ok" ? task.last_result_thread_id || task.thread_id : null);
  const actionsFor = (task) => [
    { id: "answer", label: t("scheduledScreen.seeAnswer", "See the answer"), icon: MessagesSquare, primary: true, enabled: Boolean(answerOf(task)), run: () => go(`/agentic-chat/${answerOf(task)}`), testId: "scheduled-result" },
    { id: "edit", label: t("common:actions.edit", "Edit"), menuLabel: "Edit…", icon: Pencil, primary: !answerOf(task), busy: busy === task.id, run: () => setEditing({ task }), testId: "scheduled-edit" },
    { id: "pause", label: canResume(task) ? t("scheduledScreen.resume", "Resume") : t("scheduledScreen.pause", "Pause"), icon: canResume(task) ? Play : Pause, busy: busy === task.id, enabled: task.status === "active" || canResume(task), run: () => act(task, () => api.updateTask(task.id, { status: canResume(task) ? "active" : "paused" })), testId: "scheduled-pause" },
    { id: "run", label: t("scheduledScreen.runNow", "Run now"), icon: Zap, busy: busy === task.id, enabled: task.kind === "run", run: () => act(task, () => api.runTask(task.id), t("scheduledScreen.runStarted", "Started. The answer will show up in your notifications.")), testId: "scheduled-run" },
    null,
    { id: "delete", label: t("common:actions.delete", "Delete"), menuLabel: "Delete…", icon: Trash2, danger: true, busy: busy === task.id, run: () => remove(task), testId: "scheduled-delete" },
  ];
  const shown = filterTasks(tasks ?? [], filter);
  const collection = useCollection(shown, {
    keyOf: (task) => task.id,
    onOpen: (task) => setEditing({ task }),
    onPreview: undefined,
    onMenu: ([task]) => popupActions(actionsFor(task)),
    onDelete: ([task]) => remove(task),
  });
  const { current } = collection;
  const next = (task) => (task.status === "active" && task.next_run_at ? formatWhen(task.next_run_at, task.timezone) : "");
  const Status = ({ task }) => <span className="kit-state-dot" data-tone={task.status}>{statusWords(task).label}</span>;

  return (
    <PageFrame
      title={title}
      data-testid="scheduled-screen"
      tools={<>
        <IconButton label="Refresh" onClick={refresh}><RefreshCw /></IconButton>
        <button type="button" className="wb-button kit-new" onClick={() => setEditing({ task: null })} data-testid="scheduled-new"><Plus aria-hidden />{t("scheduledScreen.new", "New")}</button>
      </>}
      scope={<Tabs label={t("scheduledScreen.filters.aria", "Show")} value={filter} onChange={setFilter} tabs={TASK_FILTERS.map((f) => [f.id, f.label])} />}
      status={<><span aria-live="polite">{`${shown.length} ${shown.length === 1 ? "item" : "items"}`}</span><Spacer />{current ? <ActionIcons actions={actionsFor(current)} /> : null}</>}
      details={current ? <Task key={current.id} task={current} next={next(current)} status={<Status task={current} />} actions={actionsFor(current)} /> : <DetailsEmpty>{t("scheduledScreen.subtitle", "Your reminders and the tasks that run on their own.")} Select one to see when it runs and how it last went.</DetailsEmpty>}
    >
      {tasks === null ? <PageState busy title={t("scheduledScreen.loading", "Loading…")} />
        : failed && !tasks.length ? <PageState icon={CalendarClock} data-testid="scheduled-error" title={t("scheduledScreen.errors.load", "Could not load your reminders and tasks. Try again.")} action={<button type="button" className="wb-button" onClick={refresh}>Try again</button>} />
        : !shown.length ? <PageState icon={CalendarClock} data-testid="scheduled-empty" title={tasks.length ? t("scheduledScreen.empty.filtered", "Nothing here.") : "Nothing scheduled yet."} detail={tasks.length ? null : "Ask in a chat, for example “remind me at 6 pm to call mum”, or press New."} />
        : <Table label={title} items={shown} collection={collection} rowProps={(task) => ({ "data-testid": "scheduled-row", "data-kind": task.kind, "data-status": task.status })} columns={[
          { id: "title", label: "Name", cell: (task) => <span className="kit-cell-name">{task.kind === "run" ? <CalendarClock aria-hidden /> : <AlarmClock aria-hidden />}<span className="truncate">{task.title}</span></span> },
          { id: "when", label: "Repeats", width: "26%", min: 480, cell: scheduleTextOf },
          { id: "next", label: "Next", width: "22%", min: 640, cell: next },
          { id: "status", label: "Status", width: 110, cell: (task) => <Status task={task} /> },
        ]} />}
      {editing ? <ScheduleEditorModal task={editing.task} onClose={() => setEditing(null)} onSave={save} /> : null}
    </PageFrame>
  );
}

function Task({ task, next, status, actions }) {
  const { t } = useTranslation("agents");
  const last = task.last_status === "failed" ? task.last_error || t("scheduledScreen.last.failed", "The last run didn't finish.")
    : task.last_status === "skipped" ? task.last_error || t("scheduledScreen.last.skipped", "The last run was skipped.")
    : task.last_status === "ok" && task.last_run_at ? formatWhen(task.last_run_at, task.timezone) : null;
  return (
    <Details title={task.title} subtitle={KIND_LABELS[task.kind]} footer={<ActionButtons actions={actions} />}>
      <Section title="Details">
        <Facts rows={[["Status", status], ["Repeats", scheduleTextOf(task)], ["Next", next], ["Last run", last], ["Time zone", task.timezone?.replace(/_/g, " ")], ["Tell me by", task.notify === "email" ? t("scheduleEditor.notify.email", "Email too") : t("scheduleEditor.notify.inApp", "Notification here")]]} />
      </Section>
      {task.prompt ? <Section title={t("scheduleEditor.prompt.label", "What should it do?")}><p className="select-text whitespace-pre-wrap break-words text-xs leading-relaxed text-ink">{task.prompt}</p></Section> : null}
    </Details>
  );
}
