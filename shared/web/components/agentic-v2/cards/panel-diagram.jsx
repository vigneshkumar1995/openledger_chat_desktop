"use client";

/**
 * T1 C3 panel components: `diagram` (flowchart, org chart, mind map,
 * sankey — drawn by the app's one ECharts renderer, loaded only when a
 * diagram is shown) and `verdict` (a fact check: a coloured rating with
 * plain words, the summary, and the sources as links with their quotes).
 * Both get components already checked by lib/agentic-v2/panel.js.
 */

import dynamic from "next/dynamic";
import { useCallback, useState } from "react";
import { ExternalLink, Table2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { msg, tm } from "@/lib/i18n/msg";
import { WidgetFrame, WidgetToggle } from "@/components/chat/widgets/widget-frame";
import { VERDICT_RATINGS } from "@/lib/agentic-v2/panel";
import { diagramHeight, diagramLines, diagramOption } from "@/lib/agentic-v2/diagram-option";

const EChart = dynamic(() => import("@/components/chat/widgets/echart").then((m) => m.EChart), {
  ssr: false,
  loading: () => <div className="h-[260px]" />,
});

const KIND_NAME = {
  flowchart: msg("agents:cards.diagram.kind.flowchart", "Flowchart"),
  org_chart: msg("agents:cards.diagram.kind.orgChart", "Org chart"),
  mind_map: msg("agents:cards.diagram.kind.mindMap", "Mind map"),
  sankey: msg("agents:cards.diagram.kind.sankey", "Flow diagram"),
};

export function DiagramView({ diagram }) {
  const { t } = useTranslation("agents");
  const [asText, setAsText] = useState(false);
  const build = useCallback((theme) => diagramOption(diagram, theme), [diagram]);
  const lines = diagramLines(diagram);
  const title = diagram.title || tm(t, KIND_NAME[diagram.kind]);
  return (
    <WidgetFrame
      title={title}
      copyText={lines.join("\n")}
      actions={
        <WidgetToggle pressed={asText} onClick={() => setAsText((v) => !v)} label={asText ? t("cards.diagram.showDiagram", "Show diagram") : t("cards.diagram.showAsText", "Show as text")}>
          <Table2 className="h-3.5 w-3.5" aria-hidden />
        </WidgetToggle>
      }
    >
      <div data-testid="panel-diagram" data-kind={diagram.kind}>
        {asText ? (
          <ul className="list-disc px-8 py-3 text-sm text-ink" data-testid="panel-diagram-text">
            {lines.map((l, i) => (
              <li key={i}>{l}</li>
            ))}
          </ul>
        ) : (
          <EChart build={build} height={diagramHeight(diagram)} label={`${title}: ${lines.join("; ").slice(0, 500)}`} />
        )}
      </div>
    </WidgetFrame>
  );
}

const RATING_STYLE = {
  // (there is no success colour token; the pinned green series colour is the semantic green)
  true: "bg-selected text-[var(--series-6)] border-[var(--series-6)]",
  false: "bg-danger/10 text-danger border-danger/40",
  partly_true: "bg-info-surface text-info border-info-line",
  unclear: "bg-selected text-muted border-line",
};

export function VerdictView({ verdict }) {
  const { t } = useTranslation("agents");
  return (
    <div className="flex flex-col gap-2 rounded-xl border border-line bg-canvas p-3" data-testid="panel-verdict" data-rating={verdict.rating}>
      <p className="text-sm text-ink">
        <span className="text-muted">{t("cards.verdict.claim", "Claim:")} </span>
        {verdict.claim}
      </p>
      <span className={`w-fit rounded-full border px-2.5 py-0.5 text-xs font-semibold ${RATING_STYLE[verdict.rating]}`} data-testid="panel-verdict-rating">
        {VERDICT_RATINGS[verdict.rating]}
      </span>
      <p className="text-sm text-ink">{verdict.summary}</p>
      <ol className="flex flex-col gap-2" aria-label={t("cards.verdict.sources", "Sources")}>
        {verdict.sources.map((s, i) => (
          <li key={`${i}:${s.url}`} className="rounded-lg border border-line px-2.5 py-1.5" data-testid="panel-verdict-source">
            <a href={s.url} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex items-center gap-1 text-sm font-medium text-ink underline decoration-line underline-offset-2 hover:decoration-ink">
              {s.title} <ExternalLink className="h-3 w-3 text-muted" aria-hidden />
            </a>
            {s.quote ? <blockquote className="mt-1 border-l-2 border-line pl-2 text-xs text-muted">“{s.quote}”</blockquote> : null}
          </li>
        ))}
      </ol>
    </div>
  );
}
