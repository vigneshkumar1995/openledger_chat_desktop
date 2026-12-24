/**
 * The generation card standard: one look for every image and video card.
 * ------------------------------------------------------------------
 * User decision, 2026-12-12: the Agentic video confirmation card is the
 * standard reference for every image and video generation card in Quick
 * Chat, Agentic Chat and Compare. Its pieces live here so each card is
 * built from the same parts instead of copies that drift:
 *
 *   GenerationCard         the frame: rounded box, the warm brand artwork
 *                          (one image per theme), a padded column, and an
 *                          optional footer strip
 *   GenerationCardHeader   the icon tile, the title and a badge slot
 *   GEN_BUTTON             brand-orange primary, frosted secondary
 *   GenerationStatusPill   Ready / Skipped / Stopped
 *   GEN_PILL, GEN_PRICE_PILL  the settings pills and the price
 *   GenerationSwitch       "don't ask again", a checkbox drawn as a switch
 *   GenerationErrorLine    ink words with a red mark
 *   GenerationCreditPanel  the prominent "Not enough credits" panel
 *
 * Users: components/agentic-v2/cards/video-proposal-card.jsx (the
 * reference), not-enough-credits.jsx, media-job-card.jsx; Quick Chat's
 * media-cost-card.jsx, generation-blocked-card.jsx,
 * insufficient-credits-card.jsx, widgets/video-suggestion-widget.jsx; and
 * Compare's image answer cards (components/council/council-turn.jsx).
 *
 * ⚠️ THE CARDS FOLLOW THE PAGE THEME. Two artworks, one per theme (the
 * `block dark:hidden` / `hidden dark:block` pair): the dark one is a
 * near-black-to-orange gradient, the light one cream, and either is
 * illegible behind the other theme's text. The dark one sits under a 40%
 * black scrim so ink text keeps 4.5:1 over its brightest patch.
 *
 * ⚠️ CONTRAST RULES, MEASURED ON THE RENDERED CARDS:
 *   - secondary text is `text-ink/75` (GEN_ON_ART_SOFT), never the muted
 *     token, which falls to ~2.7:1 over the cream's orange patches;
 *   - the primary button is brand orange with NEAR-BLACK words: white on
 *     #f16622 is ~3.2:1, under the 4.5:1 minimum at 14 px;
 *   - danger and brand colours mark icons, never carry sentences: red or
 *     orange text is too faint on the cream artwork.
 *
 * ⚠️ THE ASSET FILENAMES SAY "blocked" — they were added for the refusal
 * card. Renaming would touch committed assets for no behavioural gain.
 *
 * This REPLACES the November shell (GenerationCardShell with a big
 * centred monochrome icon and a near-black pill button); the user moved
 * those cards to this standard on 2026-12-12.
 */

"use client";

import { CircleAlert, Coins } from "lucide-react";

/** The warm brand artwork, light theme. */
export const GEN_ARTWORK_LIGHT = { backgroundImage: "url('/images/generation-blocked-bg-light.webp')" };
/** Dark theme: the artwork under a 40% black scrim (ink text stays readable over its brightest patch). */
export const GEN_ARTWORK_DARK = { backgroundImage: "linear-gradient(rgb(0 0 0 / 0.4), rgb(0 0 0 / 0.4)), url('/images/generation-blocked-bg.webp')" };

/** The two artwork layers. They come FIRST in the frame, light then dark. */
export function GenerationArtwork({ testId }) {
  return (
    <>
      <div aria-hidden className="pointer-events-none absolute inset-0 block bg-cover bg-center dark:hidden" style={GEN_ARTWORK_LIGHT} data-testid={testId} data-gen-artwork="light" />
      <div aria-hidden className="pointer-events-none absolute inset-0 hidden bg-cover bg-center dark:block" style={GEN_ARTWORK_DARK} data-gen-artwork="dark" />
    </>
  );
}

/**
 * The frame's own classes (rounded, bordered, brand-tinted shadow, clipped
 * to its corners). No max-width: each card keeps its own (the video card
 * fills its column, Quick Chat's cards stop at max-w-xl).
 */
export const GEN_CARD_FRAME = "relative isolate w-full min-w-0 overflow-hidden rounded-2xl border border-line bg-raised text-sm text-ink shadow-lg shadow-brand/10";
/** The padded column on the artwork: 16 px on phones, 24 px from sm. */
export const GEN_CARD_BODY = "relative flex flex-col gap-4 p-4 sm:p-6";
/** The centred summary column: the prompt, the settings and every message. */
export const GEN_CENTER = "flex min-w-0 flex-col items-center gap-3 text-center";
/** The footer strip under the column (the "don't ask again" switch). */
export const GEN_FOOTER = "relative flex justify-center border-t border-white/50 bg-white/30 px-4 py-3 sm:px-6 dark:border-white/10 dark:bg-black/25";

/** A frosted panel on the artwork: pills, price, secondary buttons, footer. */
export const GEN_GLASS = "border border-white/70 bg-white/60 dark:border-white/10 dark:bg-white/10";
/** Secondary text on the artwork: ink at 75% (see the contrast rules above). */
export const GEN_ON_ART_SOFT = "text-ink/75";

const BUTTON_CORE =
  "inline-flex items-center justify-center rounded-xl px-5 text-sm transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-transparent disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transition-none [&_svg]:h-4 [&_svg]:w-4";
const PRIMARY_LOOK = "bg-brand font-semibold text-zinc-950 shadow-lg shadow-brand/30 hover:brightness-105 disabled:shadow-none";
const SECONDARY_LOOK = `font-medium text-ink hover:bg-white/80 dark:hover:bg-white/15 ${GEN_GLASS}`;

/**
 * The card's buttons, 44 px tall.
 *   primary          brand orange, near-black words (~5.5:1); full width
 *   secondary        frosted, ink words; full width
 *   secondaryInline  frosted, sized to its words (a lone Stop / Open in studio)
 *   secondaryTall    frosted, full width, two lines (a small label over a
 *                    model name) — grows past 44 px instead of clipping
 */
export const GEN_BUTTON = {
  primary: `${BUTTON_CORE} h-11 w-full gap-2 ${PRIMARY_LOOK}`,
  secondary: `${BUTTON_CORE} h-11 w-full gap-2 ${SECONDARY_LOOK}`,
  secondaryInline: `${BUTTON_CORE} h-11 gap-2 ${SECONDARY_LOOK}`,
  secondaryTall: `${BUTTON_CORE} min-h-11 w-full flex-col gap-0.5 py-2 ${SECONDARY_LOOK}`,
};

/** One setting in the settings row (model, length, shape, quality…). */
export const GEN_PILL = `inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium text-ink ${GEN_GLASS}`;
/** The price in the header. */
export const GEN_PRICE_PILL = "inline-flex items-center gap-1.5 rounded-full border border-white/70 bg-white/75 px-3 py-1.5 text-sm font-medium text-ink dark:border-white/10 dark:bg-black/40";

/**
 * The frame. `footer` renders in the strip under the column; everything
 * else is the column. Extra props (data-*, aria-*, role, onKeyDown) go on
 * the root.
 */
export function GenerationCard({ as: Tag = "section", className = "max-w-full", bodyClassName = "", artworkTestId, footer = null, children, ...rest }) {
  return (
    <Tag data-gen-card="" className={`${GEN_CARD_FRAME} ${className}`} {...rest}>
      <GenerationArtwork testId={artworkTestId} />
      <div className={`${GEN_CARD_BODY} ${bodyClassName}`}>{children}</div>
      {footer ? <div className={GEN_FOOTER}>{footer}</div> : null}
    </Tag>
  );
}

/**
 * The header row: a frosted icon tile in brand orange, the title, and a
 * badge (price or status) pushed right. On a narrow card it wraps: the
 * badge drops to its own line rather than squeezing the title.
 */
export function GenerationCardHeader({ icon: Icon, title, badge = null, testId }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2" data-testid={testId} data-gen-header="">
      <span aria-hidden className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/70 text-brand ring-1 ring-white/70 dark:bg-black/35 dark:ring-white/10">
        {Icon ? <Icon className="h-5 w-5" /> : null}
      </span>
      <div className="min-w-0 grow break-words text-base font-medium leading-snug text-ink">{title}</div>
      {badge ? <div className="ml-auto shrink-0">{badge}</div> : null}
    </div>
  );
}

/**
 * Ready / Skipped / Stopped: a frosted pill with ink words and, for
 * success, a green dot. Not the cards' StatusBadge: its light-green words
 * on a green tint measure ~1.9:1 on the cream artwork.
 */
export function GenerationStatusPill({ tone = "neutral", children, ...rest }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-white/70 bg-white/80 px-3 py-1 text-xs font-medium text-ink dark:border-white/10 dark:bg-black/40" data-tone={tone} {...rest}>
      {tone === "success" ? <span aria-hidden className="h-1.5 w-1.5 shrink-0 rounded-full bg-success" /> : null}
      {children}
    </span>
  );
}

/**
 * A real checkbox drawn as a switch: the input is the track (brand orange
 * when on), the span its knob. `inputProps` reach the input (data hooks).
 */
export function GenerationSwitch({ checked, onChange, children, inputProps = {} }) {
  return (
    <label className={`inline-flex cursor-pointer items-center gap-3 text-sm ${GEN_ON_ART_SOFT}`}>
      <span className="relative inline-flex h-5 w-9 shrink-0">
        <input
          type="checkbox"
          role="switch"
          className="peer m-0 h-5 w-9 cursor-pointer appearance-none rounded-full bg-black/20 transition-colors checked:bg-brand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-transparent motion-reduce:transition-none dark:bg-white/25"
          checked={checked}
          onChange={(e) => onChange(e.target.checked)}
          {...inputProps}
        />
        <span aria-hidden className="pointer-events-none absolute left-0.5 top-0.5 h-4 w-4 rounded-full bg-white shadow-sm transition-transform peer-checked:translate-x-4 motion-reduce:transition-none" />
      </span>
      {children}
    </label>
  );
}

/**
 * A failure, centred: ink words with a red mark (red words are too faint on
 * the cream artwork). `role={null}` inside a card that is itself the alert.
 */
export function GenerationErrorLine({ children, className = "", role = "alert", ...rest }) {
  return (
    <p role={role || undefined} className={`flex items-start justify-center gap-2 text-sm text-ink ${className}`} {...rest}>
      <CircleAlert className="mt-0.5 h-4 w-4 shrink-0 text-danger" aria-hidden />
      <span className="min-w-0">{children}</span>
    </p>
  );
}

/**
 * The prominent "Not enough credits" panel: a red mark in a tinted circle,
 * a bold title, what to do, an optional figures line, and ONE full-width
 * brand-orange button (Top up, or Upgrade for Free accounts). The card
 * that shows it hides its own Generate / Cancel.
 * `buttonProps` reach the button (data hooks); other props go on the panel.
 */
export function GenerationCreditPanel({ title, hint, detail = null, actionLabel, onAction, disabled = false, buttonProps = {}, children = null, ...rest }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-xl border border-danger/35 bg-white/80 px-4 py-4 text-center dark:bg-black/45" data-gen-credit-panel="" {...rest}>
      <span aria-hidden className="flex h-10 w-10 items-center justify-center rounded-full bg-danger/10 text-danger">
        <CircleAlert className="h-5 w-5" />
      </span>
      <div className="flex flex-col gap-1">
        <p className="text-base font-semibold text-ink">{title}</p>
        {hint ? <p className="text-sm text-ink/75">{hint}</p> : null}
        {detail ? <p className="text-xs text-ink/75">{detail}</p> : null}
      </div>
      <button type="button" className={GEN_BUTTON.primary} onClick={onAction} disabled={disabled} {...buttonProps}>
        <Coins aria-hidden />
        {actionLabel}
      </button>
      {children}
    </div>
  );
}
