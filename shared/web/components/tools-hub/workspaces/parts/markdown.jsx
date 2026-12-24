"use client";

import { Suspense, lazy } from "react";

const StreamingMarkdown = lazy(() => import("@/components/agentic-v2/streaming-markdown").then((m) => ({ default: m.StreamingMarkdown })));

/** The chat's Markdown renderer (KaTeX math, highlighted code), loaded only when a result has text. */
export function Markdown({ text, running = false }) {
  return (
    <div className="ws-md min-w-0 max-w-full overflow-x-auto">
      <Suspense fallback={<p className="whitespace-pre-wrap">{text}</p>}>
        <StreamingMarkdown text={text} running={running} />
      </Suspense>
    </div>
  );
}
