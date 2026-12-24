"use client";

/**
 * The reminder / task editor (Phase 5, plan §3.5) — one form for the
 * Scheduled panel and the schedule card's "Edit time": title, the prompt
 * (tasks), repeat, the time/day pickers that repeat needs, time zone
 * (the browser's by default) and in-app or email. Field errors come from
 * validateDraft (lib/agentic-v2/scheduled.js) and show under the field;
 * Studio still has the last word (its error shows above Save).
 */

import { useMemo, useState } from "react";
import { Loader2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { msg, tm } from "@/lib/i18n/msg";
import { DAY_LABELS, KIND_LABELS, REPEAT_LABELS, SCHEDULE_TYPES, WEEK_DAYS, draftFrom, timezoneOptions, validateDraft } from "@/lib/agentic-v2/scheduled";
import { Modal, btn, btnPrimary, input } from "./modal";
import { friendlyError } from "@/lib/agentic-v2/friendly-error";

const NOTIFY_OPTIONS = [
  ["in_app", msg("agents:scheduleEditor.notify.inApp", "Notification here")],
  ["email", msg("agents:scheduleEditor.notify.email", "Email too")],
];

function Field({ label, error, children, htmlFor }) {
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={htmlFor} className="text-xs font-medium text-muted">
        {label}
      </label>
      {children}
      {error ? (
        <p className="text-xs text-danger" role="alert" data-testid={`error-${htmlFor}`}>
          {error}
        </p>
      ) : null}
    </div>
  );
}

/**
 * @param {object} props
 * @param {object|null} props.task       the task to edit, or null for a new one
 * @param {"reminder"|"run"} [props.kind] a new item's kind
 * @param {boolean} [props.timeOnly]     the card's "Edit time": only the when fields
 * @param {(value:object) => Promise<void>} props.onSave  value = the Studio body
 * @param {() => void} props.onCancel
 * @param {Date} [props.now]
 */
export function ScheduleEditor({ task, kind, timeOnly = false, onSave, onCancel, now }) {
  const { t } = useTranslation("agents");
  const [draft, setDraft] = useState(() => draftFrom(task, { now: now || new Date(), kind }));
  const [errors, setErrors] = useState({});
  const [saveError, setSaveError] = useState(null);
  const [busy, setBusy] = useState(false);
  const zones = useMemo(() => timezoneOptions(draft.timezone), [draft.timezone]);
  const isNew = !task;
  const set = (k) => (e) => setDraft((d) => ({ ...d, [k]: e?.target ? e.target.value : e }));

  async function submit(e) {
    e.preventDefault();
    const { errors: errs, value } = validateDraft(draft, { now: new Date() });
    setErrors(errs);
    if (!value) return;
    setBusy(true);
    setSaveError(null);
    try {
      const body = timeOnly ? { schedule: value.schedule, timezone: value.timezone } : isNew ? value : (({ kind: _k, ...rest }) => rest)(value);
      await onSave(body);
    } catch (err) {
      setSaveError(friendlyError(err, t("scheduleEditor.errors.save", "Could not save it. Try again.")));
    } finally {
      setBusy(false);
    }
  }

  const repeats = SCHEDULE_TYPES.filter((type) => type !== "interval" || draft.kind === "run");
  const toggleDay = (d) => setDraft((cur) => ({ ...cur, days: cur.days.includes(d) ? cur.days.filter((x) => x !== d) : [...cur.days, d] }));

  return (
    <form onSubmit={submit} className="flex flex-col gap-3" data-testid="schedule-editor" noValidate>
      {isNew ? (
        <div className="flex gap-1" role="radiogroup" aria-label={t("scheduleEditor.kind.aria", "What to schedule")}>
          {["reminder", "run"].map((k) => (
            <button
              key={k}
              type="button"
              role="radio"
              aria-checked={draft.kind === k}
              onClick={() => setDraft((d) => ({ ...d, kind: k, repeat: k === "reminder" && d.repeat === "interval" ? "daily" : d.repeat }))}
              className={`rounded-lg px-2.5 py-1 text-xs ${draft.kind === k ? "bg-selected text-ink" : "text-muted hover:text-ink"}`}
              data-testid={`editor-kind-${k}`}
            >
              {KIND_LABELS[k]}
            </button>
          ))}
        </div>
      ) : null}

      {!timeOnly ? (
        <Field label={t("scheduleEditor.title.label", "Title")} error={errors.title} htmlFor="sched-title">
          <input id="sched-title" className={input} value={draft.title} onChange={set("title")} maxLength={160} placeholder={draft.kind === "run" ? t("scheduleEditor.title.placeholderRun", "Morning AI news") : t("scheduleEditor.title.placeholderReminder", "Call mum")} />
        </Field>
      ) : null}

      {!timeOnly && draft.kind === "run" ? (
        <Field label={t("scheduleEditor.prompt.label", "What should it do?")} error={errors.prompt} htmlFor="sched-prompt">
          <textarea id="sched-prompt" className={`${input} min-h-[5rem]`} value={draft.prompt} onChange={set("prompt")} maxLength={2200} placeholder={t("scheduleEditor.prompt.placeholder", "Give me the top AI news in five bullet points.")} />
        </Field>
      ) : null}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label={t("scheduleEditor.repeat", "Repeat")} error={errors.repeat} htmlFor="sched-repeat">
          <select id="sched-repeat" className={input} value={draft.repeat} onChange={set("repeat")}>
            {repeats.map((type) => (
              <option key={type} value={type}>
                {REPEAT_LABELS[type]}
              </option>
            ))}
          </select>
        </Field>

        {draft.repeat === "once" ? (
          <Field label={t("scheduleEditor.date", "Date")} error={errors.date} htmlFor="sched-date">
            <input id="sched-date" type="date" className={input} value={draft.date} onChange={set("date")} />
          </Field>
        ) : null}
        {draft.repeat === "monthly" ? (
          <Field label={t("scheduleEditor.dayOfMonth", "Day of the month")} error={errors.day} htmlFor="sched-day">
            <select id="sched-day" className={input} value={draft.day} onChange={(e) => setDraft((d) => ({ ...d, day: Number(e.target.value) }))}>
              {Array.from({ length: 28 }, (_, i) => i + 1).map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </Field>
        ) : null}
        {draft.repeat === "interval" ? (
          <Field label={t("scheduleEditor.everyHours", "Every (hours)")} error={errors.hours} htmlFor="sched-hours">
            <input id="sched-hours" type="number" min={1} max={24} step={1} className={input} value={draft.hours} onChange={(e) => setDraft((d) => ({ ...d, hours: Number(e.target.value) }))} />
          </Field>
        ) : (
          <Field label={t("scheduleEditor.time", "Time")} error={errors.time} htmlFor="sched-time">
            <input id="sched-time" type="time" className={input} value={draft.time} onChange={set("time")} />
          </Field>
        )}
      </div>

      {draft.repeat === "weekly" ? (
        <Field label={t("scheduleEditor.days", "Days")} error={errors.days} htmlFor="sched-days">
          <div id="sched-days" className="flex flex-wrap gap-1" role="group" aria-label={t("scheduleEditor.days", "Days")}>
            {WEEK_DAYS.map((d) => (
              <button key={d} type="button" aria-pressed={draft.days.includes(d)} onClick={() => toggleDay(d)} className={`rounded-lg border px-2 py-1 text-xs ${draft.days.includes(d) ? "border-accent bg-accent/15 text-ink" : "border-line text-muted hover:text-ink"}`} data-testid={`day-${d}`}>
                {DAY_LABELS[d]}
              </button>
            ))}
          </div>
        </Field>
      ) : null}

      <Field label={t("scheduleEditor.timezone", "Time zone")} error={errors.timezone} htmlFor="sched-tz">
        <select id="sched-tz" className={input} value={draft.timezone} onChange={set("timezone")}>
          {zones.map((z) => (
            <option key={z} value={z}>
              {z.replace(/_/g, " ")}
            </option>
          ))}
        </select>
      </Field>

      {!timeOnly ? (
        <fieldset className="flex flex-col gap-1">
          <legend className="text-xs font-medium text-muted">{t("scheduleEditor.notify.legend", "Tell me by")}</legend>
          <div className="flex gap-3 text-sm text-ink">
            {NOTIFY_OPTIONS.map(([v, label]) => (
              <label key={v} className="inline-flex items-center gap-1.5">
                <input type="radio" name="sched-notify" value={v} checked={draft.notify === v} onChange={() => setDraft((d) => ({ ...d, notify: v }))} data-testid={`notify-${v}`} />
                {tm(t, label)}
              </label>
            ))}
          </div>
        </fieldset>
      ) : null}

      {saveError ? (
        <p role="alert" className="text-xs text-danger" data-testid="editor-save-error">
          {saveError}
        </p>
      ) : null}
      <div className="flex justify-end gap-2">
        <button type="button" className={btn} onClick={onCancel} disabled={busy}>
          {t("common:actions.cancel", "Cancel")}
        </button>
        <button type="submit" className={btnPrimary} disabled={busy} data-testid="editor-save">
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" aria-hidden /> : null}
          {isNew ? t("common:actions.save", "Save") : t("scheduleEditor.saveChanges", "Save changes")}
        </button>
      </div>
    </form>
  );
}

export function ScheduleEditorModal({ task, kind, timeOnly, onSave, onClose }) {
  const { t } = useTranslation("agents");
  const title = timeOnly
    ? t("scheduleEditor.modal.changeTime", "Change the time")
    : task
      ? task.kind === "run"
        ? t("scheduleEditor.modal.editTask", "Edit task")
        : t("scheduleEditor.modal.editReminder", "Edit reminder")
      : t("scheduleEditor.modal.new", "New reminder or task");
  return (
    <Modal title={title} onClose={onClose} testId="schedule-editor-modal">
      <ScheduleEditor task={task} kind={kind} timeOnly={timeOnly} onSave={onSave} onCancel={onClose} />
    </Modal>
  );
}
