"use client";

/**
 * A standing condition of the session, as an INFORMATIONAL panel.
 * ------------------------------------------------------------------
 *
 *     ┌──────────────────────────────────────────────────────────┐
 *     │  (i)  Daily text chat limit reached (5/day) for guest    │
 *     │       access. 0 chats remaining. Sign in for a higher    │  ( Sign in / Sign up )
 *     │       daily limit.                                       │
 *     └──────────────────────────────────────────────────────────┘
 *
 * ⚠️ THIS IS NOT ErrorNotice, AND THE DIFFERENCE IS THE POINT. That one
 * frames a turn that FAILED — a red mark, inside the composer, resolved
 * by Regenerate. This frames a send that cannot happen yet: nothing
 * went wrong, the day's allowance is simply spent or the model is
 * simply not in this plan. Two kinds of message that look alike teach
 * the reader to read neither.
 *
 * ⚠️ TINT AND MARK, NOT A BLOCK OF COLOUR. The panel is a 7–10% wash of
 * --status-info over the surface it sits on, with the hue at full
 * strength only on the mark. Saturated panels read as alarms, which is
 * the opposite of guidance — and because the meaning is also carried in
 * words and in role="status", none of it depends on seeing the colour
 * (it survives greyscale, forced colours and colour-blindness).
 *
 * ⚠️ ONE FRAME, TWO CALLERS, BY CONSTRUCTION. GuestLimitNotice (the
 * daily cap) and ModelLockNotice (premium model, wrong plan) render in
 * the same slot above the composer and mean the same KIND of thing, so
 * they must look identical — two refusals that look unrelated read as
 * two unrelated faults. They used to hold byte-identical class strings
 * in two files and a comment asking the next editor to keep them in
 * step. This is that comment, enforced.
 *
 * ⚠️ IT OWNS NO COPY. Both callers' sentences come from the backend
 * (or are composed by guestLimitMessage), and the test rig asserts on
 * this panel's innerText — so there is deliberately no title, badge
 * word or "Note:" prefix here. Hierarchy comes from the mark, the tint
 * and the spacing instead.
 */

/* The badges below are drawn by hand (see their note); the dismiss X is
   an ordinary stroked glyph with no fill semantics to get wrong, so it
   comes from lucide like every other X in the app. */
import { X } from "lucide-react";
import { useTranslation } from "react-i18next";

/** One ladder for both marks, so they cannot drift apart. */
function badgeSize(compact, small, large) {
  if (compact) return "mt-px h-[14px] w-[14px]";
  if (small) return "mt-px h-4 w-4";
  /* ⚠️ NO TOP MARGIN AT THIS SIZE. The others nudge the mark down to sit
     on the first line's baseline beside the text; the large one is
     CENTRED ABOVE its text, where that nudge is just a crooked icon. */
  if (large) return "h-9 w-9";
  return "mt-0.5 h-[18px] w-[18px]";
}

/**
 * Drawn here rather than taken from lucide for the same reason
 * ErrorNotice draws its own: the mark is a FILLED disc, and lucide's
 * Info strokes its circle in currentColor, which would leave a ring of
 * text colour around the blue.
 */
export function InfoBadge({ compact = false, small = false, large = false }) {
  return (
    <svg viewBox="0 0 20 20" className={`shrink-0 ${badgeSize(compact, small, large)}`} aria-hidden>
      <circle cx="10" cy="10" r="10" className="fill-info" />
      <rect x="9" y="4.5" width="2" height="2" rx="1" className="fill-white" />
      <rect x="9" y="8.5" width="2" height="7" rx="1" className="fill-white" />
    </svg>
  );
}

/*
 * There used to be two tones here: "info" and an amber "warning" for
 * things about to stop working. A failed request is still ErrorNotice.
 *
 * ⚠️ AMBER IS GONE (owner request 2026-12-11): every notice, Compare
 * included, uses the Info style. The "warning" tone and its triangle
 * were removed rather than left to be reused, and a caller still
 * passing tone="warning" falls back to info below — never amber.
 */
const TONES = {
  info: { frame: "border-info-line bg-info-surface", Badge: InfoBadge },
};

/**
 * @param {object} props
 * @param {React.ReactNode} props.children  The sentence. Not ours.
 * @param {"info"} [props.tone]  Which mark and tint. See TONES (info only since 2026-12-11).
 * @param {"md"|"sm"} [props.size]  "sm" is the tighter strip PlanNotice
 *   uses; "md" is what the other notices have always drawn.
 * @param {boolean} [props.compact]  Narrow-column layout: stacked, with
 *   the action at full width. For the Studio sidebar (~304px).
 * @param {React.ReactNode} [props.action]  Optional trailing control —
 *   an <InfoNoticeAction>. Omitted entirely for a reader with nothing
 *   left to buy, rather than rendered disabled.
 *
 * Any other prop (data-* attributes the suites key on) is spread onto
 * the frame.
 */
/**
 * ⚠️ SIZE IS SCOPED TO PlanNotice, NOT APPLIED TO THE FRAME AT LARGE.
 * "md" is what GuestLimitNotice and ModelLockNotice have always drawn
 * and is left exactly as it was; only the credit/upgrade strip asks
 * for "sm". They never share a screen — a capped guest is signed out,
 * and a model lock suppresses the credit notice — so the two sizes
 * cannot be seen side by side.
 */
const SIZES = {
  md: {
    frame: "gap-x-4 gap-y-3 px-4 py-3.5",
    text: "text-[15px]",
    action: "",
  },
  sm: {
    frame: "gap-x-3 gap-y-2 px-3.5 py-2.5",
    text: "text-[13px]",
    /* The action arrives as an element the CALLER built, so the frame
       cannot pass it props — it is restyled through the wrapper. */
    action: "[&>button]:px-3 [&>button]:py-1 [&>button]:text-[12px]",
  },
};

/**
 * The dismiss control, when a caller passes `onDismiss`.
 *
 * ⚠️ OPT-IN, AND MOST NOTICES MUST NOT HAVE IT. A guest at the daily
 * cap or a reader on a locked model is being told why the send in front
 * of them cannot happen; letting them close that leaves the refusal
 * unexplained. Only the low-credit warning is a standing nag the reader
 * may reasonably want out of the way, so only it passes this.
 */
function DismissButton({ onDismiss, small }) {
  const { t } = useTranslation("chat");
  return (
    <button
      type="button"
      onClick={onDismiss}
      data-notice-dismiss="true"
      aria-label={t("notices.dismiss", "Dismiss")}
      title={t("notices.dismiss", "Dismiss")}
      className={`shrink-0 grid place-items-center rounded-full text-faint transition hover:bg-selected hover:text-ink ${
        small ? "h-5 w-5" : "h-6 w-6"
      }`}
    >
      <X className={small ? "h-3 w-3" : "h-3.5 w-3.5"} />
    </button>
  );
}

export function InfoNotice({
  children,
  action = null,
  onDismiss = null,
  tone = "info",
  compact = false,
  size = "md",
  ...rest
}) {
  const { frame, Badge } = TONES[tone] || TONES.info;
  const scale = SIZES[size] || SIZES.md;

  /**
   * ⚠️ COMPACT IS A COLUMN, NOT A SMALLER ROW. In a ~304px sidebar
   * there is no width to put a pill beside a sentence: shrinking the
   * type would only buy a few characters and the button would still
   * squeeze the text into a ribbon. Stacking puts the control at full
   * width directly above Generate, which is the same shape as the
   * button it sits over.
   *
   * [&>button]:w-full rather than a prop on InfoNoticeAction: the
   * action arrives as an element the CALLER built, so the frame
   * cannot pass it anything — and every action in here is a button.
   */
  if (compact) {
    return (
      <div
        role="status"
        data-notice-tone={tone}
        data-notice-compact="true"
        className={`mb-2.5 flex flex-col gap-2 rounded-lg border px-2.5 py-2 ${frame}`}
        {...rest}
      >
        <div className="flex min-w-0 items-start gap-1.5">
          <Badge compact />
          <span className="min-w-0 flex-1 text-[11.5px] leading-snug text-ink">{children}</span>
          {/* Beside the TEXT, not under it: the action below is
              full-width here, and an X stretched across the column
              would read as a second button. */}
          {onDismiss && <DismissButton onDismiss={onDismiss} small />}
        </div>
        {action && (
          <div className="[&>button]:w-full [&>button]:px-3 [&>button]:py-1.5 [&>button]:text-[11.5px]">
            {action}
          </div>
        )}
      </div>
    );
  }

  return (
    <div
      role="status"
      data-notice-tone={tone}
      className={`mb-2 flex flex-wrap items-center justify-between rounded-xl border ${scale.frame} ${frame}`}
      {...rest}
    >
      {/* min-w-0 at both levels: without it a long backend sentence
          stretches the row past the composer instead of wrapping.

          ⚠️ basis-64 IS WHAT MAKES flex-wrap DO ANYTHING. With flex-1
          alone the text column simply SHRANK to make room for the
          button, so at phone width this was a six-line ribbon of
          two-or-three-word lines beside a pill — the row never wrapped
          because it never had to. A 16rem basis is wider than a phone
          can give it, so the button drops to its own line instead.
          Measured at 390px: 176px tall before, 3 lines and ~120px
          after. Desktop is untouched — flex-1 still grows past it. */}
      <div className="flex min-w-0 flex-1 basis-64 items-start gap-3">
        <Badge small={size === "sm"} />
        <span className={`min-w-0 leading-relaxed text-ink ${scale.text}`}>{children}</span>
      </div>
      {/* Grouped with the action so the two stay together when the row
          wraps at phone width — the X following the text column onto
          the second line, away from the button it belongs beside,
          reads as unrelated. */}
      {(action || onDismiss) && (
        <div className="flex shrink-0 items-center gap-2">
          {action && <div className={scale.action}>{action}</div>}
          {onDismiss && <DismissButton onDismiss={onDismiss} small={size === "sm"} />}
        </div>
      )}
    </div>
  );
}

/**
 * The one control an info panel may carry. Same accent pill as before —
 * it is the primary action in the strip and the app's only button
 * style for one.
 */
export function InfoNoticeAction({ children, onClick, ...rest }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="shrink-0 rounded-full bg-accent px-4 py-1.5 text-[13px] font-semibold text-on-accent transition hover:bg-accent-hover"
      {...rest}
    >
      {children}
    </button>
  );
}
