"use client";

/**
 * Card kind → component. Cards are typed, harness-derived results (plan
 * §5): deterministic, testable, lane-safe. A kind with no component here
 * (the reserved file/artifact/table/chart, and "sandbox": the task panel) renders nothing rather
 * than guessing.
 */

import { memo, useEffect, useReducer } from "react";
import { CARD_PADDING, CARD_SURFACE } from "./card-shell";
import { ErrorCard } from "./error-card";
import { SourcesCard } from "./sources-card";

/**
 * Sources and error cards are small and show up on nearly every turn, so
 * they ship with the screen. Every other card is its own chunk, fetched the
 * first time a turn carries one. While it loads, a placeholder with the
 * card surface and one header line's height holds the space, so the
 * answer does not jump when the card arrives.
 *
 * ⚠️ NOT next/dynamic. next/dynamic (React.lazy underneath) suspends on
 * every fresh mount until React has seen its own promise settle, even when
 * the chunk is already in memory. This loader keeps the loaded component
 * in a module variable, so once a kind has loaded, every later card of
 * that kind renders on the first pass, as it did with static imports.
 * `preload()` loads one kind ahead of time and resolves to its component.
 */
function CardPlaceholder() {
  return (
    <div aria-hidden className={`${CARD_SURFACE} ${CARD_PADDING}`}>
      <div className="h-5" />
    </div>
  );
}

function lazyCard(load) {
  let Loaded = null;
  let pending = null;
  const preload = () =>
    (pending ??= load().then(
      (Comp) => (Loaded = Comp),
      (err) => {
        pending = null; // a failed chunk can be fetched again on the next mount
        throw err;
      },
    ));
  function LazyCard(props) {
    const [, loaded] = useReducer((n) => n + 1, 0);
    useEffect(() => {
      if (Loaded) return undefined;
      let live = true;
      preload().then(
        () => live && loaded(),
        (err) => console.error("[cards] failed to load a card:", err),
      );
      return () => {
        live = false;
      };
    }, []);
    return Loaded ? <Loaded {...props} /> : <CardPlaceholder />;
  }
  LazyCard.preload = preload;
  return LazyCard;
}

const ApprovalCard = lazyCard(() => import("./approval-card").then((m) => m.ApprovalCard));
const DocumentCard = lazyCard(() => import("./document-card").then((m) => m.DocumentCard));
const ItineraryCard = lazyCard(() => import("./itinerary-card").then((m) => m.ItineraryCard));
const MealPlanCard = lazyCard(() => import("./meal-plan-card").then((m) => m.MealPlanCard));
const MemoryCard = lazyCard(() => import("./memory-card").then((m) => m.MemoryCard));
const PostCard = lazyCard(() => import("./post-card").then((m) => m.PostCard));
const QuizCard = lazyCard(() => import("./quiz-card").then((m) => m.QuizCard));
const SlidesCard = lazyCard(() => import("./slides-card").then((m) => m.SlidesCard));
const ImageCard = lazyCard(() => import("./image-card").then((m) => m.ImageCard));
const PanelCard = lazyCard(() => import("./panel-card").then((m) => m.PanelCard));
const PlanCard = lazyCard(() => import("./plan-card").then((m) => m.PlanCard));
const ReportCard = lazyCard(() => import("./report-card").then((m) => m.ReportCard));
const ScheduleCard = lazyCard(() => import("./schedule-card").then((m) => m.ScheduleCard));
const ScheduleListCard = lazyCard(() => import("./schedule-card").then((m) => m.ScheduleListCard));
const AudioCard = lazyCard(() => import("./audio-card").then((m) => m.AudioCard));
const MediaJobCard = lazyCard(() => import("./media-job-card").then((m) => m.MediaJobCard));
const SheetCard = lazyCard(() => import("./sheet-card").then((m) => m.SheetCard));
const VideoProposalCard = lazyCard(() => import("./video-proposal-card").then((m) => m.VideoProposalCard));

export const CARD_REGISTRY = {
  sources: SourcesCard,
  image: ImageCard,
  video_proposal: VideoProposalCard,
  approval: ApprovalCard,
  plan: PlanCard,
  error: ErrorCard,
  panel: PanelCard,
  report: ReportCard,
  // Phase 4 creation outputs (plan §3.3)
  document: DocumentCard,
  slides: SlidesCard,
  quiz: QuizCard,
  itinerary: ItineraryCard,
  meal_plan: MealPlanCard,
  post: PostCard,
  // Phase 3 (plan §3.1)
  memory: MemoryCard,
  // Phase 5 (plan §3.4): reminders and scheduled tasks
  schedule: ScheduleCard,
  schedule_list: ScheduleListCard,
  // R1 Media Studio (plan §3.6)
  audio: AudioCard,
  media_job: MediaJobCard,
  // R2 Office Suite (plan §3.3): a spreadsheet; `panel` (above) is the show_panel answer
  sheet: SheetCard,
};

/** Load every lazy card kind now (resolves when all have loaded). */
export function preloadCards() {
  return Promise.all(Object.values(CARD_REGISTRY).map((Comp) => Comp.preload?.()));
}

/**
 * Memoised: a card object keeps its identity while it doesn't change
 * (view-cache.js), so a streamed token elsewhere in the turn skips it.
 */
export const CardView = memo(function CardView({ card, turnId, streaming }) {
  const Comp = CARD_REGISTRY[card?.kind];
  if (!Comp) return null;
  return <Comp card={card} turnId={turnId} streaming={streaming} />;
});
