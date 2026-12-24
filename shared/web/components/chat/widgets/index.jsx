/**
 * The response-widget registry.
 * ------------------------------------------------------------------
 * Maps a fence language to a renderer. `componentsByLanguage` on
 * MarkdownTextPrimitive takes it from here, so adding a widget is one
 * entry plus one shape guard in lib/chat/widgets/parse.js.
 *
 * EVERY widget degrades rather than breaking. The payload is JSON
 * written by a language model, so it will sometimes be malformed,
 * half-streamed, or the wrong shape — never a broken card and never a
 * crash. Which fallback applies depends on whether the run is OVER:
 *
 *   still streaming  → the widget's skeleton (widget-skeleton.jsx),
 *                      because a payload mid-flight is not yet wrong,
 *                      it is unfinished — and showing it as JSON made
 *                      the reader read the same data twice.
 *   run finished     → the raw code block, highlighted, labelled and
 *                      copyable, exactly as it always has been.
 */

"use client";

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useAuiState } from "@assistant-ui/react";
import { CodeHeader, SyntaxHighlighter } from "../code-block";
import { parseWidget } from "@/lib/chat/widgets/parse";
import { resolveJsonPayload } from "@/lib/chat/widgets/json-dispatch";
import { skeletonFor } from "./widget-skeleton";
import { AlertWidget } from "./alert-widget";
import { SuggestionsWidget } from "./suggestions-widget";
import { ChartWidget } from "./chart-widget";
import { StatsWidget } from "./stats-widget";
import { ComparisonWidget, TableWidget } from "./table-widget";
import { PreviewWidget, TreeWidget } from "./tree-widget";
import {
  HotelsWidget,
  LinkWidget,
  NewsWidget,
  ProductsWidget,
  RestaurantsWidget,
  SearchWidget,
  VehiclesWidget,
} from "./card-widgets";
import {
  DocumentWidget,
  FinanceWidget,
  LocationWidget,
  MapWidget,
  ProfileWidget,
  WeatherWidget,
} from "./detail-widgets";
import { DiagramWidget } from "./diagram-widget";
import { VideoSuggestionWidget } from "./video-suggestion-widget";
import { ConfirmationWidget, JsonWidget, TimeWidget } from "./utility-widgets";
import { AudioWidget, CalculatorWidget, CalendarWidget, ChecklistWidget, FormWidget, ListWidget, TerminalWidget, TimelineWidget, ToolResultWidget } from "./list-widgets";

const WIDGETS = {
  // data
  table: TableWidget,
  comparison: ComparisonWidget,
  list: ListWidget,
  timeline: TimelineWidget,
  tree: TreeWidget,
  preview: PreviewWidget,
  chart: ChartWidget,
  stats: StatsWidget,
  finance: FinanceWidget,
  // information
  weather: WeatherWidget,
  news: NewsWidget,
  search: SearchWidget,
  location: LocationWidget,
  map: MapWidget,
  // commerce & places
  products: ProductsWidget,
  restaurants: RestaurantsWidget,
  hotels: HotelsWidget,
  vehicles: VehiclesWidget,
  // developer
  terminal: TerminalWidget,
  toolresult: ToolResultWidget,
  json: JsonWidget,
  diagram: DiagramWidget,
  // media & reference
  audio: AudioWidget,
  document: DocumentWidget,
  profile: ProfileWidget,
  link: LinkWidget,
  // interactive
  checklist: ChecklistWidget,
  calendar: CalendarWidget,
  calculator: CalculatorWidget,
  form: FormWidget,
  confirmation: ConfirmationWidget,
  time: TimeWidget,
  // state
  alert: AlertWidget,
  // conversation — what the reader can ask next, as clickable rows
  suggestions: SuggestionsWidget,
  /**
   * The offer to generate a video, written by app/api/chat/route.js when
   * Auto is asked for one. Unlike every other entry here this fence is
   * ours, not a model's — but it is in the same registry because it is
   * the same mechanism, and because a model that emits it can do no more
   * than offer the reader a button (see the widget for why the model id
   * is not in the payload).
   */
  videosuggestion: VideoSuggestionWidget,
};

/** The fence tags a model may use. Also drives the system prompt. */
export const WIDGET_LANGUAGES = Object.keys(WIDGETS);

/**
 * Widgets that ASSERT SOMETHING ABOUT THE WORLD, and so owe the reader a
 * source.
 *
 * ⚠️ THE POINT OF THIS LIST. A card is a more confident frame than a
 * sentence — chrome, alignment and a bold figure all read as "fetched".
 * Until the backend wires real providers, these values come from the
 * model, and a made-up share price in a finance card is believed in a
 * way the same claim in prose is not.
 *
 * So the gap is made VISIBLE rather than hidden: a widget here that
 * arrives with no `source` is labelled unverified. It still renders —
 * the frontend is meant to be usable now — but it does not get to look
 * sourced when it isn't. When a provider starts filling `source` in, the
 * label is replaced by the real attribution with no code change.
 *
 * Deliberately NOT here: table, chart, stats, calculator, checklist,
 * terminal, json, diagram, time and the rest. Those either present the
 * user's own data, restate the conversation, or are computed locally.
 */
const NEEDS_SOURCE = new Set([
  "weather",
  "finance",
  "news",
  "search",
  "location",
  "map",
  "products",
  "restaurants",
  "hotels",
  "vehicles",
  "document",
  "profile",
  "link",
]);

/**
 * Is the message this widget belongs to still being written?
 *
 * ⚠️ THIS IS WHAT LETS A WIDGET RENDER BEFORE ITS JSON IS FINISHED, AND
 * WHAT KEEPS THE FINAL STATE HONEST.
 *
 * A payload arrives one token at a time, so a strict parse fails for the
 * whole run — which is why a table used to sit as raw JSON and turn into
 * a table in a single frame at the end. While the run is live, a partial
 * read is the better answer: the table appears with its first finished
 * row and grows.
 *
 * Once the run ENDS, strict parsing is the authority again, so a payload
 * the model got wrong still degrades to the plain code block exactly as
 * it always did, rather than leaving a half-built widget on screen
 * pretending to be the answer.
 *
 * ⚠️ THE PART'S STATUS, NOT THE MESSAGE'S. This read `s.message` and so
 * required a message scope, which only the chat thread has: rendering
 * the same markdown in a Council card threw outright — "The current
 * scope does not have a 'message' property" — and took the whole turn's
 * cards down with it.
 *
 * The part carries the same signal and is in scope wherever this markdown
 * renders: inside MessagePrimitive.Parts the text part runs and completes
 * with its message, and TextMessagePartProvider sets exactly the same
 * status from its `isRunning`. So chat is unchanged and Council works.
 */
function useIsStreaming() {
  return useAuiState((s) => s.part?.status?.type) === "running";
}

/**
 * The payload for this block, and — while streaming — the last one that
 * was usable.
 *
 * ⚠️ THE STICKINESS IS NOT AN OPTIMISATION, IT STOPS A FLICKER.
 *
 * Whether a fragment satisfies a widget's shape guard goes UP AND DOWN
 * as tokens land. A chart is the clear case: its guard demands every
 * series have data, so the instant a new series header arrives
 * (`{"name":"Q2"` with no points yet) the payload stops being
 * renderable. Measured on a real three-series chart, 41% of prefixes
 * were momentarily unrenderable, interleaved with the rest — so without
 * this the chart would blink back to raw JSON and return, over and over.
 *
 * Holding the last good payload turns those gaps into a chart that
 * simply does not update for a token or two. Once the run ENDS, `partial`
 * is false and nothing is held: a payload the model got wrong falls back
 * to the code block exactly as it always did.
 *
 * State adjusted during render, keyed on the code that produced it —
 * the repo's existing pattern for deriving state from a changed input
 * (see the progress high-water mark in media-progress-card.jsx). Keying
 * on `code` matters: each parse returns a NEW object, so comparing the
 * value itself would set state on every render.
 */
/**
 * The payload AND the widget that should draw it, which are not always
 * the ones the fence named.
 *
 * ⚠️ ONLY `json` CAN DISAGREE WITH ITS FENCE, and it has to be able to:
 * its guard is `isObject`, so it accepted every payload a model put in
 * a ```json fence — tables and charts included — and printed them as
 * JSON. See json-dispatch.js. Every other language maps to exactly one
 * widget, exactly as before.
 */
function readPayload(language, code, partial) {
  if (language === "json") return resolveJsonPayload(code, { partial });
  const data = parseWidget(language, code, { partial });
  return data ? { language, data } : null;
}

function useWidgetData(language, code) {
  const partial = useIsStreaming();
  const parsed = readPayload(language, code, partial);
  const [good, setGood] = useState(null);

  // The LANGUAGE is held with the payload, not just the data: a json
  // fence can resolve to a table the moment `rows` closes, and holding
  // the payload without the widget that read it would draw the new data
  // in the old frame.
  if (parsed && good?.code !== code) setGood({ code, resolved: parsed });
  if (parsed) return [parsed, partial];
  return [partial ? (good?.resolved ?? null) : null, partial];
}

/**
 * The three states a widget fence can be in, decided ONCE.
 *
 * ⚠️ THE HEADER AND THE BODY MUST AGREE, and they are separate
 * components called by the markdown primitive — so the decision is made
 * here and both read it. Computed separately, a half-streamed block
 * could draw the skeleton's own frame AND the code header above it.
 *
 *   data      → the widget
 *   skeleton  → still streaming, nothing usable yet (see widget-skeleton)
 *   neither   → the plain code block, exactly as before. This is the
 *               FINISHED-but-malformed case the fallback has always
 *               covered, and it is why the skeleton is gated on
 *               `partial` rather than simply on "no data".
 */
function useWidgetState(language, code) {
  const [resolved, partial] = useWidgetData(language, code);
  return {
    // The fence's own language until a payload says otherwise, so the
    // skeleton below and the widget above agree on one answer.
    language: resolved?.language ?? language,
    data: resolved?.data ?? null,
    skeleton: !resolved && partial ? skeletonFor(language) : null,
  };
}

/**
 * What a widget's fence body actually CONTAINS, so a payload that fails
 * to parse is labelled and highlighted as the format it is rather than
 * as the widget it did not become.
 *
 * ⚠️ IT USED TO ANSWER "json" FOR EVERYTHING BUT `diagram`, AND THAT
 * SENT A BUG REPORT THE WRONG WAY. A real answer came back as a chart
 * written YAML-style; the parser could not read it (fixed in
 * lib/chat/widgets/parse.js) and the block fell back wearing a `json`
 * header. The payload was not JSON and the model had used the right
 * fence — but the screenshot said "json", so it read as the model
 * emitting the wrong language. A label that guesses is worse than no
 * label when the guess is what people debug from.
 *
 * ⚠️ READ FROM THE BODY, NOT FROM A TABLE. The fence tag says which
 * WIDGET was wanted; only the text says what arrived. `diagram` is the
 * one exception — its body is mermaid by definition, and its own reader
 * accepts any non-empty string, so it never reaches this path anyway.
 *
 * ⚠️ "yaml" IS THE DEFAULT, NOT "json", because that is what models
 * actually write when they do not write JSON — the whole reason
 * parseYaml is now the parser's last resort. A body that is neither
 * braces nor a tag is far more often YAML-ish than anything else.
 * Imperfect for a stray markdown table, which would have parsed if it
 * were well formed; both `yaml` and `json` highlight it harmlessly.
 *
 * All three names are registered in components/chat/code-block.jsx
 * (`yaml` directly, `xml` via the `markup` alias), so each one really
 * highlights rather than silently falling through to plain text.
 */
function fallbackLanguage(language, code) {
  const body = String(code ?? "").trim();
  // A diagram body is mermaid unless it is JSON, which the diagram reader refuses.
  if (language === "diagram" && !/^[{[]/.test(body)) return "mermaid";
  if (!body) return "json";
  if (body.startsWith("{") || body.startsWith("[")) return "json";
  if (body.startsWith("<")) return "xml";
  return "yaml";
}

/**
 * assistant-ui renders `<CodeHeader/>` then the body for every fenced
 * block. A widget brings its own chrome, so the header is suppressed for
 * these languages — but ONLY once the payload is usable, otherwise a
 * half-streamed block would lose its "json" header and look broken.
 */
function widgetHeaderFor(language) {
  return function WidgetCodeHeader(props) {
    // Same source of truth as the body, so the header cannot reappear
    // over a widget — or over a skeleton — that is still on screen.
    // Both bring their own frame, and a code header above either one
    // would be a second piece of chrome for the same block.
    const { data, skeleton } = useWidgetState(language, props.code);
    if (data || skeleton) return null;
    /**
     * ⚠️ THE REAL CODE HEADER WHEN THE PAYLOAD WILL NOT PARSE — this
     * used to be an `sr-only` span, so a widget that failed dropped to
     * bare unstyled text with no language, no copy button and no
     * highlighting: markedly worse than an ordinary code block, in the
     * one case where the reader most needs to see what arrived.
     *
     * The fence body IS the payload, so a widget language maps onto the
     * format it carries — `table` and `chart` are JSON, `diagram` is
     * mermaid — and the block is labelled by what it actually contains
     * rather than by the widget it failed to become.
     */
    return <CodeHeader {...props} language={fallbackLanguage(language, props.code)} />;
  };
}

function widgetBodyFor(language) {
  return function WidgetBody(props) {
    const { code } = props;
    // `effective` is the fence's language for everything but json — see
    // readPayload — so the component and the source check below follow
    // the payload rather than the label on the block.
    const { language: effective, data, skeleton } = useWidgetState(language, code);
    const Widget = WIDGETS[effective];
    const needsSource = NEEDS_SOURCE.has(effective);
    /**
     * ⚠️ STILL STREAMING, NOTHING USABLE YET — the shape the data is
     * about to take, not the data as JSON. This window used to print
     * the raw payload in a labelled code block, so the reader saw the
     * same figures twice: once as JSON, once as the widget that
     * replaced it. Measured at 365ms per widget on a fast mock, and
     * seconds on a real model.
     *
     * Nothing is held back to do this: the widget still renders on
     * exactly the frame its first usable payload arrives.
     */
    if (!data && skeleton) return skeleton;
    // `!Widget` cannot happen through readPayload — every name it can
    // answer with is a key of SHAPES — but a widget added to the parse
    // table and not to WIDGETS would otherwise render as `undefined` is
    // not a component, taking the whole message down. The code block is
    // the right answer to that too.
    if (!data || !Widget) {
      // Not usable, and the run is OVER — a PROPER code block:
      // highlighted, labelled and copyable. See widgetHeaderFor for why.
      return <SyntaxHighlighter {...props} language={fallbackLanguage(language, code)} />;
    }

    // Checked centrally so a widget added later cannot forget it.
    const unsourced = needsSource && !data.source;

    return (
      <>
        <Widget data={data} />
        {unsourced ? (
          <UnsourcedNote />
        ) : null}
      </>
    );
  };
}

/** Ready to hand straight to MarkdownTextPrimitive. */
export const WIDGET_COMPONENTS_BY_LANGUAGE = Object.fromEntries(
  WIDGET_LANGUAGES.map((language) => [
    language,
    { CodeHeader: widgetHeaderFor(language), SyntaxHighlighter: widgetBodyFor(language) },
  ]),
);

/** The caveat under a widget whose facts came with no source. */
function UnsourcedNote() {
  const { t } = useTranslation("chat");
  return (
    <p className="-mt-2 mb-3 px-1 text-xs text-muted">
      {t(
        "chat:widgets.unsourced",
        "Unverified. These details were provided by the assistant and may be outdated or inaccurate.",
      )}
    </p>
  );
}
