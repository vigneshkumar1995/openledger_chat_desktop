"use client";

/*
 * The Soul chat's own text: its greeting before and after the first message,
 * and the starter taps of a new chat.
 * Who the Soul is lives in the header (avatar, name pill and its info pop-up,
 * soul-info-dialog.jsx), so neither state repeats the profile here.
 */

import { ASSISTANT_ROOT_CLASS } from "./thread-view";

/** A started chat: the greeting as the Soul's first message, plain like its other replies. */
export function SoulGreeting({ soul }) {
  const opening = soul?.opening_message || "";
  if (!opening) return null;
  return (
    <div className={ASSISTANT_ROOT_CLASS} data-testid="soul-opening-bubble">
      <p className="whitespace-pre-wrap text-[15px] leading-relaxed text-ink" data-testid="soul-opening">
        {opening}
      </p>
    </div>
  );
}

/**
 * A new chat: the greeting is the centrepiece, set large and centred (left
 * aligned when long), then up to three starters. `showStarters` is false
 * once the user has chatted with this Soul before: they know how to start.
 */
export function SoulChatEmpty({ soul, onStarter, startersDisabled, showStarters = true }) {
  const opening = soul?.opening_message || "";
  const long = opening.length > 180;
  const taps = showStarters ? (soul?.starters || []).filter((s) => typeof s === "string" && s.trim()).slice(0, 3) : [];
  return (
    <div className="mx-auto flex w-full max-w-xl flex-1 flex-col items-center justify-center px-4 py-12" data-testid="soul-empty">
      {opening ? (
        <p
          className={`whitespace-pre-wrap text-pretty text-[clamp(18px,2vw,22px)] leading-snug tracking-[-0.01em] text-ink ${long ? "text-left" : "text-center"}`}
          data-testid="soul-opening"
        >
          {opening}
        </p>
      ) : null}
      {taps.length ? (
        <div className="mt-6 flex flex-wrap justify-center gap-2" data-testid="soul-starters">
          {taps.map((st) => (
            <button
              key={st}
              type="button"
              disabled={startersDisabled}
              onClick={() => onStarter?.(st)}
              className="rounded-full border border-line bg-raised px-3 py-1.5 text-sm text-ink hover:bg-selected disabled:opacity-50"
              data-testid="soul-starter"
            >
              {st}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
