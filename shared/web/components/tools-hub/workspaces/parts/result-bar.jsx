"use client";

/**
 * The one-row footer under every tool result:
 *
 *   [Copy] [Download] [Continue in chat]
 *
 * ⚠️ IT REPLACED FOUR STACKED ROWS (2026-12-10): the output's own buttons,
 * an "Answered by" line, a divider, then the shell's Continue in chat with
 * a sentence under it — ~170px for two buttons and a caption. The sentence
 * is now the Continue button's tooltip + description.
 *
 * ⚠️ NO MODEL NAME (2026-12-10): tool results never say which model
 * answered. The run still carries `run.model`; it is just not shown.
 *
 * Continue in chat belongs to the SHELL (it needs the run, the submitted
 * inputs and the toast), so the shell hands it down through context and
 * the bar slots it in after the output's own buttons. An output that
 * renders no bar is not an error: the shell sees nobody claimed the slot
 * and shows Continue in chat on its own, as before.
 */

import { createContext, useContext, useLayoutEffect } from "react";

const ResultFooterContext = createContext(null);

/** Shell side: `{ continueNode, claim }`; `claim()` returns its own release. */
export const ResultFooterProvider = ResultFooterContext.Provider;

/** @param {{ children?: React.ReactNode }} props - the output's own action buttons (may be empty) */
export function ResultBar({ children }) {
  const footer = useContext(ResultFooterContext);
  const claim = footer?.claim;
  useLayoutEffect(() => claim?.(), [claim]);
  const continueNode = footer?.continueNode ?? null;
  return (
    <div className="ws-bar">
      {children}
      {continueNode}
    </div>
  );
}
