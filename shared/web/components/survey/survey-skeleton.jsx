/**
 * The loading skeleton of a survey page (reusable): grey blocks where the
 * heading, the step line, the question and its answers will be, so the
 * page keeps its shape while sign-in is checked and the questions load.
 *
 * Pulses only when the reader allows motion (motion-safe). Screen readers
 * hear `label` once, not the blocks.
 */
import { CARD } from "@/components/marketing/lp-kit";

const BLOCK = "rounded-full bg-[#ECE8E3] motion-safe:animate-pulse";

export function SurveySkeleton({ label = "Loading…", rows = 8 }) {
  return (
    <div role="status" aria-busy="true" aria-live="polite" className="w-full">
      <span className="sr-only">{label}</span>
      <div aria-hidden="true">
        {/* the heading and the line under it, centred */}
        <div className="flex flex-col items-center px-1">
          <div className={`${BLOCK} h-7 w-[min(520px,90%)]`} />
          <div className={`${BLOCK} mt-3 h-4 w-[min(440px,80%)]`} />
        </div>

        {/* the survey card: progress, question, two columns of answers, actions */}
        <div className={`${CARD} mt-7 p-[clamp(20px,3.4vw,32px)]`}>
          <div className="flex items-center gap-3">
            <div className="flex flex-1 gap-1.5">
              {[0, 1, 2].map((i) => (
                <div key={i} className="h-1 flex-1 rounded-full bg-[#ECE8E3]" />
              ))}
            </div>
            <div className={`${BLOCK} h-3 w-16`} />
          </div>
          <div className={`${BLOCK} mt-5 h-6 w-[min(380px,80%)]`} />
          <div className="mt-5 grid gap-2 sm:grid-cols-2">
            {Array.from({ length: rows }, (_, i) => (
              <div key={i} className="flex h-11 items-center gap-3 rounded-xl border border-[rgba(11,11,12,.06)] bg-white px-3.5">
                <div className="size-[18px] shrink-0 rounded-full bg-[#ECE8E3] motion-safe:animate-pulse" />
                <div className={`${BLOCK} h-3.5`} style={{ width: `${[62, 48, 70, 40, 56, 34][i % 6]}%` }} />
              </div>
            ))}
          </div>
          <div className="mt-7 flex justify-end border-t border-[rgba(11,11,12,.07)] pt-5">
            <div className={`${BLOCK} h-11 w-[120px]`} />
          </div>
        </div>
      </div>
    </div>
  );
}
