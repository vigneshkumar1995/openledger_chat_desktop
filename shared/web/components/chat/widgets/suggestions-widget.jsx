/**
 * Suggestions widget — ```suggestions
 *
 *   ["Chennai's weather right now?", "Crypto tax rules in India, as a table"]
 *
 * Also accepts `{ "items": [...] }`, and objects with a `label`/`text`
 * key, because models reach for all three.
 *
 * The follow-ups an answer offers, as things the reader can CLICK rather
 * than retype:
 *
 *     ↳ Chennai's weather right now?
 *     ↳ Crypto tax rules in India, as a table
 *
 * ⚠️ WHY A FENCE AND NOT A PARSE OF THE PROSE. Models already end
 * answers with "Want me to…?" followed by a bulleted list, and turning
 * trailing bullets into buttons was the obvious shortcut. It is also
 * wrong: an answer's last list is just as often steps, options or
 * findings, and a list of FACTS rendered as clickable prompts invites
 * the reader to "ask" something the model was stating. The fence says
 * which lines are offers and which are content, and nothing has to
 * guess.
 *
 * ⚠️ NOT IN `NEEDS_SOURCE`, deliberately. The unverified label exists
 * for widgets that assert something about the world; a suggestion
 * asserts nothing — it is a question the reader may choose to ask.
 */

"use client";

import { ThreadPrimitive, useAuiState } from "@assistant-ui/react";
import { CornerDownRight } from "lucide-react";
import { text } from "@/lib/chat/widgets/parse";

/**
 * Four is the ceiling because these compete with the answer above them.
 * A model that offers eight follow-ups has written a menu, not an
 * answer, and a menu pushes the reply off the screen.
 */
const MAX_ITEMS = 4;
/** Long enough for a real question, short enough to stay on one line. */
const MAX_LENGTH = 160;

/**
 * The payload, reduced to the lines worth showing.
 *
 * Deduped because a model that repeats a suggestion renders two
 * identical rows, which read as two different questions until you look.
 */
function itemsOf(data) {
  const raw = Array.isArray(data)
    ? data
    : Array.isArray(data?.items)
      ? data.items
      : [];

  const out = [];
  const seen = new Set();
  for (const entry of raw) {
    const source =
      typeof entry === "string" ? entry : (entry?.label ?? entry?.text ?? entry?.prompt ?? "");
    const label = text(source, MAX_LENGTH).trim();
    if (!label) continue;
    const key = label.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(label);
    if (out.length === MAX_ITEMS) break;
  }
  return out;
}

export function SuggestionsWidget({ data }) {
  // undefined outside a thread (Council), the runtime inside one (chat).
  const inThread = useAuiState((s) => s.optional.thread) !== undefined;
  const items = itemsOf(data);
  // An empty list is not an error — a fence that streamed in with
  // nothing usable simply shows nothing, rather than an empty frame.
  if (items.length === 0) return null;

  return (
    <div className="ethos-widget my-3 flex flex-col items-start gap-0.5">
      {items.map((label) => (
        /**
         * ⚠️ `send` IS ON. These are complete questions the reader chose
         * by clicking; dropping them into the composer for a second
         * confirmation would make the click mean "type this for me",
         * which is not what a suggestion offers. The starter pills on
         * the empty screen use send={false} for the opposite reason —
         * those are openings ("Brainstorm ideas for ") that are
         * meant to be finished by hand.
         */
        /*
          ⚠️ ONLY CLICKABLE WHERE THERE IS A THREAD TO SEND INTO. The same
          markdown now renders in Council cards, which live outside any
          thread — ThreadPrimitive.Suggestion threw there ("the current
          scope does not have a 'thread' property") and took every card
          in the turn down with it. Without a thread the suggestion is
          still worth showing, just not worth clicking.
        */
        inThread ? (
          <ThreadPrimitive.Suggestion
            key={label}
            prompt={label}
            send
            className="group -ml-1 inline-flex max-w-full items-start gap-2 rounded-lg px-1.5 py-1 text-left text-sm text-muted transition-colors hover:bg-selected hover:text-ink"
          >
            {/* mt-0.5 sits the arrow on the first line of a wrapped
                question rather than in the middle of the block. */}
            <CornerDownRight className="mt-0.5 h-3.5 w-3.5 shrink-0 text-faint" aria-hidden />
            <span className="min-w-0">{label}</span>
          </ThreadPrimitive.Suggestion>
        ) : (
          <span
            key={label}
            className="-ml-1 inline-flex max-w-full items-start gap-2 rounded-lg px-1.5 py-1 text-left text-sm text-muted"
          >
            <CornerDownRight className="mt-0.5 h-3.5 w-3.5 shrink-0 text-faint" aria-hidden />
            <span className="min-w-0">{label}</span>
          </span>
        )
      ))}
    </div>
  );
}
