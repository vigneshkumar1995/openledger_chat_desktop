/**
 * A failed turn, as a notice rather than as a reply.
 * ------------------------------------------------------------------
 *
 *     ┌────────────────────────────────────────────────┐
 *     │  (!)  GLM 5.3 is currently overloaded. Please   │
 *     │       try again in a few minutes.               │
 *     └────────────────────────────────────────────────┘
 *
 * ⚠️ WHY A FRAME AT ALL. Failures are persisted as ordinary message
 * TEXT, so once a conversation is reloaded the apology is rendered by
 * the same markdown pipeline as a real answer — indistinguishable from
 * the assistant having said it. The frame is what restores the
 * distinction the storage format threw away, and it is drawn from the
 * SAME failure flag the action row reads, so the card and the buttons
 * cannot disagree about whether a turn failed.
 *
 * ⚠️ NEUTRAL PANEL, COLOUR ON THE MARK ONLY. The obvious treatment is a
 * red panel, and it is the wrong one here: these appear inline in a
 * conversation, a red block reads as an emergency, and a retryable
 * hiccup is not one. The hue sits on the badge, which is enough to state
 * the status — and the status is also stated in words, so the meaning
 * never depends on seeing the colour (it survives greyscale, forced
 * colours and colour-blindness).
 *
 * ⚠️ NO DISMISS CONTROL, DELIBERATELY. A failed turn is not a toast: it
 * IS the assistant's message for that turn, it persists in history, and
 * Regenerate on the action row is what resolves it. A close button would
 * offer to hide a row that comes straight back on the next reload.
 */

"use client";

import { isWarningFailure } from "@/lib/chat/generic-error";

/**
 * Compare's in-card warning mark: InfoBadge's disc and size, in yellow.
 * ------------------------------------------------------------------
 * ⚠️ THE ONE EXCEPTION TO "NO AMBER UI" (owner, 2026-12-16). Everything
 * else stays blue, which is why this is drawn here and the shared
 * InfoBadge is untouched. Only Compare renders the in-card layout
 * (`inCard`), so this colour never reaches Classic Chat or any other
 * notice. Listed by name in no-amber-ui.test.jsx.
 *
 * ⚠️ THE GLYPH IS NEAR-BLACK, NOT WHITE: white on #f5a623 is about 2:1
 * and unreadable; near-black is about 10:1, in both themes.
 */
function CompareWarningBadge() {
  return (
    <svg viewBox="0 0 20 20" className="h-9 w-9 shrink-0" aria-hidden data-compare-warning-badge="">
      <circle cx="10" cy="10" r="10" className="fill-warning" />
      <rect x="9" y="4.5" width="2" height="2" rx="1" className="fill-zinc-950" />
      <rect x="9" y="8.5" width="2" height="7" rx="1" className="fill-zinc-950" />
    </svg>
  );
}

/**
 * Drawn here rather than taken from lucide because the mark is a FILLED
 * disc: lucide's CircleAlert strokes its circle in currentColor, so
 * filling it leaves a ring in the text colour around the red.
 */
function AlertBadge() {
  return (
    <svg viewBox="0 0 20 20" className="mt-0.5 h-[18px] w-[18px] shrink-0" aria-hidden>
      <circle cx="10" cy="10" r="10" className="fill-danger" />
      <rect x="9" y="4.5" width="2" height="7" rx="1" className="fill-white" />
      <rect x="9" y="13.5" width="2" height="2" rx="1" className="fill-white" />
    </svg>
  );
}

/**
 * Two failures are shown as WARNINGS rather than errors: a prompt
 * declined on content grounds, and a failure whose cause could not be
 * identified. Both carry one fixed sentence, and isWarningFailure
 * recognises it.
 *
 * ⚠️ DETECTED FROM THE TEXT, NOT PASSED IN, so this lands on every
 * Compare card — member and judge alike — without editing any of them,
 * and without a `tone` that one caller forgets. A caller that knows
 * better can still say so explicitly.
 *
 * ⚠️ AND IT SURVIVES A RELOAD. A failure is persisted as ordinary
 * message text; a severity threaded through the live stream would be
 * gone on refresh, so the same turn would be amber before a reload and
 * red after it.
 *
 * ⚠️ BUT ONLY INSIDE A CARD — `inCard` IS WHAT ASKS FOR IT, AND THAT IS
 * A DELIBERATE RETREAT FROM "lands at every call site". It landed at
 * every call site, Classic Chat included, and in a conversation it was
 * wrong: the centred layout below is sized to fill a model card, so in
 * the thread it spread a lone triangle and a centred sentence across
 * the full width of the column with nothing around it, where every
 * other failure is a compact framed row. Classic Chat shows ONE
 * treatment for every failure — the framed error — and the
 * warning/error split is a Compare distinction, where the cards sit
 * side by side and the reader is comparing their outcomes.
 */
export function ErrorNotice({ children, tone, inCard = false }) {
  const warn =
    inCard && (tone === "warning" || (tone !== "error" && isWarningFailure(children)));

  /* ⚠️ THE SAME BLUE ⓘ DISC InfoNotice DRAWS, IMPORTED RATHER THAN
     REDRAWN. It was an amber triangle until the owner asked for every
     amber UI to use the Info style (2026-12-11). The glyph (i vs !) and
     the missing frame still separate it from this file's error disc. */

  /**
   * ⚠️ THE WARNING HAS NO FRAME, AND THAT IS THE WHOLE POINT OF THE
   * SECOND LAYOUT. An amber box inside a model card is a panel within a
   * panel: two borders and two tints a few pixels apart, competing for
   * the same edge. These warnings fill a card that is already a frame,
   * so the mark and the sentence are centred in the space the card
   * gives them and nothing is drawn around them.
   *
   * The error keeps its frame: it appears inline in a conversation,
   * where there is no card around it and the border is what separates
   * the apology from the assistant's own prose.
   *
   * ⚠️ WHICH IS ALSO WHY THIS BRANCH IS NOW OPT-IN. "There is a card
   * around it" was always the premise, and it was never true in Classic
   * Chat — the thread has no card, so this layout took the full width
   * of the column and centred a sentence in it with no border to
   * explain the whitespace. `inCard` makes the premise something the
   * caller states rather than something this file assumes.
   */
  if (warn) {
    return (
      <div
        role="status"
        data-notice-kind="warning"
        /*
          ⚠️ `h-full` + `justify-center` IS WHAT CENTRES IT VERTICALLY,
          and both halves are needed. A Compare card's body is
          `flex-1 overflow-y-auto` — a definite height — so filling it is
          what gives `justify-center` any free space to distribute;
          without the height the notice hugged its own content and sat
          at the top of a tall card with the space below it.

          ⚠️ AND `my-1` HAD TO GO WITH IT. 100% height plus a vertical
          margin is taller than the parent, which in a scrolling body
          means a few stray pixels of scrollbar on a card that has
          nothing to scroll.

          Where the parent has NO definite height — a chat thread, the
          wrapper used when a card shows images AND an error — `h-full`
          resolves to auto and this lays out exactly as it did before.
        */
        className="flex h-full min-h-0 flex-col items-center justify-center gap-3 px-4 py-6 text-center text-[15px] text-muted"
      >
        <CompareWarningBadge />
        {/* A measure, so the sentence breaks into balanced centred lines
            rather than one long ragged one in a wide card.

            ⚠️ `whitespace-pre-line`, SO THE WRITTEN BREAK SURVIVES. The
            content-refusal sentence is two lines on purpose — the fact,
            then the instruction — and without this the break collapses
            and where it lands depends on how wide the card happens to
            be. `pre-line` keeps the author's newline and still wraps
            long lines normally. */}
        <span className="max-w-[42ch] whitespace-pre-line leading-relaxed">{children}</span>
      </div>
    );
  }

  return (
    <div
      role="status"
      data-notice-kind="error"
      className="my-1 flex items-start gap-3 rounded-xl border border-line bg-raised px-4 py-3.5 text-[15px] text-muted"
    >
      <AlertBadge />
      {/* min-w-0 lets a long provider message wrap inside the frame
          instead of stretching it past the thread's width.

          ⚠️ `whitespace-pre-line` FOR THE SAME REASON THE CENTRED
          LAYOUT HAS IT: the content-refusal sentence is two lines on
          purpose — the fact, then the instruction — and this is now the
          layout Classic Chat draws it in. The LIVE path already kept
          the break (its own span sets `whitespace-pre-wrap`); without
          this the RESTORED one collapsed it, so the same turn read as
          two lines until the page was reloaded. JSX has already
          collapsed the source newlines in the composer notices below,
          so this changes nothing for them. */}
      <span className="min-w-0 whitespace-pre-line leading-relaxed">{children}</span>
    </div>
  );
}
