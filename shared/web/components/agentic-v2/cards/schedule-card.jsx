"use client";

/**
 * The `schedule` and `schedule_list` cards (Phase 5, plan §3.4/§3.5).
 * ------------------------------------------------------------------
 * schedule       "Reminder set" / "Task scheduled" / "… updated" / "… cancelled":
 *                title, when in plain words, the next time, and Pause/Resume,
 *                Edit time (the panel's editor), Delete (with Undo for a few
 *                seconds; the delete is sent only when Undo has passed).
 * schedule_list  the user's reminders and tasks, with a link to the panel.
 *
 * Live state: the card's data is what the agent saw when it ran. When the
 * screen offers `scheduled` (synced chats), the card asks it for the task's
 * current state once, so a reload shows a task paused or deleted since.
 * A delete is also saved as the card's state ("dismissed", final in Studio).
 */

import { useEffect, useRef, useState } from "react";
import { AlarmClock, CalendarClock, ListChecks, Loader2, Pause, Pencil, Play, Trash2, Undo2 } from "lucide-react";
import { AGENTIC_CHAT_PATH } from "@/lib/agentic-chat/constants";
import { UNDO_MS } from "@/lib/agentic-v2/sidebar";
import { formatWhen, scheduleCardTitle, scheduleCardView, scheduleTextOf, statusWords } from "@/lib/agentic-v2/scheduled";
import { ScheduleEditorModal } from "../schedule-editor";
import { useCardActions } from "./card-actions";
import { CARD_BUTTON, CardShell, StatusBadge } from "./card-shell";
import { friendlyError } from "@/lib/agentic-v2/friendly-error";
import { useTranslation } from "react-i18next";

const SCHEDULED_HREF = `${AGENTIC_CHAT_PATH}/scheduled`;

function whenLine(task, now, t) {
  const text = scheduleTextOf(task, now);
  const next = task.status === "active" && task.next_run_at ? formatWhen(task.next_run_at, task.timezone, now) : "";
  const showNext = next && !(task.schedule?.type === "once" && text.includes(next));
  return showNext ? t("agents:cards.schedule.whenWithNext", "{{when}} · Next: {{next}}", { when: text, next }) : text;
}

export function ScheduleCard({ card }) {
  const { t } = useTranslation("agents");
  const { scheduled, setCardState, mode } = useCardActions();
  const base = scheduleCardView(card?.data);
  const [task, setTask] = useState(base);
  const [gone, setGone] = useState(card?.state === "dismissed" || base.state === "cancelled");
  const [pendingDelete, setPendingDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [editing, setEditing] = useState(false);
  const timer = useRef(null);
  const commitRef = useRef(null);

  // Ask once for the task's current state (paused, edited or deleted since).
  const lookedUp = useRef(false);
  useEffect(() => {
    if (lookedUp.current || gone || !base.id || !scheduled?.list) return;
    lookedUp.current = true;
    let alive = true;
    scheduled
      .list()
      .then((list) => {
        if (!alive || !Array.isArray(list)) return;
        const live = list.find((t) => t.id === base.id);
        if (live) setTask((cur) => ({ ...cur, ...live }));
        else setGone(true);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [base.id, scheduled, gone]);

  // Leaving with a delete pending sends it (Undo was not pressed).
  useEffect(
    () => () => {
      if (timer.current) {
        clearTimeout(timer.current);
        commitRef.current?.();
      }
    },
    [],
  );

  const canAct = Boolean(scheduled && task.id) && mode !== "temporary";

  async function run(fn) {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(friendlyError(err, t("cards.schedule.failed", "That didn't work. Try again.")));
    } finally {
      setBusy(false);
    }
  }

  // A stopped task (3 failed runs) can be resumed like a paused one.
  const resumable = task.status === "paused" || task.status === "failed";
  const togglePause = () =>
    run(async () => {
      const next = await scheduled.update(task.id, { status: resumable ? "active" : "paused" });
      if (next) setTask((cur) => ({ ...cur, ...next }));
    });

  async function commitDelete() {
    timer.current = null;
    try {
      await scheduled.remove(task.id);
      setGone(true);
      setPendingDelete(false);
      setCardState?.(card, "dismissed");
    } catch (err) {
      setPendingDelete(false);
      setError(friendlyError(err, t("cards.schedule.deleteFailed", "Could not delete it. Try again.")));
    }
  }
  useEffect(() => {
    commitRef.current = commitDelete;
  });

  function startDelete() {
    setError(null);
    setPendingDelete(true);
    timer.current = setTimeout(() => commitRef.current?.(), UNDO_MS);
  }
  function undoDelete() {
    clearTimeout(timer.current);
    timer.current = null;
    setPendingDelete(false);
  }

  const Icon = task.kind === "run" ? CalendarClock : AlarmClock;
  if (gone) {
    return (
      <CardShell kind="schedule" data-state="deleted" tone="muted" icon={Icon} title={<span className="font-normal text-muted">{base.state === "cancelled" ? scheduleCardTitle(base) : t("cards.schedule.noLonger", "No longer scheduled.")}</span>} subtitle={task.title} />
    );
  }
  if (pendingDelete) {
    return (
      <CardShell
        kind="schedule"
        data-state="deleting"
        tone="muted"
        icon={Trash2}
        title={<span className="font-normal text-muted">{t("cards.schedule.deleted", "Deleted “{{title}}”.", { title: task.title })}</span>}
        actions={
          <button type="button" onClick={undoDelete} className={CARD_BUTTON.secondary} data-testid="schedule-undo">
            <Undo2 className="h-3.5 w-3.5" aria-hidden /> {t("cards.schedule.undo", "Undo")}
          </button>
        }
      />
    );
  }
  const status = statusWords(task);
  const now = new Date();
  return (
    <>
      <CardShell
        kind="schedule"
        data-state={task.status}
        icon={Icon}
        title={scheduleCardTitle(base)}
        subtitle={
          <>
            <span className="text-ink">{task.title}</span>
            <span className="block" data-testid="schedule-when">
              {whenLine(task, now, t)}
            </span>
          </>
        }
        badge={task.status !== "active" ? <StatusBadge tone={status.tone}>{status.label}</StatusBadge> : null}
        actions={
          canAct && (task.status === "active" || resumable) ? (
            <>
              <button type="button" onClick={togglePause} disabled={busy} className={CARD_BUTTON.secondary} data-testid="schedule-pause">
                {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" aria-hidden /> : resumable ? <Play className="h-3.5 w-3.5" aria-hidden /> : <Pause className="h-3.5 w-3.5" aria-hidden />}
                {resumable ? t("cards.schedule.resume", "Resume") : t("cards.schedule.pause", "Pause")}
              </button>
              <button type="button" onClick={() => setEditing(true)} disabled={busy} className={CARD_BUTTON.ghost} data-testid="schedule-edit">
                <Pencil className="h-3.5 w-3.5" aria-hidden /> {t("cards.schedule.editTime", "Edit time")}
              </button>
              <button type="button" onClick={startDelete} disabled={busy} className={CARD_BUTTON.ghost} data-testid="schedule-delete">
                <Trash2 className="h-3.5 w-3.5" aria-hidden /> {t("common:actions.delete", "Delete")}
              </button>
            </>
          ) : null
        }
        footer={
          error ? (
            <p role="alert" className="mt-3 text-sm text-danger">
              {error}
            </p>
          ) : null
        }
      />
      {editing ? (
        <ScheduleEditorModal
          task={task}
          timeOnly
          onClose={() => setEditing(false)}
          onSave={async (patch) => {
            const next = await scheduled.update(task.id, patch);
            if (next) setTask((cur) => ({ ...cur, ...next }));
            setEditing(false);
          }}
        />
      ) : null}
    </>
  );
}

export function ScheduleListCard({ card }) {
  const { t } = useTranslation("agents");
  const { surface } = useCardActions();
  const items = (Array.isArray(card?.data?.items) ? card.data.items : []).map(scheduleCardView).filter((t) => t.id || t.title);
  const now = new Date();
  const linkProps = surface === "extension" ? { target: "_blank", rel: "noopener noreferrer" } : {};
  return (
    <CardShell
      kind="schedule_list"
      icon={ListChecks}
      title={items.length ? t("cards.scheduleList.title", "Your reminders and tasks") : t("cards.scheduleList.empty", "Nothing scheduled yet")}
      actions={
        <a href={SCHEDULED_HREF} className={CARD_BUTTON.secondary} data-testid="schedule-list-manage" {...linkProps}>
          {t("cards.scheduleList.manage", "Manage")}
        </a>
      }
    >
      {items.length ? (
        <ul className="flex flex-col divide-y divide-line" data-testid="schedule-list">
          {items.slice(0, 20).map((item, i) => {
            const st = statusWords(item);
            return (
              <li key={item.id || i} className="flex items-start justify-between gap-3 py-1.5">
                <div className="min-w-0">
                  <div className="truncate text-ink">{item.title}</div>
                  <div className="text-xs text-muted">{whenLine(item, now, t)}</div>
                </div>
                <StatusBadge tone={st.tone}>{item.kind === "run" ? t("cards.scheduleList.task", "Task") : t("cards.scheduleList.reminder", "Reminder")}{item.status !== "active" ? ` · ${st.label}` : ""}</StatusBadge>
              </li>
            );
          })}
        </ul>
      ) : null}
    </CardShell>
  );
}
