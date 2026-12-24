"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSelector } from "react-redux";
import { useTranslation } from "react-i18next";
import { msg, tm } from "@/lib/i18n/msg";
import { openLoginModal } from "@/lib/auth/login-modal";
import { useUserPlan } from "@/lib/chat/plan-store";
import { useIsClient } from "@/lib/use-is-client";
import { useFollowBottom } from "@/lib/ui/use-follow-bottom";
import { useReportGeneration } from "@/lib/generation/active-generations";
import { toolGenerationKind } from "@/lib/tools-hub/client/generation-kind";
import { GATE_KINDS } from "@/lib/tools-hub/client/errors";
import { proGate } from "@/lib/tools-hub/client/plan-gate";
import { withMaskFiles } from "@/lib/tools-hub/client/mask";
import { hasPrompt } from "@/lib/tools-hub/client/history";
import { clearInputs, saveInputs } from "@/lib/tools-hub/client/persist";
import { hasOutput, videoJobFailed } from "@/lib/tools-hub/client/run-state";
import { clearRunMarker, getToolRunSubmitted, isToolRunSaved, isToolRunning, markToolRunSaved, readRunMarker, resumeToolJob } from "@/lib/tools-hub/client/run-registry";
import { FailedVideoNote } from "@/components/chat/failed-video-note";
import { useDeps } from "./deps";
import { useToolRun } from "./use-tool-run";
import { FormFields } from "./form/form-fields";
import { useToolForm } from "./form/use-tool-form";
import { fieldDomId } from "./form/field";
import { RunButton } from "./form/run-controls";
import { BelowRow } from "./parts/below-row";
import { ContinueInChat } from "./parts/continue-in-chat";
import { HistoryBanner, HistoryButton, HistoryList, restoredMessage, uploadReminder } from "./parts/history-panel";
import { saveToolRunAway, useToolHistory } from "./parts/use-tool-history";
import { ResultFooterProvider } from "./parts/result-bar";
import { RunGate } from "./parts/gate";
import { OctoLoader } from "./parts/octo-loader";
import { EmptyResult, ErrorBanner, GoneMedia, WorkingLine } from "./parts/result-bits";
import { useToast } from "./parts/toast";
import { FILES_DROPPED, usePendingRun } from "./parts/use-pending-run";

const defaultFields = (tool) => tool.inputs;
/** A run older than this is not picked up after a reload (a job's own polling gives up at 20 min). */
const RELOAD_RESUME_MS = 30 * 60_000;
const RELOAD_STOPPED = msg("tools:workspace.reloadStopped", "This generation stopped when the page reloaded. Your prompt and settings are back in the form, so you can run it again.");
/** The English, for the tests that pin it. */
export const RELOAD_STOPPED_MESSAGE = RELOAD_STOPPED.defaultValue;
const noExtraErrors = () => ({});
const neverLocal = () => false;

/**
 * The form + result layout every engine shares: fields and examples, Run,
 * the Octo loader, the error banner and the sign-in / upgrade / credits gates.
 * `fieldsFor(tool)`, `renderOutput(ctx)`, `checkInputs(tool, values)` (extra
 * {fieldId: message} errors) and `runsLocally(tool, values)` (true: the
 * result is made in the browser, no request) must be stable (module level).
 */
/** The wide layout's two form columns: picture-tile fields go right, the rest left. */
const isTiles = (f) => f.display === "tiles";
const notTiles = (f) => !isTiles(f);

export function WorkspaceShell({ tool, saved, fieldsFor = defaultFields, runLabel: ownLabel, renderOutput, emptyText, checkInputs = noExtraErrors, runsLocally = neverLocal }) {
  const { t } = useTranslation("tools");
  const runLabel = tool.run_label ?? ownLabel ?? t("tools:workspace.run.generate", "Generate");
  const wide = tool.layout === "wide";
  const deps = useDeps();
  const authToken = useSelector((s) => s.auth?.authToken);
  const mounted = useIsClient();
  const signedIn = mounted && Boolean(authToken);
  const userId = useSelector((s) => s.auth?.userInfo?.id ?? null);
  const plan = useUserPlan();
  const { upgradeFirst, waitForPlan } = proGate({ tool, plan, authToken });

  const { state: run, start, openGate, closeGate, dismissError } = useToolRun(tool.slug, deps);
  const form = useToolForm(tool, saved, { fieldsFor, onEdit: dismissError });
  /* Fields an empty form is refused on (checkInputs): the label drops "(optional)" there. */
  const needed = useMemo(() => Object.keys(checkInputs(tool, {}, (_key, fallback) => fallback) ?? {}), [tool, checkInputs]);
  const { fields, values } = form;
  const [submittedHere, setSubmitted] = useState(null);
  // Back on the page while (or after) the run went on without it: what was asked comes from the run store.
  const submitted = submittedHere ?? (run.phase === "idle" ? null : getToolRunSubmitted(tool.slug));
  const kind = toolGenerationKind(tool.config?.engine);
  // A streamed run a reload cut off: said once, with the prompt back in the form.
  const [interrupted, setInterrupted] = useState(false);
  const savedRun = useRef(null);
  const [gateToken, setGateToken] = useState(null);
  const [toastNode, toast] = useToast();
  const formRef = useRef(null);
  const outRef = useRef(null);
  const historyButton = useRef(null);
  // Recent history (this browser only): the list takes the form card's place, a saved run the result card's.
  const history = useToolHistory({ tool, signedIn, userId, outRef });
  const viewing = history.viewing;
  const [preparing, setPreparing] = useState(false);
  const submitting = useRef(false);
  const running = preparing || run.phase === "running";
  // A guest's Generate, kept through the sign-in and run once signed in (parts/use-pending-run.js).
  const pendingRun = usePendingRun({
    slug: tool.slug,
    mounted,
    signedIn,
    busy: running || (signedIn && waitForPlan),
    formRef,
    fillUploads: form.fillUploads,
    onFilesDropped: () => toast(tm(t, FILES_DROPPED)),
  });
  // Follow the stream to the bottom of the result box, as the chat does (lib/ui/use-follow-bottom.js).
  useFollowBottom(outRef, { running });
  // The leave warning (components/generation/leave-warning.jsx) names what is generating. The run
  // itself is reported by the run store (it goes on when the page is left); the page reports only
  // the moment before it starts (masks being prepared). Navigation is free: nothing here is lost by it.
  useReportGeneration(preparing, kind);
  // After a reload: a video / audio job keeps running on the server, so pick it up again (no new job,
  // no new charge); a streamed run was cut off by the reload — say so, with the prompt back in the form.
  const reloadChecked = useRef(false);
  useEffect(() => {
    if (!signedIn || reloadChecked.current) return;
    reloadChecked.current = true;
    const marker = readRunMarker(tool.slug);
    if (!marker || isToolRunning(tool.slug)) return;
    const fresh = Date.now() - (Number(marker.at) || 0) < RELOAD_RESUME_MS;
    const saveWhenAway = (o) => saveToolRunAway({ ...o, userId, slug: tool.slug, toolName: tool.name });
    if (fresh && marker.job?.id && resumeToolJob(tool.slug, { job: marker.job, submitted: marker.values ?? {}, fields, kind, fetch: deps.fetch, sleep: deps.sleep, saveWhenAway })) return;
    clearRunMarker(tool.slug);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- a one-time read of what the reload left
    if (fresh) setInterrupted(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the signed-in page first mounts
  }, [signedIn]);
  // Continue in chat sits in the output's one-row ResultBar; `bars` counts the bars that took it,
  // and with none the shell shows it on its own (parts/result-bar.jsx).
  const [bars, setBars] = useState(0);
  const claimFooter = useCallback(() => {
    setBars((n) => n + 1);
    return () => setBars((n) => n - 1);
  }, []);

  // Save each finished run once (a video lands here when its job completes).
  useEffect(() => {
    if (run.phase !== "done" || !signedIn || savedRun.current === run || !hasOutput(run)) return;
    savedRun.current = run;
    // Saved already — by the run store while no page was open, or by this page before it was left.
    if (isToolRunSaved(tool.slug)) return;
    markToolRunSaved(tool.slug, run);
    history.save({ values: submitted ?? values, run, fields });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only a new finished run should save
  }, [run.phase, run]);

  const historyOpen = history.listOpen;
  const canUsePrompt = hasPrompt(fields);
  const uploadNote = uploadReminder(fields, t);
  const closeList = () => {
    history.closeList();
    requestAnimationFrame(() => historyButton.current?.focus({ preventScroll: true }));
  };
  // "Use this prompt": the run's prompt and settings go back in the form (uploads stay as they are).
  const applyPrompt = (entry) => {
    form.restore(entry.values);
    history.closeList();
    toast(restoredMessage(fields, values, t));
    if (form.main) requestAnimationFrame(() => document.getElementById(fieldDomId(tool.slug, form.main.id))?.focus());
  };

  const gate = (kind) => {
    saveInputs(tool.slug, values);
    setGateToken(authToken ?? null);
    openGate(kind);
    if (kind === "sign_in") openLoginModal();
  };

  async function submit(e) {
    e.preventDefault();
    if (running || submitting.current) return;
    if (!form.validate(checkInputs(tool, values, t))) return;
    if (runsLocally(tool, values)) {
      outRef.current?.focus({ preventScroll: true });
      return;
    }
    if (!signedIn) {
      pendingRun.park(fields, values);
      gate("sign_in");
      return;
    }
    if (upgradeFirst) {
      gate("upgrade");
      return;
    }
    submitting.current = true;
    history.closeViewing();
    setPreparing(true);
    try {
      const prepared = await withMaskFiles(fields, values);
      setSubmitted(values);
      setInterrupted(false);
      const pending = start({ fields, values: prepared, submitted: values, kind, saveWhenAway: (o) => saveToolRunAway({ ...o, userId, slug: tool.slug, toolName: tool.name }) });
      setPreparing(false);
      /* The result card sits below the form (phones, and the wide layout everywhere): bring it into view. */
      if (wide || window.matchMedia?.("(max-width: 759px)").matches) {
        outRef.current?.scrollIntoView?.({ block: "start", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
      }
      const outcome = await pending;
      if (outcome.status === "ok") {
        clearInputs(tool.slug);
        outRef.current?.focus({ preventScroll: true });
      } else if (outcome.status === "failed" && GATE_KINDS.has(outcome.failure.kind)) {
        gate(outcome.failure.kind);
      }
    } finally {
      submitting.current = false;
      setPreparing(false);
    }
  }

  // A saved run shows once its stored media is loaded (a moment); its kept upload picture stands in for the file.
  const shown = history.shown;
  const shownRun = viewing ? (shown?.run ?? null) : run;
  const shownValues = viewing ? { ...viewing.values, ...shown?.uploads } : values;
  const shownSubmitted = viewing ? shownValues : submitted;
  const output = shownRun
    ? renderOutput({
        run: shownRun,
        tool,
        values: shownValues,
        submitted: shownSubmitted,
        toast,
      })
    : null;
  const continueNode = shownRun?.phase === "done" ? <ContinueInChat run={shownRun} tool={tool} submitted={shownSubmitted} toast={toast} /> : null;
  const showEmpty = !viewing && !running && !hasOutput(run) && run.phase !== "error" && !runsLocally(tool, values);
  const signedInSinceGate = signedIn && authToken !== gateToken;

  return (
    <>
      <div className={wide ? "ws-cols ws-cols-wide" : "ws-cols"}>
        <form
          ref={formRef}
          className={`ws-card ws-pad ws-form${wide ? " ws-form-wide" : ""}${historyOpen ? " ws-form-hist" : ""}`}
          onSubmit={submit}
          noValidate
          aria-label={t("tools:workspace.inputsAria", "{{name}} inputs", { name: tool.name })}
          onKeyDown={(e) => {
            if (!historyOpen && (e.metaKey || e.ctrlKey) && e.key === "Enter") {
              e.preventDefault();
              formRef.current?.requestSubmit();
            }
          }}
        >
          {historyOpen ? (
            <div className="ws-hist-pane">
              <HistoryList
                entries={history.entries}
                activeId={viewing?.id}
                now={history.now}
                undo={history.undo}
                onBack={closeList}
                onSelect={history.select}
                onRemove={history.remove}
                onUndo={history.undoRemove}
                onClear={history.clear}
              />
            </div>
          ) : signedIn ? (
            <HistoryButton count={history.entries.length} onOpen={history.openList} buttonRef={historyButton} />
          ) : null}
          {wide ? (
            <>
              {/* Wide layout: the picture tiles on the left, everything else (and the run button) on the right. */}
              <div className="ws-wide-side">
                <FormFields form={form} slug={tool.slug} toast={toast} examples={tool.examples} tags={tool.exampleTags} disabled={running} needed={needed} only={isTiles} />
              </div>
              <div className="ws-wide-main">
                <FormFields form={form} slug={tool.slug} toast={toast} examples={tool.examples} tags={tool.exampleTags} disabled={running} needed={needed} only={notTiles} />
                <RunGate gate={run.gate} signedIn={signedInSinceGate} toolName={tool.name} runLabel={runLabel} onClose={closeGate} />
                <RunButton label={runLabel} running={running} hydrated={mounted} blocked={form.tooLong} />
              </div>
            </>
          ) : (
            <>
              <FormFields form={form} slug={tool.slug} toast={toast} examples={tool.examples} tags={tool.exampleTags} disabled={running} needed={needed} />
              <RunGate gate={run.gate} signedIn={signedInSinceGate} toolName={tool.name} runLabel={runLabel} onClose={closeGate} />
              <RunButton label={runLabel} running={running} hydrated={mounted} blocked={form.tooLong} />
            </>
          )}
        </form>
        <section ref={outRef} className="ws-card ws-out" tabIndex={-1} aria-label={t("tools:workspace.resultAria", "Result")} aria-live="polite" aria-busy={running}>
          {viewing ? <HistoryBanner entry={viewing} now={history.now} canUsePrompt={canUsePrompt} uploadNote={uploadNote} onUsePrompt={() => applyPrompt(viewing)} onClose={history.closeViewing} /> : null}
          {shown?.missing ? (
            <GoneMedia>
              {shown.missing > 1 ? t("tools:workspace.filesGone", "{{n}} files from this run are no longer available.", { n: shown.missing }) : t("tools:workspace.fileGone", "A file from this run is no longer available.")}
            </GoneMedia>
          ) : null}
          {running && !hasOutput(run) ? <OctoLoader messages={tool.loader} progress={run.progress} /> : null}
          {running && hasOutput(run) ? <WorkingLine progress={run.progress} /> : null}
          {showEmpty ? <EmptyResult text={emptyText} /> : null}
          <ResultFooterProvider value={{ continueNode, claim: claimFooter }}>{output}</ResultFooterProvider>
          <ErrorBanner message={!viewing && run.phase === "error" ? run.error?.message : null} />
          {!viewing && interrupted && run.phase === "idle" ? (
            <GoneMedia>{tm(t, RELOAD_STOPPED)}</GoneMedia>
          ) : null}
          {!viewing && videoJobFailed(run) ? <FailedVideoNote billedAtCreate className="ws-note mt-2.5" /> : null}
          {continueNode && bars === 0 ? <div className="ws-bar">{continueNode}</div> : null}
        </section>
        {toastNode}
      </div>
      <BelowRow />
    </>
  );
}
