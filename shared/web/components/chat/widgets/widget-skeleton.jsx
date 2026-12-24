/**
 * What a widget looks like while its payload is still arriving.
 * ------------------------------------------------------------------
 * ⚠️ THIS REPLACES RAW JSON ON SCREEN, NOT A BLANK SPACE.
 *
 * A fence declares itself (```table) long before its body is parseable,
 * and for that window the reader used to get the payload as a labelled,
 * copyable `json` code block — the data once as JSON, then again as the
 * widget. Measured on a two-widget answer streaming at ~184 chars/sec:
 * 365ms of raw JSON per widget, then a +95px jump when the table
 * replaced it and a +280px jump for the chart. On a real model, which
 * is slower, that window is seconds.
 *
 * So the window is filled with the SHAPE the data is about to take:
 *
 *     ┌─ Table ──────────── ⧉ ┐      ┌─ Table ──────────────── ⧉ ┐
 *     │ ▓▓▓▓▓  ▓▓▓▓▓▓  ▓▓▓▓   │      │ Region   Revenue  Growth  │
 *     │ ░░░░░░░░  ░░░░  ░░░   │  →   │ North America $4.2M  +12% │
 *     │ ░░░░░░  ░░░░░░  ░░░░  │      │ Europe        $3.1M   +8% │
 *     └───────────────────────┘      └───────────────────────────┘
 *
 * ⚠️ SEVEN FAMILIES, NOT THIRTY-SEVEN SKELETONS. What the reader needs
 * is "a table is coming" / "a chart is coming", which is the widget's
 * SHAPE, and the shapes repeat: six card lists differ in chrome, not in
 * silhouette. A skeleton per widget would be thirty-seven things to keep
 * in step with thirty-seven layouts, and would drift the first time one
 * of them changed.
 *
 * ⚠️ IT IS DRAWN INSIDE THE WIDGET'S OWN FRAME, with the widget's own
 * default title, so the swap changes the CONTENTS of a box that was
 * already there rather than replacing one box with another.
 *
 * ⚠️ STREAMING ONLY. The caller shows this only while the part is
 * running. A payload the model got wrong still degrades to the real
 * code block once the run ends — see widgetBodyFor.
 */

"use client";

import { WidgetFrame } from "./widget-frame";
import { useTranslation } from "react-i18next";
import { msg, tm } from "@/lib/i18n/msg";

/**
 * One shimmering bar. `ethos-skeleton` carries the gradient and the
 * animation (globals.css), which is motion-safe — under a reduced-motion
 * preference these are flat blocks rather than nothing at all, because
 * the point is the SHAPE, and the shape still reads when it is still.
 */
function Bar({ className = "" }) {
  return <span className={`ethos-skeleton block ${className}`} aria-hidden />;
}

/** Deterministic widths, so a re-render cannot reshuffle the bars. */
const ROW_WIDTHS = ["w-[38%]", "w-[22%]", "w-[30%]"];
const LINE_WIDTHS = ["w-full", "w-[82%]", "w-[64%]", "w-[73%]"];

function TableSkeleton() {
  return (
    <div className="space-y-2.5 py-1">
      <div className="flex gap-4">
        {ROW_WIDTHS.map((w, i) => (
          <Bar key={i} className={`h-3 ${w}`} />
        ))}
      </div>
      {[0, 1, 2].map((r) => (
        <div key={r} className="flex gap-4">
          {ROW_WIDTHS.map((w, i) => (
            <Bar key={i} className={`h-2.5 ${w}`} />
          ))}
        </div>
      ))}
    </div>
  );
}

/**
 * ⚠️ 280px EXACTLY, WHICH IS WHY A CHART NO LONGER JUMPS. EChart renders
 * at a fixed `height = 280` (echart.jsx), and chart-widget.jsx already
 * reserves `h-[280px]` for its own dynamic import. Matching that number
 * makes the skeleton→chart swap a zero-height change rather than the
 * +280px measured before.
 */
function ChartSkeleton() {
  // A plausible silhouette rather than a flat block: bars of differing
  // heights read as "a chart", where one grey rectangle reads as a
  // broken image.
  const bars = ["h-[30%]", "h-[55%]", "h-[42%]", "h-[72%]", "h-[61%]", "h-[88%]", "h-[70%]"];
  return (
    <div className="flex h-[280px] items-end gap-3 px-1 pb-6 pt-2">
      {bars.map((h, i) => (
        <span key={i} className={`ethos-skeleton block flex-1 rounded-md ${h}`} aria-hidden />
      ))}
    </div>
  );
}

function CardsSkeleton() {
  return (
    <div className="space-y-3 py-1">
      {[0, 1].map((i) => (
        <div key={i} className="flex gap-3">
          <Bar className="h-12 w-12 shrink-0 rounded-lg" />
          <div className="min-w-0 flex-1 space-y-2 pt-1">
            <Bar className="h-3 w-[60%]" />
            <Bar className="h-2.5 w-[85%]" />
          </div>
        </div>
      ))}
    </div>
  );
}

function StatsSkeleton() {
  return (
    <div className="grid grid-cols-3 gap-3 py-1">
      {[0, 1, 2].map((i) => (
        <div key={i} className="space-y-2">
          <Bar className="h-2.5 w-[70%]" />
          <Bar className="h-5 w-[55%]" />
        </div>
      ))}
    </div>
  );
}

function ListSkeleton() {
  return (
    <div className="space-y-2.5 py-1">
      {LINE_WIDTHS.map((w, i) => (
        <div key={i} className="flex items-center gap-3">
          <Bar className="h-2.5 w-2.5 shrink-0 rounded-full" />
          <Bar className={`h-2.5 ${w}`} />
        </div>
      ))}
    </div>
  );
}

function DetailSkeleton() {
  return (
    <div className="flex gap-4 py-1">
      <Bar className="h-14 w-14 shrink-0 rounded-xl" />
      <div className="min-w-0 flex-1 space-y-2.5 pt-1">
        <Bar className="h-3 w-[45%]" />
        <Bar className="h-2.5 w-[70%]" />
        <Bar className="h-2.5 w-[58%]" />
      </div>
    </div>
  );
}

function BlockSkeleton() {
  return (
    <div className="space-y-2.5 py-1">
      {LINE_WIDTHS.map((w, i) => (
        <Bar key={i} className={`h-2.5 ${w}`} />
      ))}
    </div>
  );
}

const FAMILY = {
  table: TableSkeleton,
  chart: ChartSkeleton,
  cards: CardsSkeleton,
  stats: StatsSkeleton,
  list: ListSkeleton,
  detail: DetailSkeleton,
  block: BlockSkeleton,
};

/**
 * Which silhouette each widget gets, and the frame it is drawn in.
 *
 * `title` and `variant` mirror what the widget itself passes to
 * WidgetFrame when the model supplied no title of its own (the usual
 * case for a fence that has only just opened) — so the box the skeleton
 * draws is the box the widget will keep.
 *
 * ⚠️ `suggestions` IS SILENT, NOT ABSENT — AND THE REASON IT USED TO BE
 * ABSENT WAS ONLY HALF TRUE. The note here said suggestions are
 * SYNTHESISED from prose by suggestionsFromProse and therefore arrive
 * complete, with no unparseable window to cover. That is right about the
 * repaired path and wrong about the ordinary one: the system prompt asks
 * the model for a ```suggestions fence directly (see lib/ai/widget-prompt),
 * and most answers end with exactly that. Streamed, it has the same
 * window as any other fence.
 *
 * Measured 2026-11-14 at 10 chars/120ms on a table-then-suggestions
 * answer: the table drew its skeleton at 0.5s and its widget at 0.9s,
 * while suggestions showed a RAW JSON CODE BLOCK from 1.4s to 1.8s — the
 * reported bug, and the only widget of the thirty-four that did it.
 *
 * ⚠️ BUT IT GETS NO SILHOUETTE, BECAUSE IT HAS NO FRAME TO FILL.
 * SuggestionsWidget renders a bare row list — no WidgetFrame, no title,
 * no box. A skeleton drawn the usual way would put a titled box on
 * screen that then has to disappear, which is the flash the old note
 * feared, plus a layout jump. So the streaming window renders NOTHING
 * visible: the rows simply appear once they are real.
 *
 * Anything else missing from this table keeps the code-block path it has
 * always had.
 */
/**
 * "Handled, but draw nothing." Distinct from being absent: absent falls
 * through to the raw code block, which is what this exists to stop.
 */
const SILENT = "silent";

const SKELETON = {
  // data
  table: ["table", msg("chat:widgets.skeleton.table", "Table"), "plain"],
  comparison: ["table", msg("chat:widgets.skeleton.comparison", "Comparison"), "plain"],
  list: ["list", msg("chat:widgets.skeleton.list", "List")],
  timeline: ["list", msg("chat:widgets.skeleton.timeline", "Timeline")],
  tree: ["list", msg("chat:widgets.skeleton.tree", "Tree")],
  preview: ["list", msg("chat:widgets.skeleton.preview", "Preview")],
  chart: ["chart", msg("chat:widgets.skeleton.chart", "Chart")],
  stats: ["stats", msg("chat:widgets.skeleton.stats", "Stats")],
  finance: ["stats", msg("chat:widgets.skeleton.markets", "Markets")],
  // information
  weather: ["detail", msg("chat:widgets.skeleton.weather", "Weather")],
  news: ["cards", msg("chat:widgets.skeleton.news", "News")],
  search: ["cards", msg("chat:widgets.skeleton.results", "Results")],
  location: ["detail", msg("chat:widgets.skeleton.places", "Places")],
  map: ["detail", msg("chat:widgets.skeleton.map", "Map")],
  // commerce & places
  products: ["cards", msg("chat:widgets.skeleton.products", "Products")],
  restaurants: ["cards", msg("chat:widgets.skeleton.restaurants", "Restaurants")],
  hotels: ["cards", msg("chat:widgets.skeleton.hotels", "Hotels")],
  vehicles: ["cards", msg("chat:widgets.skeleton.vehicles", "Vehicles")],
  // developer
  terminal: ["block", msg("chat:widgets.skeleton.terminal", "Terminal")],
  toolresult: ["block", msg("chat:widgets.skeleton.toolResult", "Tool result")],
  json: ["block", "JSON"],
  diagram: ["block", msg("chat:widgets.skeleton.diagram", "Diagram")],
  // media & reference
  audio: ["detail", msg("chat:widgets.skeleton.audio", "Audio")],
  document: ["detail", msg("chat:widgets.skeleton.document", "Document")],
  profile: ["detail", msg("chat:widgets.skeleton.profile", "Profile")],
  link: ["detail", msg("chat:widgets.skeleton.link", "Link")],
  // interactive
  checklist: ["list", msg("chat:widgets.skeleton.checklist", "Checklist")],
  calendar: ["list", msg("chat:widgets.skeleton.schedule", "Schedule")],
  calculator: ["block", msg("chat:widgets.skeleton.calculation", "Calculation")],
  form: ["list", msg("chat:widgets.skeleton.form", "Form")],
  confirmation: ["block", msg("chat:widgets.skeleton.confirm", "Confirm")],
  time: ["block", msg("chat:widgets.skeleton.time", "Time")],
  // state
  alert: ["block", msg("chat:widgets.skeleton.alert", "Alert")],
  // frameless — see SILENT and the note above
  suggestions: SILENT,
  /**
   * Also SILENT, for a different reason: this fence is written by the
   * ROUTE, not by a model, and arrives whole in a single delta. There is
   * no half-built state to draw a silhouette for — but it still needs an
   * entry, because a language missing from this map falls through to the
   * raw payload and types its JSON out on screen (see
   * [[suggestions-had-no-streaming-skeleton]], which was exactly that).
   */
  videosuggestion: SILENT,
};

/**
 * The skeleton for a widget language, or null when that language does
 * not get one.
 *
 * Returns the ELEMENT rather than a component, so the caller can use
 * "is there a skeleton" as one decision and the header and the body
 * cannot disagree about whether it is showing.
 */
export function skeletonFor(language) {
  const entry = SKELETON[language];
  if (!entry) return null;
  /*
    Truthy, so widgetBodyFor treats the window as handled and does NOT
    fall through to the payload — but nothing is drawn, so a frameless
    widget gains no box it would have to lose. The label keeps the
    screen-reader announcement every other skeleton makes.
  */
  if (entry === SILENT) {
    return <SilentSkeleton />;
  }
  const [family, title, variant = "card"] = entry;
  return <FramedSkeleton family={family} title={title} variant={variant} />;
}

/* Components rather than inline elements so the labels can be translated
   (skeletonFor is a plain function and cannot call hooks). */
function SilentSkeleton() {
  const { t } = useTranslation("chat");
  return (
    <span role="status" aria-busy="true" className="sr-only">
      {t("chat:widgets.skeleton.loading", "Loading")}
    </span>
  );
}

function FramedSkeleton({ family, title: titleMsg, variant }) {
  const { t } = useTranslation("chat");
  const title = tm(t, titleMsg);
  const Shape = FAMILY[family];
  return (
    /*
      role=status + aria-busy: a screen reader is told something is being
      built here, once, instead of reading out a growing JSON fragment.
      The bars themselves are aria-hidden — they are not content.
    */
    <div role="status" aria-busy="true" aria-label={t("chat:widgets.skeleton.titleLoading", "{{title}} loading", { title })}>
      <WidgetFrame title={title} variant={variant}>
        <Shape />
      </WidgetFrame>
    </div>
  );
}
