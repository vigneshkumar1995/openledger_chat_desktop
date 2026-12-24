"use client";

/**
 * The end of a survey (reusable): a title, a line, and one way onward.
 * The text and the link come from the caller.
 */
import Link from "next/link";
import { useEffect, useRef } from "react";
import { BTN_INK } from "@/components/marketing/lp-kit";
import { QUESTION_TITLE } from "./survey-styles";

export function SurveyThanks({ title, body, actionLabel, actionHref, fullReload = false }) {
  const ref = useRef(null);
  useEffect(() => ref.current?.focus(), []);
  return (
    <div className="text-center" role="status">
      <span aria-hidden="true" className="mx-auto mb-4 grid size-10 place-items-center rounded-full bg-[#0B0B0C] text-white">
        <svg viewBox="0 0 16 16" className="size-[18px]" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M3.5 8.5l3 3 6-7" />
        </svg>
      </span>
      <h2 ref={ref} tabIndex={-1} className={QUESTION_TITLE}>
        {title}
      </h2>
      {body && <p className="mx-auto mt-3 max-w-[60ch] text-[15px] leading-relaxed text-[#55524E]">{body}</p>}
      {actionHref &&
        (fullReload ? (
          /* A full page load, not a client-side one: the next page then
             reads everything (the session, the subscription) fresh. */
          <a href={actionHref} className={`${BTN_INK} mt-7`}>
            {actionLabel}
          </a>
        ) : (
          <Link href={actionHref} className={`${BTN_INK} mt-7`}>
            {actionLabel}
          </Link>
        ))}
    </div>
  );
}
