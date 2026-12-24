/**
 * Shared classes for the survey components (components/survey), in the
 * marketing pages' look (components/marketing/lp-kit.jsx): white rows on
 * the warm page, the orange accent for what is picked.
 */
import { INK, INK2, INK3, LINE2 } from "@/components/marketing/lp-kit";

export const QUESTION_TITLE = `font-(family-name:--lp-font-tight) text-[clamp(20px,2vw,23px)] font-normal leading-[1.25] tracking-[-0.02em] ${INK} [text-wrap:balance] outline-none`;
export const HINT = `mt-1.5 text-[13.5px] ${INK3}`;

/** A choice row: the whole row is the label, so the whole row is the target. */
export const OPTION_ROW = [
  /* rounded-xl, smaller than the card's 22px: a row is a part of the card, not a card. */
  "flex h-full min-h-11 cursor-pointer items-center gap-3 rounded-xl border bg-white px-3.5 py-2.5 text-[14.5px] leading-snug",
  INK,
  "transition-[border-color,background-color,box-shadow] duration-150",
  "border-[rgba(11,11,12,.1)] hover:border-[rgba(11,11,12,.22)]",
  "has-[:checked]:border-[#F97316] has-[:checked]:bg-[#FFF7F0] has-[:checked]:shadow-[0_0_0_1px_#F97316]",
  "has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-[#F97316]",
].join(" ");

/** The native control, kept (keyboard, screen readers) and tinted. */
/* [color-scheme:light]: in the app's dark theme the native controls would
   otherwise draw dark (filled-looking) circles on this light page. */
export const CONTROL = "size-[18px] shrink-0 cursor-pointer accent-[#F97316] [color-scheme:light] focus:outline-none";

export const FIELD = [
  "block w-full rounded-xl border bg-white px-3.5 py-3 text-[14.5px] leading-relaxed",
  INK,
  LINE2,
  "placeholder:text-[#A7A29C] focus:border-[#F97316] focus:outline-none focus:shadow-[0_0_0_1px_#F97316]",
].join(" ");

export const COUNTER = `mt-1.5 text-right text-[12.5px] tabular-nums ${INK3}`;
export const COUNTER_OVER = "mt-1.5 text-right text-[12.5px] tabular-nums text-[#C2410C]";
export const STEP = `shrink-0 text-[12.5px] font-medium tabular-nums ${INK2}`;

/* The progress bar: one segment per step, filled orange up to the current one. */
export const PROGRESS_SEGMENT = "h-1 flex-1 rounded-full motion-safe:transition-colors motion-safe:duration-300";
export const PROGRESS_DONE = "bg-[#F97316]";
export const PROGRESS_TODO = "bg-[#ECE8E3]";
