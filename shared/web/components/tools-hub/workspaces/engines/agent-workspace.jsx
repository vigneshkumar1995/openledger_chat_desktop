"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useSelector } from "react-redux";
import { useTranslation } from "react-i18next";
import { msg, tm } from "@/lib/i18n/msg";
import { openLoginModal } from "@/lib/auth/login-modal";
import { useUserPlan } from "@/lib/chat/plan-store";
import { useReportGeneration } from "@/lib/generation/active-generations";
import { agentTurnFinished, agentTurnView, clearAgentMarker, getAgentSession, isAgentTurnSaved, markAgentTurnSaved, openAgentPage, readAgentMarker, setAgentSession } from "@/lib/tools-hub/client/agent-sessions";
import { useIsClient } from "@/lib/use-is-client";
import { createRunClient } from "@/lib/agentic-v2/run-client";
import { assistantView, createThreadController } from "@/lib/agentic-v2/thread-controller";
import { createStudioRepository } from "@/lib/agentic-v2/thread-repository";
import { AgentUploadError, agentFailure, agentMessage, messageField, uploadAgentInputs, withToolSlug } from "@/lib/tools-hub/client/agent";
import { GATE_KINDS } from "@/lib/tools-hub/client/errors";
import { proGate } from "@/lib/tools-hub/client/plan-gate";
import { hasPrompt } from "@/lib/tools-hub/client/history";
import { clearInputs, saveInputs } from "@/lib/tools-hub/client/persist";
import { useDeps } from "../deps";
import { FormFields } from "../form/form-fields";
import { useToolForm } from "../form/use-tool-form";
import { fieldDomId } from "../form/field";
import { RunButton } from "../form/run-controls";
import { BelowRow } from "../parts/below-row";
import { AgentOutput, StopButton } from "../outputs/agent-output";
import { AgentHistoryView } from "../outputs/agent-history";
import { HistoryBanner, HistoryButton, HistoryList, restoredMessage, uploadReminder } from "../parts/history-panel";
import { saveToolRunAway, useToolHistory } from "../parts/use-tool-history";
import { RunGate } from "../parts/gate";
import { objectUrl } from "../parts/object-url";
import { OctoLoader } from "../parts/octo-loader";
import { EmptyResult, ErrorBanner } from "../parts/result-bits";
import { useToast } from "../parts/toast";
import { FILES_DROPPED, usePendingRun } from "../parts/use-pending-run";

const NO_STATE = { turns: [] };
const noSubscribe = () => () => {};
const noSnapshot = () => NO_STATE;

const STAGE_MESSAGES = Object.freeze({ uploading: msg("tools:agent.stage.uploading", "Uploading your file"), reading: msg("tools:agent.stage.reading", "Reading your file") });
/** The answer's text kept with a history entry, shown if its thread cannot be loaded again. */
const MAX_SAVED_TEXT = 20_000;
const NO_OUTPUTS = Object.freeze({ sources: [], images: [], audios: [], files: [], media: null });

/** The chat's client and repository; tests inject their own through deps.agent. */
const defaultKit = (deps) => ({ client: deps.agent?.client ?? createRunClient(), repo: deps.agent?.repo ?? createStudioRepository() });

/** A thread a reload left running is picked up only this soon after it started. */
const RELOAD_RESUME_MS = 30 * 60_000;

/** What a finished run keeps in History: what was asked, the answer's text, and its thread. */
const savedEntry = ({ asked, fields, state, view }) => ({ values: asked, run: { ...NO_OUTPUTS, texts: [String(view.text ?? "").slice(0, MAX_SAVED_TEXT)] }, fields, kind: "agent", threadId: state.threadId });

/**
 * `agent` tools: the form becomes one Agentic Chat run (synced, the tool's
 * preset), streamed here with the chat's own controller, reducer and cards,
 * then "Continue in chat" opens that thread.
 */
export function AgentWorkspace({ tool, saved }) {
  const { t } = useTranslation("tools");
  const deps = useDeps();
  const authToken = useSelector((s) => s.auth?.authToken);
  const mounted = useIsClient();
  const signedIn = mounted && Boolean(authToken);
  const userId = useSelector((s) => s.auth?.userInfo?.id ?? null);
  const plan = useUserPlan();
  const { upgradeFirst, waitForPlan } = proGate({ tool, plan, authToken });
  const form = useToolForm(tool, saved, { mainField: messageField });
  const [toastNode, toast] = useToast();
  const [gate, setGate] = useState(null);
  const [gateToken, setGateToken] = useState(null);
  const [notice, setNotice] = useState(null);
  const [stage, setStage] = useState(null);
  // Back on the page while (or after) its run went on without it: the store kept the controller (lib/tools-hub/client/agent-sessions.js).
  const [session, setSession] = useState(() => {
    const kept = getAgentSession(tool.slug);
    return kept ? { controller: kept.controller, client: kept.client } : null;
  });
  const live = useRef(session?.controller ?? null);
  const outRef = useRef(null);
  const formRef = useRef(null);
  const historyButton = useRef(null);
  const asked = useRef(getAgentSession(tool.slug)?.asked ?? null);
  const savedTurn = useRef(null);
  // Recent history, as on every other tool: each finished run is kept with its Agentic Chat thread.
  const history = useToolHistory({ tool, signedIn, userId, outRef });
  const viewing = history.viewing;
  const makeKit = useCallback(() => defaultKit(deps), [deps]);

  // ⚠️ THE CONTROLLER IS NOT DISPOSED ON UNMOUNT ANY MORE. It belongs to the store for the tab, so the run's
  // stream keeps arriving while the person is elsewhere; the store reports it and saves it if it ends then.
  // While this page is open, the page saves (openAgentPage tells the store so).
  useEffect(() => openAgentPage(tool.slug), [tool.slug]);

  const controller = session?.controller ?? null;
  const state = useSyncExternalStore(controller ? controller.subscribe : noSubscribe, controller ? controller.getSnapshot : noSnapshot, noSnapshot);
  const { turn, view } = agentTurnView(state);
  const running = Boolean(stage) || Boolean(view?.running);
  const waiting = running && !view?.text && !view?.timeline?.length && !view?.cards?.length;
  // The leave warning (components/generation/leave-warning.jsx) names what is generating. The run is
  // reported by the session store (it goes on when the page is left); the page reports only the steps
  // before it exists (uploading, starting). Navigation is free: nothing is lost by leaving.
  useReportGeneration(Boolean(stage), "text");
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

  // Keep each finished run once: what was asked, the answer's text, and its thread.
  const finished = agentTurnFinished(state, view);
  useEffect(() => {
    if (!finished || !turn || savedTurn.current === turn.id) return;
    savedTurn.current = turn.id;
    // Saved already — by the store while no page was open.
    if (isAgentTurnSaved(tool.slug, turn.id)) return;
    markAgentTurnSaved(tool.slug, turn.id);
    history.save(savedEntry({ asked: asked.current ?? form.values, fields: form.fields, state, view }));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only a newly finished turn saves
  }, [finished, turn?.id]);

  const historyOpen = history.listOpen;
  const closeList = () => {
    history.closeList();
    requestAnimationFrame(() => historyButton.current?.focus({ preventScroll: true }));
  };
  const applyPrompt = (entry) => {
    form.restore(entry.values);
    history.closeList();
    toast(restoredMessage(form.fields, form.values, t));
    if (form.main) requestAnimationFrame(() => document.getElementById(fieldDomId(tool.slug, form.main.id))?.focus());
  };

  // The store's save for a run that finishes while no page is open — the same entry the page writes.
  const fieldsNow = form.fields;
  const saveAway = (doneState, doneView) =>
    saveToolRunAway({ userId, slug: tool.slug, toolName: tool.name, ...savedEntry({ asked: asked.current ?? {}, fields: fieldsNow, state: doneState, view: doneView }) });

  // After a reload: the run is at the server, so load its thread and pick the live run up again.
  const reloadChecked = useRef(false);
  useEffect(() => {
    if (!signedIn || reloadChecked.current || getAgentSession(tool.slug)) return;
    reloadChecked.current = true;
    const marker = readAgentMarker(tool.slug);
    if (!marker?.threadId) return;
    clearAgentMarker(tool.slug);
    if (Date.now() - (Number(marker.at) || 0) >= RELOAD_RESUME_MS) return;
    const { client, repo } = defaultKit(deps);
    const next = createThreadController({ client: withToolSlug(client, tool.slug), repo, mode: "synced" });
    asked.current = marker.values ?? null;
    live.current = next;
    setAgentSession(tool.slug, { controller: next, client, asked: marker.values ?? null, saveWhenAway: saveAway });
    // eslint-disable-next-line react-hooks/set-state-in-effect -- a one-time pick-up of what the reload left
    setSession({ controller: next, client });
    next.load(marker.threadId).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the signed-in page first mounts
  }, [signedIn]);

  const openGate = (kind) => {
    saveInputs(tool.slug, form.values);
    setGateToken(authToken ?? null);
    setGate(kind);
    if (kind === "sign_in") openLoginModal();
  };

  async function submit(e) {
    e.preventDefault();
    if (running || !form.validate()) return;
    if (!signedIn) {
      pendingRun.park(form.fields, form.values);
      openGate("sign_in");
      return;
    }
    if (upgradeFirst) {
      openGate("upgrade");
      return;
    }
    setNotice(null);
    setGate(null);
    history.closeViewing();
    asked.current = form.values;
    setStage("preparing");
    const { client, repo } = defaultKit(deps);
    try {
      const { attachments, files } = await uploadAgentInputs(form.fields, form.values, repo, { onStage: setStage, sleep: deps.sleep, preview: objectUrl });
      const next = createThreadController({ client: withToolSlug(client, tool.slug), repo, mode: "synced" });
      files.forEach((f) => next.addFile(f));
      live.current = next;
      // The store owns it from here (and disposes the previous run's controller).
      setAgentSession(tool.slug, { controller: next, client, asked: form.values, saveWhenAway: saveAway });
      setSession({ controller: next, client });
      setStage("starting");
      const created = await next.send({ text: agentMessage(form.fields, form.values), preset: tool.config.preset, attachments });
      setStage(null);
      if (created) {
        clearInputs(tool.slug);
        outRef.current?.focus({ preventScroll: true });
        return;
      }
      const failure = agentFailure(next.getSnapshot().error);
      if (GATE_KINDS.has(failure.kind)) openGate(failure.kind);
      else setNotice(failure.message);
    } catch (err) {
      setStage(null);
      setNotice(err instanceof AgentUploadError ? err.message : t("tools:errors.generic", "Something went wrong. Try again."));
    }
  }

  const runLabel = t("tools:workspace.run.run", "Run");
  const messages = STAGE_MESSAGES[stage] ? [tm(t, STAGE_MESSAGES[stage])] : tool.loader;

  return (
    <>
      <div className="ws-cols">
        <form ref={formRef} className={`ws-card ws-pad ws-form${historyOpen ? " ws-form-hist" : ""}`} onSubmit={submit} noValidate aria-label={t("tools:workspace.inputsAria", "{{name}} inputs", { name: tool.name })}>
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
          <FormFields form={form} slug={tool.slug} toast={toast} examples={tool.examples} tags={tool.exampleTags} disabled={running} />
          <RunGate gate={gate} signedIn={signedIn && authToken !== gateToken} toolName={tool.name} runLabel={runLabel} onClose={() => setGate(null)} />
          <RunButton label={runLabel} running={running} hydrated={mounted} blocked={form.tooLong} />
        </form>
        <section ref={outRef} className="ws-card ws-out" tabIndex={-1} aria-label={t("tools:workspace.resultAria", "Result")} aria-live="polite" aria-busy={running}>
          {viewing ? (
            <>
              <HistoryBanner entry={viewing} now={history.now} canUsePrompt={hasPrompt(form.fields)} uploadNote={uploadReminder(form.fields, t)} onUsePrompt={() => applyPrompt(viewing)} onClose={history.closeViewing} />
              <AgentHistoryView key={viewing.id} entry={viewing} makeKit={makeKit} />
            </>
          ) : (
            <>
              {waiting ? <OctoLoader messages={messages}>{controller ? <StopButton controller={controller} /> : null}</OctoLoader> : null}
              {!view && !running && !notice ? <EmptyResult text={t("tools:agent.empty", "Your result shows here, and you can carry on in Agentic Chat.")} /> : null}
              {view && !waiting ? <AgentOutput view={view} turnId={turn.id} threadId={state.threadId} controller={controller} client={session.client} /> : null}
              <ErrorBanner message={notice} />
            </>
          )}
        </section>
        {toastNode}
      </div>
      <BelowRow />
    </>
  );
}
