"use client";

/**
 * Everything the assistant shows for one turn, from a turn view (live
 * runs through the reducer, or a stored answer): the step timeline, the
 * cards, the answer, its sources and a status line. Pure given its props
 * (actions come from CardActionsContext), so fixture replays render it
 * directly in tests.
 */

import { memo } from "react";
import { STREAM_RENDER_MS, StreamingMarkdown, useThrottledText } from "./streaming-markdown";
import { CircleStop, FileText, ListTodo, Loader2, Play } from "lucide-react";
import { CitationList, toCitation } from "@/components/chat/source-citations";
import { isResearchReport } from "@/lib/agentic-v2/answer-meta";
import { linkCitations } from "@/lib/agentic-v2/citations";
import { fileSourceLabel } from "@/lib/agentic-v2/files";
import { AnswerFooter } from "./answer-footer";
import { CardView } from "./cards/registry";
import { UpgradeReply } from "./plan-sheets";
import { NotEnoughCredits } from "./cards/not-enough-credits";
import { creditShortfall } from "@/lib/agentic-v2/credit-shortfall";
import { ReportView } from "./cards/report-card";
import { StepTimeline } from "./step-timeline";
import { TaskPanel } from "./task-panel";
import { useCardActions, useIsLastTurn } from "./cards/card-actions";
import { MediaProgressCard } from "@/components/chat/media-progress-card";
import { useTranslation } from "react-i18next";

/**
 * F20: wide tables scroll inside their own box. Every v2 wrapper between
 * the thread column and a widget is `min-w-0 max-w-full`, so a table's
 * min-content width can't widen the message (which the viewport would
 * then clip — Nova cuts off the second column that way). Widget tables
 * (comparison/table) are fixed-layout in the classic chat, which squeezes
 * ten columns into ~68px each and breaks words mid-word; here their cells
 * keep ≥ 7rem and the table's own `overflow-x-auto` box scrolls instead.
 */
export const ANSWER_CLASS =
  "min-w-0 max-w-full overflow-x-auto [&_.ethos-widget_table]:table-auto [&_.ethos-widget_th]:min-w-[7rem] [&_.ethos-widget_td]:min-w-[7rem]";

export { STREAM_RENDER_MS, useThrottledText };

/** Cards drawn before the answer (results the answer talks about) vs after it. */
const AFTER_ANSWER = new Set(["sources", "error", "memory"]);
const SOUL_PIC_TOOLS = new Set(["generate_image", "edit_image", "photo_edit"]);

/**
 * The image steps still running in a live turn (user, 2026-12-15): each gets
 * the arcade loader where its picture will land, instead of only the step
 * list and the grey progress line. A step's image card arrives with its
 * TOOL_CALL_END, which ends the step, so the loader and the picture never
 * show together. A stored (finished) turn has none.
 */
export function runningImageSteps(view) {
  if (!view?.running) return [];
  return (view.timeline || []).filter((it) => it?.kind === "tool" && it.status === "running" && SOUL_PIC_TOOLS.has(it.tool));
}

/** One Octa game per running image step (Quick Chat's MediaProgressCard, imported as is). Not in Soul chats. */
function ImageStepLoaders({ steps }) {
  const { soulChat } = useCardActions();
  if (soulChat || !steps.length) return null;
  return steps.map((it) => (
    <div key={it.id} data-testid="agentic-image-loader" data-tool={it.tool}>
      <MediaProgressCard kind="image" status="generating" progress={null} />
    </div>
  ));
}

/**
 * The grey "working…" line under a running turn with no text yet. While an
 * image loader is showing it stands down — the game already says the picture
 * is on its way, and the line would repeat the step's label under it — except
 * for Reconnecting…, which the game does not say. Soul chats keep their line.
 */
function WaitLine({ view, connection, imageSteps }) {
  const { soulChat } = useCardActions();
  const reconnecting = connection === "reconnecting" || connection === "waiting";
  if (!soulChat && imageSteps.length > 0 && !reconnecting) return null;
  return (
    <p className="inline-flex items-center gap-2 text-sm text-faint" data-testid="wait-line">
      <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
      <SoulWaitLabel connection={connection} view={view} />
    </p>
  );
}

const SOUL_LOOK_TOOLS = new Set(["look_at_image"]);

function soulWaitKind(view) {
  const running = (view?.timeline || []).filter((it) => it.kind === "tool" && it.status === "running");
  if (running.some((it) => SOUL_PIC_TOOLS.has(it.tool))) return "pic";
  if (running.some((it) => SOUL_LOOK_TOOLS.has(it.tool))) return "look";
  const progress = String(view?.progress || "");
  if (/looking at/i.test(progress)) return "look";
  if (/creating an image|editing the (image|photo)/i.test(progress)) return "pic";
  return null;
}

function SoulWaitLabel({ connection, view }) {
  const { t } = useTranslation("agents");
  const { soulChat, soulName } = useCardActions();
  if (connection === "reconnecting" || connection === "waiting") return t("turnBody.reconnecting", "Reconnecting…");
  if (soulChat) {
    const kind = soulWaitKind(view);
    if (kind === "pic") return soulName ? t("turnBody.soulWaitPic", "{{name}} is sending a pic…", { name: soulName }) : t("turnBody.soulWaitPicFallback", "Sending a pic…");
    if (kind === "look") return soulName ? t("turnBody.soulWaitLook", "{{name}} is looking at it…", { name: soulName }) : t("turnBody.soulWaitLookFallback", "Looking at it…");
    return soulName ? t("turnBody.soulWait", "{{name}} is writing back…", { name: soulName }) : t("turnBody.soulWaitFallback", "Writing back…");
  }
  if (view?.progress) return view.progress;
  return t("turnBody.thinking", "Thinking…");
}

function SoulAgentChrome({ view }) {
  const { soulChat } = useCardActions();
  if (soulChat) return null;
  return (
    <>
      <StepTimeline items={view.timeline || []} running={view.running} usage={view.usage} progress={view.progress} startedAt={view.startedAt} endedAt={view.endedAt} />
      {view.task ? <TaskPanel task={view.task} turnRunning={view.running} /> : null}
    </>
  );
}

/**
 * Memoised: a turn whose view object didn't change (view-cache.js keeps it
 * the same while its runs don't change) is not re-rendered by a streamed
 * event in another turn.
 */
export const TurnBody = memo(function TurnBody({ view, turnId, connection }) {
  const { t } = useTranslation("agents");
  const { signedIn } = useCardActions();
  if (!view) return null;
  if (view.upgrade) {
    return (
      <div className="flex w-full min-w-0 max-w-full flex-col gap-3" data-testid="turn-body">
        <UpgradeReply code={view.upgrade.code} details={view.upgrade.details} turnId={turnId} />
      </div>
    );
  }
  const before = view.cards.filter((c) => !AFTER_ANSWER.has(c.kind));
  const after = view.cards.filter((c) => AFTER_ANSWER.has(c.kind) && c.kind !== "sources");
  // Run-level sources (RUN_FINISHED) win; per-tool sources cards are the fallback while running.
  const sourceList = view.sources?.length
    ? view.sources
    : view.cards.filter((c) => c.kind === "sources").flatMap((c) => c.data?.sources || []);
  const citations = sourceList.map(toCitation).filter(Boolean);
  const seen = new Set();
  const uniqueCitations = citations.filter((c) => (seen.has(c.url) ? false : seen.add(c.url)));
  const fileSources = uniqueFileSources(sourceList);
  const report = isResearchReport(view);
  const reportCard = view.cards.some((c) => c.kind === "report");
  // "[n]" in the answer is the n-th source of the list below: drawn as a chip that opens it, once the
  // answer is complete (the streaming reveal would show a half-written link's markdown).
  const text = view.running ? view.text : linkCitations(view.text, uniqueCitations);
  const imageSteps = runningImageSteps(view);

  return (
    <div className="flex w-full min-w-0 max-w-full flex-col gap-3" data-turn-status={view.status} data-testid="turn-body">
      <SoulAgentChrome view={view} />

      {before.map((card) => (
        <CardView key={`${card.kind}:${card.id}`} card={card} turnId={turnId} streaming={view.running} />
      ))}

      <ImageStepLoaders steps={imageSteps} />

      {view.text && report && !reportCard ? (
        <div data-testid="answer" className={ANSWER_CLASS}>
          <ReportView markdown={text} exportMarkdown={view.text} sources={sourceList.filter((src) => src?.url)} />
        </div>
      ) : view.text && !reportCard ? (
        <div data-testid="answer" className={ANSWER_CLASS}>
          <StreamingMarkdown text={text} running={view.running} />
        </div>
      ) : view.running ? (
        <WaitLine view={view} connection={connection} imageSteps={imageSteps} />
      ) : null}

      {uniqueCitations.length && !report ? <CitationList citations={uniqueCitations} /> : null}

      {fileSources.length ? <FileSources sources={fileSources} /> : null}

      {after.map((card) => (
        <CardView key={`${card.kind}:${card.id}`} card={card} turnId={turnId} />
      ))}

      {/* A picture or video refused for credits inside the run (no code from the service, only a
          failed step and the agent's words): Upgrade goes to the plans page. Signed in only. */}
      {signedIn && creditShortfall(view) ? (
        <NotEnoughCredits
          variant="card"
          upgradeOnly
          hint={t("cards.credits.renewHint", "Your monthly credits renew with your plan. Upgrade now to keep going.")}
        />
      ) : null}

      {view.cancelled ? (
        <p className="inline-flex items-center gap-1.5 text-xs text-faint" data-testid="cancelled">
          <CircleStop className="h-3.5 w-3.5" aria-hidden /> {t("turnBody.stopped", "Stopped")}
        </p>
      ) : null}

      {view.running && (connection === "reconnecting" || connection === "waiting") && view.text ? (
        <p className="text-xs text-faint">{t("turnBody.reconnecting", "Reconnecting…")}</p>
      ) : null}

      {view.stopReason === "budget" && !view.running ? <BudgetStop remaining={view.remaining || []} turnId={turnId} /> : null}

      <AnswerFooter view={view} turnId={turnId} />
    </div>
  );
});

/** File sources (search_files / read_file, plan §3.3): one row per file, its places listed. */
export function uniqueFileSources(sources) {
  const byFile = new Map();
  for (const src of sources || []) {
    if (src?.kind !== "file" || !src.file_id) continue;
    const { name, where } = fileSourceLabel(src);
    const row = byFile.get(src.file_id) || { file_id: src.file_id, name, places: [] };
    if (where && !row.places.includes(where)) row.places.push(where);
    byFile.set(src.file_id, row);
  }
  return [...byFile.values()];
}

function FileSources({ sources }) {
  const { t } = useTranslation("agents");
  return (
    <ul className="flex flex-wrap gap-1.5" data-testid="file-sources" aria-label={t("turnBody.fileSources.aria", "File sources")}>
      {sources.map((f) => (
        <li key={f.file_id} className="inline-flex max-w-full items-center gap-1.5 rounded-lg border border-line bg-raised px-2 py-1 text-xs text-ink" data-testid="file-source">
          <FileText className="h-3.5 w-3.5 shrink-0 text-muted" aria-hidden />
          <span className="truncate">{f.name}</span>
          {f.places.length ? <span className="shrink-0 text-faint">{f.places.slice(0, 6).join(", ")}</span> : null}
        </li>
      ))}
    </ul>
  );
}

/** F29: the run stopped on its step/time budget; show what's left and offer to carry on. */
function BudgetStop({ remaining, turnId }) {
  const { t } = useTranslation("agents");
  const { continueRun, isLastTurn } = useCardActions();
  const last = useIsLastTurn(turnId);
  const canContinue = typeof continueRun === "function" && (isLastTurn ? last : true);
  return (
    <div className="rounded-2xl border border-line bg-raised px-4 py-3 text-sm" data-testid="budget-stop">
      <p className="inline-flex items-center gap-2 font-medium text-ink">
        <ListTodo className="h-4 w-4 text-accent" aria-hidden /> {t("turnBody.budget.paused", "I paused here so this answer doesn't run too long.")}
      </p>
      {remaining.length ? (
        <>
          <p className="mt-1 text-xs text-muted">{t("turnBody.budget.stillToDo", "Still to do:")}</p>
          <ul className="mt-1 list-disc pl-5 text-sm text-ink" data-testid="budget-remaining">
            {remaining.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
        </>
      ) : null}
      {canContinue ? (
        <button
          type="button"
          onClick={() => continueRun(turnId)}
          className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-on-accent transition hover:bg-accent-hover"
        >
          <Play className="h-3.5 w-3.5" aria-hidden /> {t("common:actions.continue", "Continue")}
        </button>
      ) : null}
    </div>
  );
}
