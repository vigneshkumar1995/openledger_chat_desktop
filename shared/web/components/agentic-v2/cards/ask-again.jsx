"use client";

/**
 * "Ask again" under a card whose offer can't be used any more (a video
 * suggestion or an approval that expired while it waited). It sends the
 * turn's question again (useAskAgain), so the agent makes a fresh card;
 * the stale one stays as it is. Nothing renders where the screen has no
 * retry (team rooms, tool pages): the card's message then stands alone.
 */

import { RotateCcw } from "lucide-react";
import { useTranslation } from "react-i18next";
import { CardSendNotice, useAskAgain } from "./card-actions";
import { CARD_BUTTON } from "./card-shell";

export function AskAgain({ turnId, className = "" }) {
  const { t } = useTranslation("agents");
  const { canAsk, askAgain, asking, asked, notice } = useAskAgain(turnId);
  if (!canAsk) return null;
  return (
    <div className={className}>
      {asked ? null : (
        <button type="button" className={CARD_BUTTON.secondary} onClick={askAgain} disabled={asking} data-testid="ask-again">
          <RotateCcw className="h-3.5 w-3.5" aria-hidden /> {t("cards.askAgain", "Ask again")}
        </button>
      )}
      <CardSendNotice notice={notice} />
    </div>
  );
}
