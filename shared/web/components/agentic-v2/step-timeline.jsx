"use client";

/**
 * The run's step timeline: tool calls, sub-agents and narration.
 * ------------------------------------------------------------------
 * Live, it is open and the newest row spins; finished, it collapses to the
 * classic chat's "Worked for 19s · 5 steps" header (work-trace.jsx), with
 * the same row component (step-row.jsx) so the rail looks the same in
 * both chats. Sub-agent children (parent_id) are indented under their
 * sub-agent.
 */

import { memo, useState } from "react";
import { Bot, Calculator, Check, ChevronDown, ChevronRight, ChevronUp, CircleSlash, Globe, Hourglass, Info, Loader2, MessageSquareText, Plug, RotateCcw, Wallet, Wrench, X } from "lucide-react";
import { connectorToolKind } from "@/lib/agentic-v2/connectors";
import { safeDetail, stepDetails, stepLabel, visibleNarration } from "@/lib/agentic-v2/step-details";
import { guardText } from "@/lib/agentic-v2/display-guard";
import { StepRow } from "@/components/chat/step-row";
import { useTranslation } from "react-i18next";
import { msg, tm } from "@/lib/i18n/msg";
import { tx } from "@/lib/i18n/translate";

export function formatSeconds(seconds) {
  if (typeof seconds !== "number" || !Number.isFinite(seconds) || seconds < 0) return null;
  if (seconds < 0.1) return "<0.1s";
  if (seconds < 1) return `${seconds.toFixed(1)}s`;
  if (seconds < 60) return `${Math.round(seconds)}s`;
  return `${Math.floor(seconds / 60)}m ${Math.round(seconds % 60)}s`;
}

function toolIcon(item) {
  // A connected app or wallet read: its own icon once done (live, failed and waiting rows keep theirs).
  const kind = connectorToolKind(item.tool);
  if (kind && (item.status === "done" || !item.status)) return { icon: kind === "wallet" ? Wallet : Plug };
  switch (item.status) {
    case "running":
      return { icon: Loader2, iconClassName: "animate-spin" };
    case "done":
      return { icon: Check };
    case "failed":
      return { icon: X, iconClassName: "text-danger" };
    case "refused":
    case "limit":
    case "stopped":
      return { icon: CircleSlash };
    case "awaiting_approval":
      return { icon: Hourglass };
    default:
      return { icon: Wrench };
  }
}

const STATUS_NOTE = {
  failed: msg("agents:stepTimeline.status.failed", "Failed"),
  refused: msg("agents:stepTimeline.status.refused", "Not allowed"),
  limit: msg("agents:stepTimeline.status.limit", "Skipped"),
  stopped: msg("agents:stepTimeline.status.stopped", "Stopped"),
  awaiting_approval: msg("agents:stepTimeline.status.awaitingApproval", "Waiting for your approval"),
};

/**
 * How each failed tool step reads (id → "retried" | "pending"). A step that
 * failed and was then tried again (a later call of the same tool under the
 * same parent that didn't fail) is not a failure to the reader: "Trying
 * again" while the retry runs, "Tried again" once it is done. While the run
 * is still going, any other failed step is "pending": the agent may yet
 * retry or work around it, so it reads neutrally, never "Failed · …". Only
 * a step that is still failed when the run ends says Failed.
 * @returns {Map<string, {state: "retried"|"pending", retrying?: boolean}>}
 */
// A later call that counts as trying again (a refused, skipped or stopped one doesn't).
const RETRY_OK = new Set(["running", "done", "awaiting_approval"]);

export function failedStepStates(items, running) {
  const out = new Map();
  // Walk from the end: for each (parent, tool), was there a later non-failed call, and is it running?
  const later = new Map();
  for (let i = items.length - 1; i >= 0; i -= 1) {
    const it = items[i];
    if (!it || it.kind !== "tool" || !it.tool) continue;
    const key = `${it.parent_id || ""}\u0000${it.tool}`;
    if (it.status === "failed") {
      const next = later.get(key);
      if (next) out.set(it.id, { state: "retried", retrying: next === "running" || next === "awaiting_approval" });
      else if (running) out.set(it.id, { state: "pending" });
    } else if (RETRY_OK.has(it.status || "done") && !later.has(key)) {
      later.set(key, it.status || "done");
    }
  }
  return out;
}

export function domainOf(url) {
  try {
    const u = new URL(url);
    // Only web links: a javascript: or data: URL with a "host" is never a source.
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    return u.hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
}

/**
 * The site's own /favicon.ico (no third-party icon service, same rule as
 * components/chat/source-citations.jsx), falling back to a globe.
 */
function Favicon({ domain }) {
  const [failed, setFailed] = useState(false);
  if (failed || !domain) return <Globe className="h-3 w-3 shrink-0 text-faint" aria-hidden />;
  return (
    // eslint-disable-next-line @next/next/no-img-element -- remote favicon, tiny
    <img src={`https://${domain}/favicon.ico`} alt="" referrerPolicy="no-referrer" width={12} height={12} loading="lazy" decoding="async" className="h-3 w-3 shrink-0 rounded-sm object-contain" onError={() => setFailed(true)} />
  );
}

const MAX_SOURCE_CHIPS = 6;

/** F20: favicon + domain chips for the sources a search/read call found. */
export function SourceChips({ sources }) {
  const seen = new Set();
  const list = (sources || [])
    .map((src) => ({ url: src?.url, title: src?.title, domain: domainOf(src?.url) }))
    .filter((x) => x.domain && !seen.has(x.domain) && seen.add(x.domain));
  if (!list.length) return null;
  const more = list.length - MAX_SOURCE_CHIPS;
  return (
    <span className="mt-1 flex flex-wrap gap-1" data-testid="source-chips">
      {list.slice(0, MAX_SOURCE_CHIPS).map((x) => (
        <a
          key={x.domain}
          href={x.url}
          target="_blank"
          rel="noopener noreferrer"
          title={x.title || x.url}
          className="inline-flex max-w-[12rem] items-center gap-1 rounded-full border border-line bg-raised px-1.5 py-0.5 text-[11px] text-muted hover:text-ink"
          data-testid="source-chip"
        >
          <Favicon domain={x.domain} />
          <span className="truncate">{x.domain}</span>
        </a>
      ))}
      {more > 0 ? <span className="px-1 text-[11px] text-faint">+{more}</span> : null}
    </span>
  );
}

/** "Searching the web: eth news…" — what the run is doing right now (F20). */
export function liveHeader(items, progress) {
  for (let i = items.length - 1; i >= 0; i -= 1) {
    const it = items[i];
    if (it.kind === "tool" && it.status === "running") return `${safeDetail(it.progress) || stepLabel(it)}…`;
    if (it.kind === "subagent" && it.status === "running") return `${it.title}…`;
  }
  return progress ? `${progress}…` : tx("agents:stepTimeline.working", "Working…");
}

/** F26: what a step found, shown when the step is expanded. */
function StepDetails({ details }) {
  if (details.kind === "results") {
    return (
      <ul className="mt-1.5 flex flex-col gap-1" data-testid="step-results">
        {details.items.map((r) => (
          <li key={r.url} className="min-w-0">
            <a href={r.url} target="_blank" rel="noopener noreferrer" className="flex min-w-0 items-center gap-1.5 text-xs text-muted hover:text-ink">
              <Favicon domain={r.domain} />
              <span className="truncate">{r.title}</span>
              <span className="shrink-0 text-faint">{r.domain}</span>
            </a>
          </li>
        ))}
      </ul>
    );
  }
  if (details.kind === "page") {
    return (
      <div className="mt-1.5 min-w-0 text-xs" data-testid="step-page">
        <span className="block truncate text-ink">{details.title}</span>
        <a href={details.url} target="_blank" rel="noopener noreferrer" className="block truncate text-faint hover:text-ink">
          {details.url}
        </a>
      </div>
    );
  }
  if (details.kind === "calculation") {
    return (
      <div className="mt-1.5 rounded-lg bg-sunken px-2 py-1.5 font-mono text-xs" data-testid="step-calculation">
        <span className="break-all text-muted">{details.expression}</span>
        {details.result ? <span className="block break-all text-ink">= {details.result}</span> : null}
      </div>
    );
  }
  return null;
}

function Row({ item, last, retry }) {
  const { t } = useTranslation("agents");
  const [expanded, setExpanded] = useState(false);
  if (item.kind === "notice") {
    // F28: a fallback the harness took, said plainly.
    return (
      <StepRow icon={Info} label={guardText(item.label)} last={last}>
        <span className="block text-xs text-faint" data-testid="fallback-notice">
          {t("stepTimeline.switchedApproach", "Switched approach")}
        </span>
      </StepRow>
    );
  }
  if (item.kind === "subagent") {
    return (
      <StepRow
        icon={item.status === "running" ? Loader2 : Bot}
        iconClassName={item.status === "running" ? "animate-spin" : ""}
        label={item.title}
        last={last}
      >
        <span className="block text-xs text-faint">{item.role === "media" ? t("stepTimeline.mediaAgent", "Media agent") : t("stepTimeline.researchAgent", "Research agent")}</span>
      </StepRow>
    );
  }
  if (item.kind === "narration") {
    const text = visibleNarration(item.text);
    if (!text) return null;
    return (
      <StepRow icon={MessageSquareText} label={text.split("\n")[0].slice(0, 140)} last={last}>
        {text.length > 140 ? <span className="line-clamp-3 block text-xs text-faint">{text}</span> : null}
      </StepRow>
    );
  }
  const details = stepDetails(item);
  const { icon, iconClassName } = retry ? { icon: RotateCcw } : details?.kind === "calculation" && item.status === "done" ? { icon: Calculator } : toolIcon(item);
  const label = stepLabel(item);
  const detail = safeDetail(item.progress) || safeDetail(item.summary);
  let line;
  if (retry?.state === "retried") line = retry.retrying ? "Trying again" : "Tried again";
  else if (retry) line = detail || "Trying again";
  else {
    const note = STATUS_NOTE[item.status] ? tm(t, STATUS_NOTE[item.status]) : null;
    line = note && detail ? `${note} · ${detail}` : note || detail;
  }
  return (
    <StepRow icon={icon} iconClassName={iconClassName} label={label} last={last}>
      {line ? <span className="block truncate text-xs text-faint">{line}</span> : null}
      {details ? (
        <>
          <button
            type="button"
            aria-expanded={expanded}
            onClick={() => setExpanded((v) => !v)}
            className="mt-0.5 inline-flex items-center gap-0.5 text-xs text-muted hover:text-ink"
            data-testid="step-toggle"
          >
            {expanded ? <ChevronDown className="h-3 w-3" aria-hidden /> : <ChevronRight className="h-3 w-3" aria-hidden />}
            {details.toggle}
          </button>
          {expanded ? <StepDetails details={details} /> : details.kind === "results" ? <SourceChips sources={item.sources} /> : null}
        </>
      ) : item.sources?.length ? (
        <SourceChips sources={item.sources} />
      ) : null}
    </StepRow>
  );
}

/**
 * @param {object} props
 * @param {object[]} props.items timelineItems() from the reducer
 * @param {boolean} props.running
 * @param {{seconds?:number, steps?:number}} [props.usage]
 * @param {string} [props.progress] a run-level progress line
 */
export const StepTimeline = memo(function StepTimeline({ items, running, usage, progress, startedAt, endedAt }) {
  const { t } = useTranslation("agents");
  const [openState, setOpen] = useState(null);
  const open = openState ?? running;
  // A helper's (sub-agent's) own text is its research notes for the writer,
  // not something to read: show its searches and page reads, never the notes.
  const visible = items.filter(Boolean).filter((i) => !(i.kind === "narration" && i.parent_id));
  if (!visible.length && !(running && progress)) return null;

  const elapsed = startedAt && endedAt ? (Date.parse(endedAt) - Date.parse(startedAt)) / 1000 : null;
  const duration = formatSeconds(usage?.seconds || (Number.isFinite(elapsed) && elapsed > 0 ? elapsed : usage?.seconds));
  const count = usage?.steps ?? visible.filter((i) => i.kind !== "narration").length;
  const header = running
    ? liveHeader(visible, progress)
    : duration
      ? t("stepTimeline.header.worked", { count, duration, defaultValue_one: "Worked for {{duration}} · {{count}} step", defaultValue_other: "Worked for {{duration}} · {{count}} steps" })
      : t("stepTimeline.header.steps", { count, defaultValue_one: "{{count}} step", defaultValue_other: "{{count}} steps" });
  const liveSources = running && !open ? visible.filter((i) => i.kind === "tool").flatMap((i) => i.sources || []) : [];

  // Children of a sub-agent sit under it.
  const retries = failedStepStates(visible, running);
  const top = visible.filter((i) => !i.parent_id || !visible.some((p) => p.kind === "subagent" && p.subagent_id === i.parent_id));
  const childrenOf = (id) => visible.filter((i) => i.parent_id === id);

  return (
    <div className="mb-3 text-sm" data-testid="step-timeline">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className="-ml-1 inline-flex max-w-full items-center gap-1.5 rounded-lg px-1 py-0.5 text-left text-muted transition-colors hover:text-ink"
        data-testid="timeline-header"
      >
        {header}
        {open ? <ChevronUp className="h-4 w-4" aria-hidden /> : <ChevronDown className="h-4 w-4" aria-hidden />}
      </button>
      {liveSources.length ? <SourceChips sources={liveSources} /> : null}
      {open ? (
        <ul className="mt-3 flex flex-col">
          {top.map((item, i) => (
            <li key={`${item.kind}:${item.id || item.subagent_id}`} className="list-none">
              <ul className="flex flex-col">
                <Row item={item} last={i === top.length - 1 && !(running && progress)} retry={retries.get(item.id)} />
              </ul>
              {item.kind === "subagent" && childrenOf(item.subagent_id).length ? (
                <ul className="ml-10 flex flex-col">
                  {childrenOf(item.subagent_id).map((c, j, arr) => (
                    <Row key={`${c.kind}:${c.id}`} item={c} last={j === arr.length - 1} retry={retries.get(c.id)} />
                  ))}
                </ul>
              ) : null}
            </li>
          ))}
          {running && progress ? (
            <ul className="flex flex-col">
              <StepRow icon={Loader2} iconClassName="animate-spin" label={progress} last />
            </ul>
          ) : null}
        </ul>
      ) : null}
    </div>
  );
});
