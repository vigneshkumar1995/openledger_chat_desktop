"use client";

/**
 * A streaming answer's Markdown, re-parsed at most every STREAM_RENDER_MS
 * (the renderer re-parses the whole text each time, so a 3,000-word answer
 * must not be parsed on every token). Shared by the chat's turn body and
 * the tool pages' inline result; kept apart from turn-body.jsx so a page
 * that only shows text doesn't load the chat's cards with it.
 */

import { memo, useEffect, useRef, useState } from "react";
import { RenderedMarkdown } from "@/components/chat/rendered-markdown";

/** How often a streaming answer is handed to the markdown parser (it re-parses the whole text each time). */
export const STREAM_RENDER_MS = 80;

/**
 * `text` at most every `ms` while `running` (the latest text always lands
 * within `ms`); the moment it stops running, `text` itself, so the final
 * answer is never late.
 */
export function useThrottledText(text, running, ms = STREAM_RENDER_MS) {
  const [shown, setShown] = useState(text);
  const lastAt = useRef(0);
  useEffect(() => {
    if (!running) {
      lastAt.current = 0;
      return undefined;
    }
    if (text === shown) return undefined;
    const wait = lastAt.current + ms - Date.now();
    const show = () => {
      lastAt.current = Date.now();
      setShown(text);
    };
    if (wait <= 0) {
      show();
      return undefined;
    }
    const timer = setTimeout(show, wait);
    return () => clearTimeout(timer);
  }, [text, running, shown, ms]);
  if (!running) return text;
  // A shorter or different text (a reset) is never held back behind the throttle.
  return text.startsWith(shown) ? shown : text;
}

/** The answer's markdown; while streaming, re-parsed at most every STREAM_RENDER_MS. */
export const StreamingMarkdown = memo(function StreamingMarkdown({ text, running }) {
  const shown = useThrottledText(text, running);
  return <RenderedMarkdown text={shown} running={running} throttleMs={running ? STREAM_RENDER_MS : 0} />;
});
