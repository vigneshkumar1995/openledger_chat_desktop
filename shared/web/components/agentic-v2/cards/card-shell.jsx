"use client";

/**
 * The one look every output card shares — the standard output card
 * (owner request, 2026-12-11), taken from the video confirmation card:
 *   surface   rounded-2xl, 1px line border, raised background, text-sm;
 *             16 px padding on phones, 24 px from `sm` up
 *   header    a 20 px icon (brand orange unless a tone says otherwise), the
 *             title at 16 px medium ink, a 14 px muted subtitle, an optional
 *             status pill on the right
 *   body      children, 16 px below the header
 *   actions   a wrapping row 20 px below: ONE primary button, the rest
 *             secondary (bordered) or ghost (text). Cards use CARD_BUTTON
 *             (44 px, 14 px text); the compact BUTTON set stays for the
 *             editors, studios and panels that import it.
 * Theme tokens only (canvas/raised/line/ink/muted/faint/accent/danger), so
 * light and dark both work: the cards follow the theme (the video card is
 * the one that is dark in both). `min-w-0 max-w-full` keeps it inside a
 * phone-wide column; only tables inside scroll sideways. Transitions are off
 * under prefers-reduced-motion. Every button has a visible keyboard focus ring.
 *
 * The root carries `data-card-kind` (what the tests and the timeline key on)
 * and `data-card-shell` (proof a card uses the shell).
 */

import { forwardRef } from "react";

const TONES = {
  accent: "text-brand",
  danger: "text-danger",
  success: "text-success",
  muted: "text-faint",
};

export const CARD_SURFACE = "min-w-0 max-w-full rounded-2xl border border-line bg-raised text-sm text-ink";
export const CARD_PADDING = "p-4 sm:p-6";

/**
 * `flush` drops the padding for media cards (image, post, report) whose
 * picture or tabs run edge to edge; they pad their own sections with
 * CARD_PADDING.
 */
export function CardShell({ kind, icon, title, subtitle, badge, actions, footer, tone = "accent", flush = false, className = "", bodyClassName = "", children, as: Tag = "section", ...rest }) {
  const hasHeader = Boolean(icon || title || subtitle || badge);
  return (
    <Tag data-card-kind={kind} data-card-shell="" className={`${CARD_SURFACE} ${flush ? "overflow-hidden" : CARD_PADDING} ${className}`} aria-label={typeof title === "string" ? title : undefined} {...rest}>
      {hasHeader ? <CardHeader icon={icon} title={title} subtitle={subtitle} badge={badge} tone={tone} /> : null}
      {children != null && children !== false ? <div className={`${hasHeader ? "mt-4" : ""} min-w-0 ${bodyClassName}`}>{children}</div> : null}
      {actions ? <CardActions>{actions}</CardActions> : null}
      {footer || null}
    </Tag>
  );
}

export function CardHeader({ icon: Icon, title, subtitle, badge, tone = "accent" }) {
  return (
    <div className="flex items-start gap-3">
      {Icon ? <Icon className={`mt-0.5 h-5 w-5 shrink-0 ${TONES[tone] || TONES.accent}`} aria-hidden /> : null}
      <div className="min-w-0 flex-1">
        {title ? <div className="break-words text-base font-medium leading-snug text-ink">{title}</div> : null}
        {subtitle ? <div className="mt-1 break-words text-sm text-muted">{subtitle}</div> : null}
      </div>
      {badge ? <div className="shrink-0">{badge}</div> : null}
    </div>
  );
}

export function CardActions({ children, className = "" }) {
  return <div className={`mt-5 flex flex-wrap items-center gap-2 sm:gap-3 ${className}`}>{children}</div>;
}

const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-1 focus-visible:ring-offset-raised";
const BASE = `inline-flex items-center justify-center gap-1.5 rounded-lg text-xs transition motion-reduce:transition-none disabled:cursor-not-allowed disabled:opacity-60 ${FOCUS}`;

/**
 * Compact button classes by role: primary, secondary, ghost, danger. Used by
 * the editors, studios and panels; output cards use CARD_BUTTON below.
 */
export const BUTTON = {
  primary: `${BASE} bg-accent px-3 py-1.5 font-semibold text-on-accent hover:bg-accent-hover`,
  secondary: `${BASE} border border-line px-3 py-1.5 font-medium text-ink hover:bg-selected`,
  ghost: `${BASE} px-2 py-1.5 text-muted hover:bg-selected hover:text-ink`,
  danger: `${BASE} border border-danger px-3 py-1.5 font-medium text-danger hover:bg-selected`,
};

/* Icons inside card buttons are 16 px whatever size their own class says
   (`[&_svg]` outranks a bare `h-3.5`), so no card has to restate it. */
const CARD_BASE = `inline-flex items-center justify-center gap-2 rounded-xl text-sm transition motion-reduce:transition-none disabled:cursor-not-allowed disabled:opacity-50 [&_svg]:h-4 [&_svg]:w-4 ${FOCUS}`;

/**
 * Output-card buttons, matching the video confirmation card: 44 px tall,
 * 14 px text, rounded-xl. Primary is solid (black on light, white on dark),
 * secondary is outlined, ghost is a lighter 36 px text button for inline
 * toolbars (image captions, report headers), danger is outlined red.
 */
export const CARD_BUTTON = {
  primary: `${CARD_BASE} h-11 bg-accent px-5 font-semibold text-on-accent hover:bg-accent-hover`,
  secondary: `${CARD_BASE} h-11 border border-line px-5 font-medium text-ink hover:bg-selected`,
  ghost: `${CARD_BASE} h-9 px-3 text-muted hover:bg-selected hover:text-ink`,
  /** Square ghost for icon-only toolbar buttons — same 36 px height as ghost, so a mixed row lines up. */
  icon: `${CARD_BASE} h-9 w-9 shrink-0 text-muted hover:bg-selected hover:text-ink`,
  danger: `${CARD_BASE} h-11 border border-danger px-5 font-medium text-danger hover:bg-selected`,
};

export const CardButton = forwardRef(function CardButton({ variant = "secondary", className = "", type = "button", ...props }, ref) {
  return <button ref={ref} type={type} className={`${CARD_BUTTON[variant] || CARD_BUTTON.secondary} ${className}`} {...props} />;
});

const BADGE = {
  neutral: "bg-canvas text-muted",
  accent: "bg-accent/15 text-accent",
  success: "bg-success/15 text-success",
  danger: "bg-danger/15 text-danger",
};

/** A status pill (Approved, v2, Draft…), sized like #2's price pill. */
export function StatusBadge({ tone = "neutral", children, ...rest }) {
  return (
    <span className={`inline-flex items-center rounded-full px-3 py-1 text-xs font-medium tabular-nums ${BADGE[tone] || BADGE.neutral}`} {...rest}>
      {children}
    </span>
  );
}
