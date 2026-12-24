/**
 * The live step trail under a text answer that is still being written.
 * ------------------------------------------------------------------
 *     ✓  Routing your request
 *     ✓  Searched for "eth price today"
 *        6 sources
 *     ⟳  Writing the answer
 *
 * ⚠️ IT EARNS ITS SPACE OR IT DOES NOT APPEAR. Most turns call no tool
 * and cite nothing, and for those the header line already says
 * everything there is to say — a rail drawn under every answer would
 * push the text down to repeat it. `trail` (lib/chat/response-stages.js)
 * is false unless the turn actually did something beyond waiting.
 *
 * ⚠️ THE STEPS ARE NOT ANNOUNCED HERE. The header line is already a live
 * region carrying the same stage label, so a second one would read every
 * change twice. This is the visual elaboration of what the header has
 * already said, and is hidden from assistive tech for that reason; the
 * full list is readable afterwards from the work trace.
 *
 * ⚠️ IT STEPS ASIDE THE INSTANT THERE IS TEXT, because its caller
 * (AssistantWorking in thread.jsx) stops rendering it on `hasText` —
 * the same condition the header's label uses. One answer to "is the
 * reader still waiting", so the line and the rail cannot disagree.
 */

"use client";

import { Check, Loader2 } from "lucide-react";
import { useAuiState } from "@assistant-ui/react";
import { responseStage } from "@/lib/chat/response-stages";
import { useElapsedSeconds } from "@/lib/chat/elapsed";
import { StepRow } from "./step-row";

/**
 * What this message is doing right now, and what it has already done.
 *
 * ⚠️ ONE ANSWER, SHARED, BECAUSE TWO COMPONENTS DRAW IT. The header
 * line shows the current stage and this rail shows the same stage plus
 * the steps behind it. Derived separately they would drift, and the
 * drift is invisible until it is on screen — the same reasoning as
 * useMediaGenerationInFlight.
 *
 * The clock is a second `useElapsedSeconds` instance rather than a value
 * threaded down from the header: both seed from the same tick snapshot
 * on the same commit, so they cannot disagree, and the alternative is an
 * argument a future caller could pass wrongly.
 */
export function useResponseStage() {
  /**
   * ⚠️ ONE SELECTOR PER VALUE, each returning a primitive or a stable
   * reference. A selector that builds an object returns a new identity
   * every call and the store compares snapshots by identity — that is an
   * infinite render loop (React error #185), not a performance nicety.
   */
  const running = useAuiState((s) => s.message.status?.type === "running");
  const parts = useAuiState((s) => s.message.content);
  // `custom` is where app data survives assistant-ui's metadata
  // allow-list; its ARRIVAL is the signal, so this stays a boolean.
  const hasModelMetadata = useAuiState((s) => Boolean(s.message.metadata?.custom?.model));
  const { elapsed } = useElapsedSeconds(running);

  return responseStage({
    hasModelMetadata,
    parts,
    // Seconds here, milliseconds there — `elapsed` is null until the
    // first tick, which the stage reads as "no time has passed".
    elapsedMs: elapsed === null ? 0 : elapsed * 1000,
  });
}

export function ResponseSteps() {
  const stage = useResponseStage();

  if (!stage.trail) return null;

  return (
    // data-response-steps: a stable handle for the browser probes, which
    // otherwise have to find this rail by its Tailwind classes. Same
    // reason data-recent-divider exists on the model picker.
    <ul className="mt-1 flex flex-col text-sm" data-response-steps aria-hidden>
      {stage.done.map((step) => (
        <StepRow key={step.id} icon={Check} iconClassName="text-accent" label={step.label}>
          {step.detail ? (
            <span className="mt-0.5 block text-xs text-muted">{step.detail}</span>
          ) : null}
        </StepRow>
      ))}
      {/* The step in progress, always last and never connected onward —
          there is nothing after it yet. */}
      <StepRow
        icon={Loader2}
        iconClassName="animate-spin text-accent"
        label={stage.label}
        last
      />
    </ul>
  );
}
