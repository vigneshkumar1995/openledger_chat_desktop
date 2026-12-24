/**
 * The chat's markdown renderer, for text that has no message behind it.
 * ------------------------------------------------------------------
 * `MarkdownText` reads its text from assistant-ui's message-part
 * context, which only exists inside a thread. Three surfaces have rich
 * model output and no message to read it from:
 *
 *   Compare          components/council/council-turn.jsx
 *   Agentic chat     components/agentic-chat/agentic-chat-screen.jsx
 *   Shared links     app/share/[id]/page.js
 *
 * `TextMessagePartProvider` supplies that context from a plain string,
 * so all three get the SAME renderer, the same preprocess chain and the
 * same widget registry as Classic Chat. No fork: a widget added to chat
 * appears on every one of them the same day.
 *
 * ⚠️ THIS WAS `CouncilMarkdown`, AND THE RENAME IS THE POINT. Under the
 * old name it had already quietly become the general renderer — agentic
 * chat imported it too — while the share page, not knowing to look in
 * components/council/ for it, rendered `whitespace-pre-wrap` text
 * instead. Reported 2026-11-23: a chart that renders in Classic Chat
 * arrived through a share link as its raw ```chart JSON, and so did
 * every heading, table and formula.
 *
 * ⚠️ WIDGETS ARE FENCES, NOT TOOLS, WHICH IS WHY NOTHING SERVER-SIDE
 * EVER HAD TO CHANGE. WIDGET_PROMPT lives in SYSTEM_PROMPT, so models
 * were already emitting these blocks on every surface; and `toShareable`
 * stores the whole markdown verbatim, fences included. The gap has only
 * ever been on the rendering side.
 *
 * ⚠️ WHAT RENDERS OUTSIDE A THREAD IS THE WIDGETS' OWN BUSINESS. The two
 * that can act on the chat — suggestions and the video-suggestion card —
 * already test `s.optional.thread` and degrade themselves: suggestions
 * become unclickable text, and the video card withholds its action row.
 * Nothing here needs to know which surface it is on.
 */

"use client";

import { TextMessagePartProvider } from "@assistant-ui/react";
import { MarkdownText } from "@/components/chat/markdown-text";

/**
 * @param {object} props
 * @param {string} props.text
 * @param {boolean} [props.running]  still streaming — widgets hold their
 *   last usable payload while this is true rather than flickering
 *   through every half-formed JSON state. Always false on a shared page,
 *   which is a finished conversation.
 * @param {number} [props.throttleMs]  while running, hand the revealed text
 *   to the parser at most this often (the last of it always lands at once).
 *   0 / absent = every animation frame, as before.
 */
export function RenderedMarkdown({ text, running = false, throttleMs = 0 }) {
  if (!text) return null;
  return (
    <div className="text-[15px] leading-relaxed text-ink">
      <TextMessagePartProvider text={text} isRunning={running}>
        <MarkdownText smooth={smoothFor(throttleMs)} />
      </TextMessagePartProvider>
    </div>
  );
}

/** One options object per value, so the primitive's props stay the same object. */
const SMOOTH = new Map();
function smoothFor(ms) {
  if (!(ms > 0)) return undefined;
  if (!SMOOTH.has(ms)) SMOOTH.set(ms, Object.freeze({ minCommitMs: ms }));
  return SMOOTH.get(ms);
}
