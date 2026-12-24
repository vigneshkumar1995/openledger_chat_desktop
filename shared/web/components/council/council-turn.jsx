/**
 * One Council turn on screen: the question, a grid of answer cards, and
 * the judge rail beside it.
 *
 *   ┌ [logo] GPT 5.6 Luna        ↻ ■ ┐ ┌ [logo] Claude Sonnet 5  ↻ ■ ┐ ┌ ⚖ Combined Answer ────┐
 *   │ 🌐 Searching the web           │ │ Generating…                 │ │ 🏆 [logo] GPT 5.6 Luna │
 *   │ …answer, scrolls inside…       │ │                             │ │ …one combined answer…  │
 *   │ ◉◉◉ 5 sources                  │ │                             │ ├ Judge's Analysis ──────┤
 *   └────────────────────────────────┘ └─────────────────────────────┘ │ ▪ Sonnet 5 — …         │
 *   ┌ [logo] Gemini 3.7 Flash    ↻ ■ ┐ ┌ [logo] Grok 4.6         ↻ ■ ┐ │ ▪ Grok 4.6 — …         │
 *   │ …                              │ │ …                           │ └────────────────────────┘
 *
 * Cards grow with their answer up to a cap and scroll inside beyond it,
 * so a long answer never runs away with the row and a one-line error is
 * not given the same box as a full reply. Within a row they match each
 * other, so the columns stay aligned. The rail is sticky beside the grid
 * on wide screens and drops below it on narrow ones.
 */

"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CopyRequest } from "@/components/chat/copy-request";
import { EditRequestButton, RequestEditor } from "@/components/chat/edit-request";
import { createPortal } from "react-dom";
import { motion } from "framer-motion";
import { SHEET_OVERLAY } from "@/components/ui/sheet";
import {
  Check,
  CircleAlert,
  Copy,
  Globe,
  Loader2,
  Maximize2,
  Minimize2,
  RotateCw,
  Scale,
  Square,
  Trophy,
} from "lucide-react";
import { ModelIcon } from "@/components/chat/model-icon";
import { MediaProgressCard } from "@/components/chat/media-progress-card";
import { useImageReveal } from "@/components/chat/image-reveal";
import { CHAT_IMAGE_ATTR, openImageViewerFrom } from "@/lib/chat/image-viewer-store";
import { shareOkAttrs, useCanShareFromModel } from "@/lib/chat/media-share-gate";
/*
 * ⚠️ CHAT'S OWN NOTICE, NOT A COUNCIL COPY. A failure here used to be a
 * line of red text, which is the treatment that component argues against
 * in so many words: a red block reads as an emergency, and a model that
 * is busy is a retryable hiccup. Sharing it is also what keeps the two
 * surfaces from drifting — a fork would have to be restyled twice.
 */
import { ErrorNotice as ChatErrorNotice } from "@/components/chat/error-notice";
import { CitationList, toCitation } from "@/components/chat/source-citations";
import { RenderedMarkdown } from "@/components/chat/rendered-markdown";
import { citationCounts, splitJudge, winnerOf } from "@/lib/council/turns";
/**
 * ⚠️ THE WORDS AND THE THRESHOLD COME FROM CLASSIC CHAT'S LADDER, so one
 * wait is described in one vocabulary wherever the reader meets it. This
 * file set the rule — honest labels, read off what has actually arrived
 * — and lib/chat/response-stages.js is that rule generalised; importing
 * it back is what stops the two surfaces drifting apart.
 */
import { LABEL_MSGS, SLOW_AFTER_MS, councilStage } from "@/lib/chat/response-stages";
import { tm } from "@/lib/i18n/msg";
import { SkeletonLines } from "@/components/chat/skeleton-lines";
import { useTranslation } from "react-i18next";

/**
 * Every failure in this file is drawn INSIDE A CARD, so say it once.
 * ------------------------------------------------------------------
 * ErrorNotice has two layouts. A warning-class failure — a content
 * refusal, an unavailable model, a cause we could not name — fills its
 * container with a centred mark and sentence and draws no border,
 * because a bordered amber box inside a RailCard is a panel within a
 * panel. Everything else keeps the framed notice.
 *
 * ⚠️ THAT CHOICE USED TO BE MADE FROM THE SENTENCE ALONE, which meant
 * Classic Chat got the card layout in a thread that has no cards: a
 * lone triangle and a centred line stretched across the column. The
 * shared component now asks the caller whether there is a card. There
 * is, at every one of this file's call sites — member cards, the
 * Combined Answer, the Judge's Analysis — and a seventh added later is
 * in one too.
 *
 * ⚠️ SHADOWING THE IMPORTED NAME ON PURPOSE. The alternative was the
 * flag repeated at six call sites, where the only way to be wrong is to
 * forget it at the seventh and silently restyle one card. Here the
 * answer cannot be forgotten, and `ChatErrorNotice` above is the name
 * to follow to the real component.
 */
function ErrorNotice(props) {
  return <ChatErrorNotice inCard {...props} />;
}

/** The same motion for every card, so opening two reads as one gesture. */
const EXPAND_TRANSITION = { duration: 0.22, ease: [0.4, 0, 0.2, 1] };

/** Must match EXPAND_TRANSITION, or the card vanishes mid-fade. */
const CLOSE_MS = 220;

/**
 * An answer, opened over the page instead of grown in place.
 * ------------------------------------------------------------------
 * Expanding used to raise the card's own cap, which left it the width
 * of its grid column — a third of the screen for a four-model council,
 * so a long answer was still read through a letterbox. Over the page it
 * gets the width too.
 *
 * ⚠️ THE CARD IS MOVED HERE, NOT COPIED. Rendering it in both places
 * would put every `data-chat-image` in the document twice, and the image
 * viewer collects them page-wide (openImageViewerFrom) — four pictures
 * would count as eight and the arrows would walk each one twice. One
 * instance at a time is what keeps that honest. The cost is a remount on
 * toggle, which is why the caller hands back the body's scroll position.
 *
 * The shell is the one ConfirmDialog and SearchDialog already use, so it
 * reads as the same kind of surface.
 */
function CardOverlay({ label, closing, onClose, children }) {
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  if (typeof document === "undefined") return null;

  return createPortal(
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: closing ? 0 : 1 }}
      transition={EXPAND_TRANSITION}
      onMouseDown={onClose}
      role="presentation"
      className={`fixed inset-0 z-[400] flex items-center justify-center bg-overlay/60 p-4 backdrop-blur-sm ${SHEET_OVERLAY}`}
    >
      <motion.div
        role="dialog"
        aria-modal="true"
        aria-label={label}
        initial={{ opacity: 0, scale: 0.96 }}
        animate={closing ? { opacity: 0, scale: 0.96 } : { opacity: 1, scale: 1 }}
        transition={EXPAND_TRANSITION}
        /* The card inside owns the frame; this only sizes it. */
        onMouseDown={(e) => e.stopPropagation()}
        /* On a phone: the bottom sheet's full width and 85% height. */
        className="flex h-[min(86vh,60rem)] w-[min(1100px,92vw)] flex-col max-[520px]:h-[85dvh] max-[520px]:w-full"
      >
        {children}
      </motion.div>
    </motion.div>,
    document.body,
  );
}

/**
 * Where a card goes when it is open: nothing in the grid but the space
 * it used to take, and the card itself over the page.
 */
function ExpandedSlot({ expanded, closing, slotHeight, label, onClose, children }) {
  if (!expanded) return children;
  return (
    <>
      <div aria-hidden style={slotHeight ? { height: slotHeight } : undefined} />
      <CardOverlay label={label} closing={closing} onClose={onClose}>
        {children}
      </CardOverlay>
    </>
  );
}

/**
 * Hand the body back the scroll position it had before the move between
 * the grid and the overlay remounted it.
 */
function useKeptScroll(scrollRef) {
  /*
    ⚠️ useCallback, NOT A FRESH OBJECT EACH RENDER. A ref callback that
    changes identity every render is detached and re-attached every
    time — which would re-apply the saved position on top of whatever
    the reader had just scrolled to.
  */
  const ref = useCallback(
    (el) => {
      if (el && scrollRef.current) el.scrollTop = scrollRef.current;
    },
    [scrollRef],
  );
  const onScroll = useCallback(
    (e) => {
      scrollRef.current = e.currentTarget.scrollTop;
    },
    [scrollRef],
  );
  return [ref, onScroll];
}

/**
 * The expand control, and the state behind it.
 *
 * ⚠️ PER CARD, DELIBERATELY. Expanding one answer says nothing about the
 * others — and because every card carries its own max-height, a grown
 * card does not drag its row-mates with it (measured: lifting one card's
 * cap took it 336 -> 960 while its neighbour stayed at 336).
 */
function useExpandable() {
  const [expanded, setExpanded] = useState(false);
  /**
   * The card's height while collapsed, so the grid slot can be held open
   * while the card itself is over the page.
   *
   * ⚠️ WITHOUT THIS THE ROW COLLAPSES BEHIND THE OVERLAY. The card is the
   * grid item; take it out and its neighbours reflow into the space, then
   * snap back the moment it closes — visible, and nothing to do with the
   * card being read.
   */
  const slotRef = useRef(null);
  const [slotHeight, setSlotHeight] = useState(null);
  /** Survives the remount a move between parents forces. */
  const scrollRef = useRef(0);

  /**
   * ⚠️ A CLOSING STATE, NOT AnimatePresence. The overlay is the card's
   * only instance, so the obvious `<AnimatePresence>{open && …}` does
   * not work twice over: unmounted with its child it has nothing left to
   * animate out (measured — the close went straight from opacity 1 to
   * gone), and keeping it mounted puts the card back in the grid while a
   * copy is still leaving, which is the duplication this whole design
   * avoids. Staying open until the animation is over keeps one card and
   * still animates.
   */
  const [closing, setClosing] = useState(false);
  const closeTimer = useRef(null);
  useEffect(() => () => clearTimeout(closeTimer.current), []);

  const toggle = () => {
    if (!expanded) {
      const el = slotRef.current;
      if (el) setSlotHeight(Math.round(el.getBoundingClientRect().height));
      setExpanded(true);
      return;
    }
    if (closing) return;
    setClosing(true);
    closeTimer.current = setTimeout(() => {
      setExpanded(false);
      setClosing(false);
    }, CLOSE_MS);
  };

  return { expanded, closing, toggle, slotRef, slotHeight, scrollRef };
}

/* The two labels arrive as whole sentences from the caller ("Expand X's
   answer" / "Collapse X's answer"), so each language can word them. */
function ExpandAction({ expanded, onToggle, expandLabel, collapseLabel }) {
  return (
    <CardAction
      Icon={expanded ? Minimize2 : Maximize2}
      /* "View … full size" on an image card: it opens the viewer rather
         than expanding anything, and the label should say so. */
      label={expanded ? collapseLabel : expandLabel}
      onClick={onToggle}
    />
  );
}

/** Beside the judge rail the grid gets two columns; without one, the cards take the width. */
const GRID_WITH_RAIL = { 2: "sm:grid-cols-2", 3: "sm:grid-cols-2", 4: "sm:grid-cols-2" };
const GRID_FULL = {
  2: "sm:grid-cols-2",
  3: "sm:grid-cols-2 xl:grid-cols-3",
  4: "sm:grid-cols-2 xl:grid-cols-4",
};

/** Small icon button for the card header. */
function CardAction({ Icon, label, onClick, danger }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      /* ⚠️ `muted`, NOT `faint`. These sat on the dimmest tier of
         ink > muted > faint and read as disabled against the card. One
         step up is legible and still the quieter half of the scale, so
         the header does not compete with the answer. */
      className={`grid h-6 w-6 place-items-center rounded-md transition ${
        danger ? "text-muted hover:bg-selected hover:text-danger" : "text-muted hover:bg-selected hover:text-ink"
      }`}
    >
      <Icon className="h-3.5 w-3.5" />
    </button>
  );
}

const COPY_FEEDBACK_MS = 1500;

/**
 * Copy a card's answer.
 *
 * ⚠️ THE MARKDOWN SOURCE, NOT THE RENDERED CARD. What a reader wants in
 * the clipboard is the text they can paste anywhere, which is what the
 * model actually wrote — the same thing Classic's code blocks copy.
 *
 * A denied clipboard is not an error worth showing: the answer is still
 * on screen and selectable, so the failure is silent and the icon simply
 * does not change.
 */
function CopyAction({ text, label }) {
  const { t } = useTranslation("compare");
  const [copied, setCopied] = useState(false);
  const timer = useRef(null);
  useEffect(() => () => clearTimeout(timer.current), []);

  const copy = () => {
    if (!text) return;
    navigator.clipboard
      .writeText(text)
      .then(() => setCopied(true))
      .catch(() => {})
      .finally(() => {
        clearTimeout(timer.current);
        timer.current = setTimeout(() => setCopied(false), COPY_FEEDBACK_MS);
      });
  };

  return (
    <CardAction
      Icon={copied ? Check : Copy}
      label={copied ? t("common:actions.copied", "Copied") : label}
      onClick={copy}
    />
  );
}

/**
 * What a card says while it has no text yet. The gateway does not
 * announce a search, so this is read off what HAS arrived: citations
 * before any text means it searched; nothing at all for a while means
 * it is slow. Honest labels, not a fake progress bar.
 *
 * ⚠️ THE WORDS AND THE THRESHOLD COME FROM councilStage, which is the
 * sibling of the ladder Classic chat runs on — so one wait is described
 * the same way wherever the reader meets it.
 *
 * ⚠️ WHAT IS NOT SHARED IS THE LAYOUT, deliberately. Classic draws its
 * steps on an icon rail with a 28px tile per row; a council grid gives
 * each card roughly 250px at four members, where that rail would wrap
 * every label. Same sequence, same timing, laid out for the space this
 * surface actually has.
 */
function WaitingState({ member }) {
  // Which run (by its start time) has been declared slow. Keyed rather
  // than boolean so a re-run resets it without a synchronous setState.
  const [slowRun, setSlowRun] = useState(null);
  const startedAt = member.startedAt || null;
  useEffect(() => {
    if (member.status !== "streaming" || !startedAt) return undefined;
    const remaining = Math.max(0, SLOW_AFTER_MS - (Date.now() - startedAt));
    const timer = setTimeout(() => setSlowRun(startedAt), remaining);
    return () => clearTimeout(timer);
  }, [member.status, startedAt]);
  const slow = Boolean(startedAt) && slowRun === startedAt;

  const stage = councilStage({
    status: member.status,
    kind: member.kind,
    sources: (member.sources || []).length,
    // The timer above is what actually crosses the threshold; this just
    // tells the ladder which side of it we are on, so the two cannot
    // disagree about when a wait became slow.
    elapsedMs: slow ? SLOW_AFTER_MS : 0,
  });

  return (
    <div className="flex flex-col gap-2 text-sm text-muted">
      {/* Finished steps first — today that is only "Searched the web",
          and only when citations actually arrived. */}
      {stage.done.map((step) => (
        <span key={step.id} className="inline-flex items-center gap-2">
          <Globe className="h-3.5 w-3.5 shrink-0 text-faint" aria-hidden />
          <span className="min-w-0 truncate">{step.label}</span>
        </span>
      ))}
      <span className="inline-flex items-center gap-2">
        <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-faint" aria-hidden />
        <span className="min-w-0 truncate">{stage.label}</span>
      </span>
    </div>
  );
}

function MemberCard({ member, model, isWinner, canAct, onStop, onRerun, counts, of }) {
  const { t } = useTranslation("compare");
  const vars = { model: member.label };
  const failed = member.status === "failed";
  const live = member.status === "streaming" || member.status === "pending";
  const isImage = member.kind === "image";
  const images = isImage ? member.files || [] : [];
  const citations = useMemo(
    () => (member.sources || []).map(toCitation).filter(Boolean),
    [member.sources],
  );
  const { expanded, closing, toggle, slotRef, slotHeight, scrollRef } = useExpandable();
  const [attachScroll, onBodyScroll] = useKeptScroll(scrollRef);

  /**
   * On an image card, Expand means ZOOM THE PICTURE.
   * ------------------------------------------------------------------
   * Opening an image answer as a card gave a 1100px panel holding one
   * small picture and a great deal of nothing: the card was never the
   * thing worth enlarging, the image was. This is the very call the
   * picture's own click makes (CouncilImage), so the reader gets the
   * same viewer, the same Download / Share row, and the same arrows
   * across every image in the conversation.
   *
   * ⚠️ ONLY ONCE THERE IS A PICTURE THAT HAS ARRIVED — the same
   * readiness test CouncilImage gates its own click on. A card still
   * drawing, or one that failed and has only an error to show, falls
   * through to the card view, which is the readable thing in both cases.
   */
  const onExpand = () => {
    if (isImage) {
      const img = slotRef.current?.querySelector(`img[${CHAT_IMAGE_ATTR}]`);
      if (img?.complete && img.naturalWidth > 0) {
        openImageViewerFrom(img);
        return;
      }
    }
    toggle();
  };

  const card = (
    <section
      ref={slotRef}
      aria-label={t("turn.member.aria", "{{model}} answer", vars)}
      /*
        ⚠️ A CAP AND A FLOOR, NOT A FIXED HEIGHT. `h-[24rem]` gave a
        one-line error the same 384px box as a full answer, so a lineup
        that all failed was four tall cards of mostly nothing. The cap is
        the height that was there before, so a long answer still scrolls
        inside the same box; the floor is small enough that a short one
        can be short. Cards in a row still match each other — the grid
        stretches them — so a row of short answers collapses together
        rather than going ragged.
      */
      className={`flex min-w-0 flex-col overflow-hidden rounded-xl border bg-raised ${
        /* Over the page it fills the panel; in the grid it keeps the
           range it always had. */
        expanded ? "h-full" : "max-h-[21rem] min-h-[8rem]"
      } ${isWinner ? "border-accent" : "border-line"}`}
    >
      <header className="flex shrink-0 items-center gap-2 border-b border-line px-3 py-2">
        <ModelIcon model={model || { id: member.id }} size="h-4 w-4" />
        <span className="min-w-0 flex-1 truncate text-sm font-medium text-ink">{member.label}</span>
        {isWinner ? (
          <span
            className="inline-flex items-center gap-1 rounded-full bg-accent px-1.5 py-0.5 text-[10px] font-semibold tracking-wide text-on-accent"
            title={t("turn.member.judgesPick", "Judge’s Pick")}
          >
            <Trophy className="h-3 w-3" aria-hidden />
            {t("turn.member.judgesPick", "Judge’s Pick")}
          </span>
        ) : null}
        {live ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin text-faint" aria-label={t("turn.member.answering", "Answering")} />
        ) : failed ? (
          <CircleAlert className="h-3.5 w-3.5 text-danger" aria-label={t("turn.member.failed", "Failed")} />
        ) : null}
        {canAct ? (
          live ? (
            <CardAction Icon={Square} label={t("turn.member.stop", "Stop {{model}}", vars)} onClick={() => onStop(member.id)} danger />
          ) : failed ? (
            /**
             * ⚠️ NO REGENERATE ON A FAILED MEMBER — asked for on
             * 2026-11-21, when Copy and Regenerate were taken off every
             * error card in the app and this was named as part of it.
             *
             * ⚠️ IT COSTS THE ONLY PER-MEMBER RETRY THERE WAS. A model
             * that failed in a lineup can no longer be re-run on its
             * own; the run is repeated instead. That was stated and
             * chosen — it is not an oversight to tidy up.
             *
             * Copy needs no gate here: it already requires
             * `member.text?.trim()`, which a failed member has none of.
             */
            null
          ) : (
            <CardAction Icon={RotateCw} label={t("turn.member.regenerate", "Regenerate {{model}}", vars)} onClick={() => onRerun(member.id)} />
          )
        ) : null}
        {/* Outside `canAct`: that gate guards the RUN controls, and a
            restored conversation is exactly when copying is wanted.
            An image card has no text, so it gets no copy button. */}
        {!isImage && !live && member.text?.trim() ? (
          <CopyAction text={member.text} label={t("turn.member.copy", "Copy {{model}}'s answer", vars)} />
        ) : null}
        <ExpandAction
          expanded={expanded}
          onToggle={onExpand}
          expandLabel={
            isImage
              ? t("turn.member.viewImage", "View {{model}}'s image full size", vars)
              : t("turn.member.expand", "Expand {{model}}'s answer", vars)
          }
          collapseLabel={
            isImage
              ? t("turn.member.collapseImage", "Collapse {{model}}'s image full size", vars)
              : t("turn.member.collapse", "Collapse {{model}}'s answer", vars)
          }
        />
      </header>

      <div ref={attachScroll} onScroll={onBodyScroll} className="min-h-0 flex-1 overflow-y-auto px-3 py-3">
        {isImage ? (
          images.length ? (
            <>
              {/*
                ⚠️ THE PICTURE FITS THE CARD. At `w-full` the image took
                its natural height — measured 592px inside a 341px body,
                so 263px of it sat below the fold and the card's bottom
                padding was never seen: it read as a photo sliced off at
                the border.

                ⚠️ AND THE CAP IS A LENGTH, NOT A PERCENTAGE. `max-h-full`
                is circular here: the card grows with its content now, so
                a percentage of the card resolved against its 8rem FLOOR
                and shrank the picture to 122px.

                16.5rem is what the card's own cap leaves: 21rem less the
                41px header and the 12px of padding above and below. A
                tall image stops exactly inside the card; a short one
                keeps its own height, so the card stays as compact as its
                content. ⚠️ MOVE THIS WITH THE CAP — raising `max-h` on
                the section above without raising this just leaves empty
                space, lowering it without lowering this clips the
                picture again.

                Centred, because a narrower picture pinned left leaves
                the padding uneven; and `gap-2` because two images from
                one model had nothing between them at all.
              */}
              <div className="flex flex-col items-center gap-2">
                {images.map((file, i) => (
                  <CouncilImage
                    key={`${member.id}-img-${i}`}
                    src={file.url}
                    alt={t("turn.member.imageAlt", "{{model}} result", vars)}
                    /* ⚠️ COUNCIL HAS TO OPT IN TOO. The image viewer's
                       Share gate fails closed, so an unmarked picture is
                       never offered Share — without this, every Council
                       image would quietly lose a button that works
                       today. `member.id` IS the model id here. */
                    modelId={member.id}
                  />
                ))}
              </div>
              {failed && member.error ? (
                <div className="mt-3">
                  <ErrorNotice>{member.error}</ErrorNotice>
                </div>
              ) : null}
            </>
          ) : failed ? (
            /* A failed image column is the plain in-card notice, never Quick
               Chat's blocked-generation card (owner, 2026-12-16): Compare
               runs no uncensored image model, so that card had nothing to
               offer — only a large panel with no way forward. */
            <ErrorNotice>{member.error || t("run.errors.noImage", "No image from this model.")}</ErrorNotice>
          ) : (
            /* An image model streams nothing while it draws, so the only
               honest thing to show is that it is still working — with
               the SAME loader card Quick Chat shows for an image (user,
               2026-12-12), fed the stream's own progress.

               ⚠️ SIZED TO THE PICTURE SLOT. The loader is a square at
               the width it is given; the card's full width would make
               it taller than the card's cap (see the 16.5rem note
               above). 16.5rem square is the slot a picture gets, so the
               box does not jump when the picture replaces it. */
            <div className="flex justify-center" data-compare-image-loader="">
              <div className="w-[16.5rem] max-w-full">
                <MediaProgressCard
                  kind="image"
                  status={member.progress?.status === "queued" ? "queued" : "generating"}
                  progress={typeof member.progress?.progress === "number" ? member.progress.progress : null}
                />
              </div>
            </div>
          )
        ) : live && !member.text ? (
          <WaitingState member={member} />
        ) : failed && !member.text ? (
          <ErrorNotice>{member.error || t("run.errors.noAnswer", "This model didn’t return an answer.")}</ErrorNotice>
        ) : (
          <>
            <RenderedMarkdown text={member.text} running={live} />
            {failed && member.error ? (
              <div className="mt-3">
                <ErrorNotice>{member.error}</ErrorNotice>
              </div>
            ) : null}
          </>
        )}
      </div>

      {citations.length ? (
        <footer className="shrink-0 border-t border-line px-3 py-1.5">
          <CitationList citations={citations} counts={counts} of={of} trigger="stack" className="" />
        </footer>
      ) : null}
    </section>
  );

  return (
    <ExpandedSlot
      expanded={expanded}
      closing={closing}
      slotHeight={slotHeight}
      label={t("turn.member.aria", "{{model}} answer", vars)}
      onClose={toggle}
    >
      {card}
    </ExpandedSlot>
  );
}

/**
 * One picture in an answer card, and the way into the full-size viewer.
 * ------------------------------------------------------------------
 * The SAME viewer chat uses: marking the element with CHAT_IMAGE_ATTR is
 * the whole contract (lib/chat/image-viewer-store.js). openImageViewerFrom
 * collects every marked image on the page, so the arrows page through the
 * council's pictures across cards AND across turns — "2 / 6" — rather than
 * one card at a time.
 *
 * ⚠️ NOT chat's AssistantImage. That one carries chat's own chrome — its
 * width cap, its Lottie loader, its unavailable-media bookkeeping — none
 * of which belongs in a council card. What is shared is the viewer and
 * the store; the picture keeps this card's sizing.
 *
 * ⚠️ role + tabIndex + Enter/Space, NOT A BARE onClick. The picture is
 * the only way in, so without them it is unreachable without a mouse.
 */
function CouncilImage({ src, alt, modelId }) {
  const { t } = useTranslation("compare");
  const canShare = useCanShareFromModel(modelId);
  /**
   * ⚠️ THE IMAGE LOADER AND ITS REVEAL (2026-12-16, chat/image-reveal.jsx):
   * the loader covers the download in a square of this card's picture
   * size, then dissolves into a fresh picture. It also covers the cached
   * case this used to check by hand: an image already `complete` before
   * React attached onLoad is "done" before paint.
   */
  const imgRef = useRef(null);
  const reveal = useImageReveal(src, imgRef);
  const loaded = reveal.phase === "done";

  const open = (e) => openImageViewerFrom(e.currentTarget);

  return (
    <span className={`relative inline-block max-w-full rounded-lg align-top ${reveal.phase === "wait" ? "aspect-square w-[min(100%,16.5rem)]" : ""}`}>
      {loaded ? null : (
        <span className="absolute inset-0 isolate z-[1] block overflow-hidden rounded-lg border border-line bg-sunken">{reveal.overlay}</span>
      )}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        ref={imgRef}
        src={src}
        alt={alt}
        {...{ [CHAT_IMAGE_ATTR]: "" }}
        {...shareOkAttrs(canShare)}
        /* Only once it has arrived: enlarging a blank frame opens an
           empty dialog. */
        role={loaded ? "button" : undefined}
        tabIndex={loaded ? 0 : undefined}
        aria-label={loaded ? t("turn.openImage", "Open image full size") : undefined}
        onClick={loaded ? open : undefined}
        onKeyDown={
          loaded
            ? (e) => {
                if (e.key !== "Enter" && e.key !== " ") return;
                e.preventDefault();
                open(e);
              }
            : undefined
        }
        onLoad={reveal.onLoad()}
        onError={reveal.onError()}
        className={`max-h-[16.5rem] w-auto max-w-full rounded-lg border border-line object-contain ${
          loaded ? "cursor-zoom-in" : reveal.phase === "wait" ? "invisible absolute" : "invisible"
        }`}
      />
    </span>
  );
}

/** Grey bars standing in for text that has not arrived. */
/*
 * The local Skeleton that used to live here is gone — see
 * components/chat/skeleton-lines.jsx. It was one of two byte-identical
 * copies, and both were built on `bg-sunken`, which is the same value
 * as the page background in dark and so only ever showed because these
 * cards happen to be raised.
 */

/**
 * One card in the judge rail.
 *
 * ⚠️ THE BODY SCROLLS SIDEWAYS, BECAUSE A TABLE WILL NOT BE SQUEEZED.
 * `.ethos-markdown table` sets `min-width: 28rem` — 448px, deliberately,
 * so columns are never crushed — and says in its own comment that the
 * container is expected to scroll instead. The rail is 320px at `lg` and
 * 384px at `xl`, so every table is wider than the card it sits in; with
 * nothing here to clip or scroll, one measured 141px of table painted
 * OUTSIDE the card's border. An answer card never showed this because
 * its body is `overflow-y-auto`, and a non-visible overflow on one axis
 * makes the other `auto` too — the rail simply never got the same body.
 *
 * `overflow-hidden` on the section is the backstop: the rounded border
 * is then the real edge of the card, whatever a future child does.
 *
 * ⚠️ `capped` IS TIED TO MemberCard's `max-h-[21rem]`. 43.5rem is two
 * answer cards plus the `gap-3` between them, which is what "about the
 * height of two responses" means. Change the answer card's cap and this
 * number has to follow it.
 */
function RailCard({ title, copyLabel, expandLabel, collapseLabel, icon: Icon, status, capped, copyText, children }) {
  const { expanded, closing, toggle, slotRef, slotHeight, scrollRef } = useExpandable();
  const [attachScroll, onBodyScroll] = useKeptScroll(scrollRef);

  const card = (
    <section
      ref={slotRef}
      aria-label={title}
      className={`flex flex-col overflow-hidden rounded-xl border border-line bg-raised ${
        expanded ? "h-full" : capped ? "max-h-[43.5rem]" : ""
      }`}
    >
      <header className="flex shrink-0 items-center gap-2 border-b border-line px-3 py-2">
        {Icon ? <Icon className="h-4 w-4 text-ink" aria-hidden /> : null}
        <span className="text-sm font-medium text-ink">{title}</span>
        <span className="flex-1" />
        {status}
        {copyText?.trim() ? <CopyAction text={copyText} label={copyLabel} /> : null}
        <ExpandAction expanded={expanded} onToggle={toggle} expandLabel={expandLabel} collapseLabel={collapseLabel} />
      </header>
      <div
        ref={attachScroll}
        onScroll={onBodyScroll}
        className={`min-h-0 overflow-x-auto px-3 py-3 wrap-anywhere ${
          /* Over the page the panel is the cap, so the body scrolls
             there too — Analysis has no cap of its own. */
          capped || expanded ? "flex-1 overflow-y-auto" : ""
        }`}
      >
        {children}
      </div>
    </section>
  );

  return (
    <ExpandedSlot expanded={expanded} closing={closing} slotHeight={slotHeight} label={title} onClose={toggle}>
      {card}
    </ExpandedSlot>
  );
}

function JudgeRail({ judge, model, winner, winnerModel, canAct, onStop, onRerun }) {
  const { t } = useTranslation("compare");
  if (!judge) return null;
  const running = judge.status === "streaming" || judge.status === "pending";
  const notRun = judge.status === "skipped" || (judge.status === "failed" && !judge.text);
  const { verdict, synthesis } = splitJudge(judge.text);

  const status = (
    <span className="inline-flex items-center gap-1.5">
      <span className="inline-flex min-w-0 items-center gap-1 text-xs text-faint">
        <ModelIcon model={model || { id: judge.model }} size="h-3 w-3" />
        <span className="max-w-[9rem] truncate">{judge.label}</span>
      </span>
      {running ? (
        <Loader2 className="h-3.5 w-3.5 animate-spin text-faint" aria-label={t("turn.judge.judging", "Judging")} />
      ) : null}
      {canAct ? (
        running ? (
          <CardAction Icon={Square} label={t("turn.judge.stop", "Stop the judge")} onClick={onStop} danger />
        ) : (
          <CardAction Icon={RotateCw} label={t("turn.judge.rerun", "Run the judge again")} onClick={onRerun} />
        )
      ) : null}
    </span>
  );

  return (
    <div className="flex flex-col gap-3">
      <RailCard
        title={t("turn.judge.combined", "Combined Answer")}
        copyLabel={t("turn.judge.copyCombined", "Copy combined answer")}
        expandLabel={t("turn.judge.expandCombined", "Expand Combined Answer")}
        collapseLabel={t("turn.judge.collapseCombined", "Collapse Combined Answer")}
        icon={Scale}
        status={status}
        capped
        copyText={synthesis}
      >
        {notRun ? (
          /*
            ⚠️ ONLY A REAL FAILURE GETS THE NOTICE. "No model answered, so
            there is nothing to judge" is a STATUS — the council simply
            had nothing to work with — and framing it as an error would
            be the same mistake as colouring it red.
          */
          judge.error ? (
            <ErrorNotice>{judge.error}</ErrorNotice>
          ) : (
            <p className="text-sm text-muted">{t("turn.judge.incomplete", "The judge couldn’t complete its review.")}</p>
          )
        ) : (
          <>
            {winner ? (
              <div className="mb-3 flex items-center gap-2">
                <Trophy className="h-4 w-4 text-ink" aria-hidden />
                <span className="text-xs text-faint">{t("turn.judge.winner", "Winner:")}</span>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-sunken py-0.5 pl-1.5 pr-2.5 text-sm font-medium text-ink">
                  <ModelIcon model={winnerModel || { id: winner.id }} size="h-4 w-4" />
                  {winner.label}
                </span>
              </div>
            ) : running && !synthesis ? (
              /**
               * ⚠️ PENDING AND STREAMING ARE NOT THE SAME WAIT, and this
               * line used to call them both "Reviewing the answers…".
               * The judge is dispatched only once every member has
               * finished (see runCouncil), so for the whole of the
               * members' run it is `pending` — it has not read a word
               * yet, and saying it is writing is simply untrue. It
               * waits, exactly as a member waiting its turn does, in the
               * same word.
               */
              <p className="mb-3 inline-flex items-center gap-2 text-sm text-muted">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-faint" aria-hidden />
                {tm(t, judge.status === "pending" ? LABEL_MSGS.waiting : LABEL_MSGS.writing)}
              </p>
            ) : null}
            {synthesis ? (
              <RenderedMarkdown text={synthesis} running={running} />
            ) : running ? (
              <SkeletonLines lines={5} />
            ) : null}
          </>
        )}
      </RailCard>

      {!notRun ? (
        <RailCard
          title={t("turn.judge.analysis", "Judge’s Analysis")}
          copyLabel={t("turn.judge.copyAnalysis", "Copy judge’s analysis")}
          expandLabel={t("turn.judge.expandAnalysis", "Expand Judge’s Analysis")}
          collapseLabel={t("turn.judge.collapseAnalysis", "Collapse Judge’s Analysis")}
          copyText={verdict}
        >
          {verdict ? (
            <RenderedMarkdown text={verdict} running={running} />
          ) : running ? (
            <SkeletonLines lines={6} />
          ) : null}
          {judge.status === "failed" && judge.text ? (
            <div className="mt-3">
              <ErrorNotice>{judge.error}</ErrorNotice>
            </div>
          ) : null}
        </RailCard>
      ) : null}
    </div>
  );
}

/**
 * Edit (user, 2026-12-17): the last turn only, and only once nothing in it
 * is running — the same gate the ↻ controls use.
 */
function canEditQuestion(turn, isLast, onEditQuestion) {
  if (!isLast || typeof onEditQuestion !== "function" || !String(turn?.question || "").trim()) return false;
  const live = (x) => x?.status === "streaming" || x?.status === "pending";
  return !turn.members.some(live) && !live(turn.judge);
}

/**
 * @param {object} props
 * @param {object} props.turn
 * @param {Map<string, object>} props.modelsById
 * @param {boolean} props.isLast        only the last turn can be acted on (choose / rerun / stop)
 * @param {(memberId: string) => void} props.onStopMember
 * @param {(memberId: string) => void} props.onRerunMember
 * @param {() => void} props.onStopJudge
 * @param {() => void} props.onRerunJudge
 * @param {(text: string) => void} [props.onEditQuestion]  edit the LAST turn's question and run it again
 */
export function CouncilTurn({
  turn,
  modelsById,
  isLast,
  onStopMember,
  onRerunMember,
  onStopJudge,
  onRerunJudge,
  onEditQuestion,
}) {
  const [editing, setEditing] = useState(false);
  const n = Math.min(Math.max(turn.members.length, 2), 4);
  const hasJudge = Boolean(turn.judge);
  const winner = useMemo(() => winnerOf(turn), [turn]);
  const counts = useMemo(() => citationCounts(turn), [turn]);
  const answered = turn.members.filter((m) => m.status === "done").length;

  return (
    <article className="flex flex-col gap-3">
      <div className="flex flex-col items-end gap-1.5">
        {editing && canEditQuestion(turn, isLast, onEditQuestion) ? (
          <RequestEditor
            initialText={turn.question}
            onCancel={() => setEditing(false)}
            onSubmit={(next) => {
              setEditing(false);
              onEditQuestion(next);
            }}
          />
        ) : (
          <>
            <div className="max-w-[80%] whitespace-pre-wrap rounded-2xl bg-request px-4 py-2.5 text-[15px] leading-relaxed text-ink">
              {turn.question}
            </div>
            <div className="flex items-center justify-end gap-0.5 pr-1">
              {canEditQuestion(turn, isLast, onEditQuestion) ? <EditRequestButton onClick={() => setEditing(true)} /> : null}
              <CopyRequest text={turn.question} />
            </div>
          </>
        )}
      </div>

      <div className="flex flex-col gap-3 lg:flex-row lg:items-start">
        <div className={`grid min-w-0 flex-1 grid-cols-1 gap-3 ${(hasJudge ? GRID_WITH_RAIL : GRID_FULL)[n]}`}>
          {turn.members.map((m) => (
            <MemberCard
              key={m.id}
              member={m}
              model={modelsById.get(m.id)}

              isWinner={winner?.id === m.id}
              canAct={isLast}
              onStop={onStopMember}
              onRerun={onRerunMember}
              counts={counts}
              of={answered}
            />
          ))}
        </div>
        {hasJudge ? (
          <aside className="w-full shrink-0 lg:sticky lg:top-4 lg:w-80 xl:w-96">
            <JudgeRail
            judge={turn.judge}
            model={turn.judge ? modelsById.get(turn.judge.model) : null}
            winner={winner}
            winnerModel={winner ? modelsById.get(winner.id) : null}
            canAct={isLast}
            onStop={onStopJudge}
            onRerun={onRerunJudge}
          />
          </aside>
        ) : null}
      </div>
    </article>
  );
}
