"use client";

/**
 * The code task panel on a chat turn (R3 S7, plan §3.6): what a task did in
 * its sandbox, live from the run events (lib/agentic-v2/sandbox.js):
 *   steps   "Step 2 of 4 · Cleaning the data", done ones ticked
 *   code    folded, read-only (people never type into the sandbox)
 *   output  the newest OUTPUT_SHOW_CHARS characters, errors marked
 *   files   Open in Docs / Slides / Sheets / library, Download
 *   time and cost, and Stop while it runs.
 *
 * Performance: the controller already wakes the screen at most once a
 * frame while output streams; on top of that the output box renders a
 * deferred copy (React may skip a frame under load), only a capped tail,
 * and the code is rendered only once someone opens it. The panel is
 * memoised on the task object, which changes only when a sandbox event
 * arrives.
 *
 * Also here: LongTasksStrip, the "still running in this chat" line for long
 * tasks (they go on when the page is closed), with Stop.
 */

import { memo, useDeferredValue, useEffect, useRef, useState } from "react";
import { Check, ChevronDown, ChevronRight, CircleStop, Code2, Download, ExternalLink, FileText, Loader2, SquareTerminal } from "lucide-react";
import { useTranslation } from "react-i18next";
import { msg, tm } from "@/lib/i18n/msg";
import { formatCost } from "@/lib/agentic-v2/answer-meta";
import { useCreditsRate } from "@/lib/billing/usage-store";
import { fileKindLabel, fileOpenLink, formatDuration, isLiveTask, outputTail, ownValue, stepLine, stopReasonText } from "@/lib/agentic-v2/sandbox";
import { useCardActions } from "./cards/card-actions";
import { BUTTON, CARD_SURFACE } from "./cards/card-shell";

/** The English of taskPanel.stopFailed (tests compare against it). */
export const STOP_FAILED = "Couldn't stop it. Try again.";

const LANG = { python: "Python", py: "Python", bash: "Shell", sh: "Shell", node: "JavaScript", javascript: "JavaScript", js: "JavaScript" };
const CODE = msg("agents:taskPanel.code.lang", "Code");
const langName = (t, l) => ownValue(LANG, l) || tm(t, CODE);

/** Seconds since `startedAt`, ticking once a second while `live`. */
function useElapsed(startedAt, live) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!live) return undefined;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [live]);
  const start = startedAt ? Date.parse(startedAt) : NaN;
  return Number.isFinite(start) ? Math.max(0, (now - start) / 1000) : null;
}

function TimeAndCost({ task }) {
  const { t } = useTranslation("agents");
  const elapsed = useElapsed(task.startedAt, task.running);
  const rate = useCreditsRate();
  const seconds = task.running ? Math.max(task.wallSeconds, elapsed ?? 0) : task.wallSeconds;
  const parts = [];
  if (seconds > 0 || task.running) parts.push(<span key="t">{t("taskPanel.time", "Time {{time}}", { time: formatDuration(seconds) })}</span>);
  if (!task.running || task.costUsd > 0) parts.push(<span key="c">{t("taskPanel.cost", "Cost {{cost}}", { cost: formatCost(task.costUsd, rate) || formatCost(0, rate) })}</span>);
  if (!parts.length) return null;
  return (
    <p className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-xs tabular-nums text-muted" data-testid="task-usage">
      {parts}
    </p>
  );
}

function Steps({ steps, running }) {
  const { t } = useTranslation("agents");
  if (!steps.length) return null;
  const current = steps[steps.length - 1];
  return (
    <ol className="mt-3 flex flex-col gap-1" aria-label={t("taskPanel.steps", "Steps")} data-testid="task-steps">
      {steps.map((s) => {
        const active = running && s === current;
        const { heading, label } = stepLine(s);
        return (
          <li key={s.step} className="flex min-w-0 items-start gap-2 text-xs" aria-current={active ? "step" : undefined}>
            {active ? <Loader2 className="mt-0.5 h-3.5 w-3.5 shrink-0 animate-spin text-accent motion-reduce:animate-none" aria-hidden /> : <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-success" aria-hidden />}
            <span className="min-w-0 break-words text-ink">
              <span className="text-muted">{heading}</span>
              {label ? ` · ${label}` : ""}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

/** A folded section with a real button (keyboard and screen reader friendly); its body renders only when open. */
function Fold({ label, count, defaultOpen = false, testid, children }) {
  const [open, setOpen] = useState(defaultOpen);
  const Icon = open ? ChevronDown : ChevronRight;
  return (
    <div className="mt-3 min-w-0" data-testid={testid}>
      <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)} className={`${BUTTON.ghost} -ml-2`}>
        <Icon className="h-3.5 w-3.5" aria-hidden />
        {label}
        {count ? <span className="text-faint">({count})</span> : null}
      </button>
      {open ? <div className="mt-1 min-w-0">{children}</div> : null}
    </div>
  );
}

const PRE = "max-h-64 min-w-0 max-w-full overflow-auto whitespace-pre-wrap break-words rounded-xl border border-line bg-canvas px-3 py-2 font-mono text-[11px] leading-relaxed";

function CodeList({ execs }) {
  const { t } = useTranslation("agents");
  return (
    <ol className="flex flex-col gap-2" data-testid="task-code">
      {execs.map((e) => (
        <li key={e.n} className="min-w-0">
          <p className="mb-1 text-[11px] text-faint">
            {langName(t, e.lang)} · {t("taskPanel.code.run", "run {{n}}", { n: e.n })}
          </p>
          <pre className={`${PRE} text-ink`} aria-label={t("taskPanel.code.label", "Code, run {{n}} (read only)", { n: e.n })} tabIndex={0}>
            <code>{e.code || " "}</code>
          </pre>
        </li>
      ))}
    </ol>
  );
}

const OutputBox = memo(function OutputBox({ output }) {
  // A deferred copy: under a burst of output React may show an older one for a frame.
  const { t } = useTranslation("agents");
  const shown = useDeferredValue(output);
  const { chunks, hidden } = outputTail(shown);
  const boxRef = useRef(null);
  const stick = useRef(true);
  useEffect(() => {
    const el = boxRef.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [shown]);
  if (!chunks.length) return <p className="text-xs text-faint">{t("taskPanel.output.empty", "No output yet.")}</p>;
  return (
    <>
      {hidden > 0 ? <p className="mb-1 text-[11px] text-faint">{t("taskPanel.output.hidden", "Earlier output is hidden.")}</p> : null}
      <pre
        ref={boxRef}
        className={`${PRE} text-ink`}
        aria-label={t("taskPanel.output.label", "Output (read only)")}
        tabIndex={0}
        data-testid="task-output"
        onScroll={(e) => {
          const el = e.currentTarget;
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
        }}
      >
        {chunks.map((c, i) =>
          c.stream === "stderr" ? (
            <span key={i} className="text-danger" data-stream="stderr">
              {c.text}
            </span>
          ) : (
            <span key={i}>{c.text}</span>
          ),
        )}
      </pre>
    </>
  );
});

function Files({ files }) {
  const { t } = useTranslation("agents");
  if (!files.length) return null;
  return (
    <ul className="mt-3 flex flex-col gap-1.5" aria-label={t("taskPanel.files.label", "Files made")} data-testid="task-files">
      {files.map((f) => {
        const open = fileOpenLink(f);
        return (
          <li key={f.id} className="flex min-w-0 flex-wrap items-center gap-2 rounded-xl border border-line bg-canvas px-3 py-2" data-testid="task-file">
            <FileText className="h-4 w-4 shrink-0 text-muted" aria-hidden />
            <span className="min-w-0 flex-1 truncate text-sm text-ink" title={f.name}>
              {f.name}
              <span className="ml-1.5 text-xs text-faint">{fileKindLabel(f.kind)}</span>
            </span>
            <span className="flex flex-wrap gap-1.5">
              {open ? (
                <a href={open.href} className={BUTTON.secondary} aria-label={`${open.label}: ${f.name}`} data-testid="task-file-open">
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden /> {open.label}
                </a>
              ) : null}
              {f.url ? (
                <a href={f.url} download={f.name} rel="noopener" className={BUTTON.ghost} aria-label={t("taskPanel.files.downloadNamed", "Download {{name}}", { name: f.name })} data-testid="task-file-download">
                  <Download className="h-3.5 w-3.5" aria-hidden /> {t("taskPanel.files.download", "Download")}
                </a>
              ) : null}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

const LOOKUP_TTL_MS = 3_000;
const LIVE_TASK_POLL_MS = 15_000;

/**
 * (taskId) → the long task's status ("running", "done", …) or null, from the
 * chat's long-task list. Panels mounting together share one request (cached
 * for LOOKUP_TTL_MS), so a chat with many past tasks asks once, not per panel.
 */
export function longTaskLookup(api, threadId) {
  let cached = null; // {at, promise}
  return async (taskId) => {
    if (!cached || Date.now() - cached.at > LOOKUP_TTL_MS) {
      const promise = Promise.resolve()
        .then(() => api.longTasks(threadId))
        .then((list) => (Array.isArray(list) ? list : []));
      cached = { at: Date.now(), promise };
      promise.catch(() => {
        if (cached?.promise === promise) cached = null;
      });
    }
    const list = await cached.promise;
    const t = list.find((x) => x && x.id === taskId);
    return t ? t.status : null;
  };
}

/**
 * Whether the turn's long task still runs after the chat run that started
 * it ended (it goes on in the background). Asked from Studio, again every
 * LIVE_TASK_POLL_MS while it runs and the page is visible.
 */
function useLongTaskLive(taskId, ask) {
  const lookup = useCardActions().longTaskStatus;
  const [status, setStatus] = useState(null);
  const [tick, setTick] = useState(0);
  const active = Boolean(ask && taskId && typeof lookup === "function");
  useEffect(() => {
    if (!active) return undefined;
    let alive = true;
    lookup(taskId)
      .then((s) => alive && setStatus(s))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [active, lookup, taskId, tick]);
  const live = active && isLiveTask({ status });
  useEffect(() => {
    if (!live) return undefined;
    const t = setInterval(() => {
      if (typeof document === "undefined" || !document.hidden) setTick((n) => n + 1);
    }, LIVE_TASK_POLL_MS);
    return () => clearInterval(t);
  }, [live]);
  return live;
}

/**
 * Stop: the chat's run and the long task, each on its own (one failing never
 * keeps the other from stopping). `taskLive`: the long task still runs.
 */
function useStop(task, turnRunning, taskLive) {
  const { stopTask, stopRun } = useCardActions();
  const [state, setState] = useState("idle"); // idle | stopping | stopped | error
  const canStopTask = Boolean(task.taskId && taskLive && typeof stopTask === "function");
  const canStopRun = Boolean(turnRunning && typeof stopRun === "function");
  // A new run on the same turn (Continue, an approval) can be stopped again.
  const runStarts = useRef(task.execCount);
  useEffect(() => {
    if (task.execCount !== runStarts.current) {
      runStarts.current = task.execCount;
      setState((s) => (s === "stopped" ? "idle" : s));
    }
  }, [task.execCount]);
  async function stop() {
    setState("stopping");
    const jobs = [];
    if (canStopTask) jobs.push(Promise.resolve().then(() => stopTask(task.taskId)));
    if (canStopRun) jobs.push(Promise.resolve().then(() => stopRun()));
    const results = await Promise.allSettled(jobs);
    setState(results.some((r) => r.status === "rejected") ? "error" : "stopped");
  }
  return { canStopTask, canStopRun, stop, state };
}

export const TaskPanel = memo(function TaskPanel({ task, turnRunning }) {
  const { t } = useTranslation("agents");
  const runLive = Boolean(task?.running);
  // A long task goes on after its run ends: ask Studio whether it still runs.
  const taskLive = useLongTaskLive(task?.taskId, Boolean(task?.taskId) && !runLive && !turnRunning);
  const longLive = Boolean(task?.taskId) && (runLive || Boolean(turnRunning) || taskLive);
  const { canStopTask, canStopRun, stop, state } = useStop(task || {}, turnRunning, longLive);
  if (!task) return null;
  const stopped = state === "stopped";
  const live = (runLive || taskLive) && !stopped;
  const canStop = (runLive && (canStopRun || canStopTask)) || (taskLive && canStopTask);
  const title = stopped
    ? t("taskPanel.title.stopped", "Stopped")
    : live
      ? state === "stopping"
        ? t("taskPanel.stopping", "Stopping…")
        : t("taskPanel.title.working", "Working on it")
      : task.stop
        ? stopReasonText(task.stop.reason)
        : task.runEnded
          ? t("taskPanel.title.finished", "Finished")
          : t("taskPanel.title.working", "Working on it");
  return (
    <section className={`${CARD_SURFACE} px-4 py-3`} aria-label={t("taskPanel.label", "Code task")} data-testid="task-panel" data-task-state={live ? "running" : "ended"}>
      <div className="flex flex-wrap items-start gap-3">
        <SquareTerminal className="mt-0.5 h-4 w-4 shrink-0 text-accent" aria-hidden />
        <div className="min-w-0 flex-1">
          <p className="font-medium text-ink" role="status" aria-live="polite" data-testid="task-title">
            {title}
          </p>
          <TimeAndCost task={task} />
        </div>
        {live && canStop ? (
          <button type="button" onClick={stop} disabled={state === "stopping"} className={BUTTON.danger} aria-label={t("taskPanel.stopTask", "Stop this task")} data-testid="task-stop">
            {state === "stopping" ? <Loader2 className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" aria-hidden /> : <CircleStop className="h-3.5 w-3.5" aria-hidden />}
            {state === "stopping" ? t("taskPanel.stopping", "Stopping…") : t("taskPanel.stop", "Stop")}
          </button>
        ) : null}
      </div>
      {state === "error" ? (
        <p className="mt-2 text-xs text-danger" role="alert">
          {t("taskPanel.stopFailed", "Couldn't stop it. Try again.")}
        </p>
      ) : null}
      <Steps steps={task.steps} running={live} />
      <Files files={task.files} />
      {task.execs.length ? (
        <Fold label={<><Code2 className="h-3.5 w-3.5" aria-hidden /> {t("taskPanel.code.fold", "Code it ran")}</>} count={task.execCount > 1 ? task.execCount : null} testid="task-code-fold">
          <CodeList execs={task.execs} />
        </Fold>
      ) : null}
      {task.output.chunks.length || live ? (
        <Fold label={t("taskPanel.output.fold", "Output")} defaultOpen testid="task-output-fold">
          <OutputBox output={task.output} />
        </Fold>
      ) : null}
    </section>
  );
});

const POLL_MS = 15_000;

/**
 * Long tasks still running in this chat (synced chats), e.g. after a reload:
 * one line each with Stop. Polls only while one is live and the page is visible.
 */
export function LongTasksStrip({ threadId, api, running = false }) {
  const { t } = useTranslation("agents");
  const [tasks, setTasks] = useState([]);
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);
  const [tick, setTick] = useState(0);
  const live = tasks.filter(isLiveTask);
  const anyLive = live.length > 0;

  useEffect(() => {
    if (!threadId || !api?.longTasks) return undefined;
    let alive = true;
    api
      .longTasks(threadId)
      .then((list) => alive && setTasks(Array.isArray(list) ? list : []))
      .catch(() => alive && setTasks([]));
    return () => {
      alive = false;
    };
    // `running`: asked again when the chat's own answer ends (it may have started a task).
  }, [threadId, api, tick, running]);

  useEffect(() => {
    if (!anyLive) return undefined;
    const timer = setInterval(() => {
      if (typeof document === "undefined" || !document.hidden) setTick((n) => n + 1);
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [anyLive]);

  // While the chat is answering, its own panel on the turn shows the task.
  const shown = running ? [] : live;
  if (!shown.length) return null;

  async function stop(id) {
    setBusy(id);
    setError(null);
    try {
      await api.stopLongTask(id);
      setTasks((list) => list.map((x) => (x.id === id ? { ...x, status: "stopped" } : x)));
    } catch {
      setError(t("taskPanel.stopFailed", "Couldn't stop it. Try again."));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-1.5 px-4" data-testid="long-tasks">
      {shown.map((task) => (
        <div key={task.id} className={`${CARD_SURFACE} flex flex-wrap items-center gap-2 px-3 py-2`} role="status" aria-label={t("taskPanel.long.label", "Task running in this chat")}>
          <Loader2 className="h-4 w-4 shrink-0 animate-spin text-accent motion-reduce:animate-none" aria-hidden />
          <span className="min-w-0 flex-1 text-xs text-ink">
            {task.status === "queued" ? t("taskPanel.long.queued", "A task is waiting to start") : task.status === "waiting_approval" ? t("taskPanel.long.waiting", "A task is waiting for you") : t("taskPanel.long.running", "A task is running")}
            {task.steps.length ? <span className="text-muted"> · {t("taskPanel.long.steps", { count: task.steps.length, defaultValue_one: "{{count}} step", defaultValue_other: "{{count}} steps" })}</span> : null}
          </span>
          <button type="button" onClick={() => stop(task.id)} disabled={busy === task.id} className={BUTTON.danger} aria-label={t("taskPanel.stopTask", "Stop this task")} data-testid="long-task-stop">
            <CircleStop className="h-3.5 w-3.5" aria-hidden /> {busy === task.id ? t("taskPanel.stopping", "Stopping…") : t("taskPanel.stop", "Stop")}
          </button>
        </div>
      ))}
      {error ? (
        <p className="text-xs text-danger" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
