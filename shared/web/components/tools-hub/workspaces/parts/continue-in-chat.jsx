"use client";

import { useId, useState } from "react";
import { MessageSquare } from "lucide-react";
import { useTranslation } from "react-i18next";
import { continueInChat, continuePayload } from "@/lib/tools-hub/client/continue";
import { useDeps } from "../deps";

/**
 * After a result: open Agentic Chat with it in the message box (and attached), without sending anything.
 * Just the button — it sits in the result's one-row footer (parts/result-bar.jsx). The explanation that
 * used to be a line under it is its tooltip and its accessible description.
 */
export function ContinueInChat({ run, tool, submitted, toast }) {
  const { t } = useTranslation("tools");
  const { fetch, navigate } = useDeps();
  const hint = t("tools:result.continueHint", "Opens Agentic Chat with this result ready to ask about. Nothing is sent until you press Send.");
  const [busy, setBusy] = useState(false);
  const hintId = useId();
  const payload = continuePayload(run, tool, submitted);
  if (!payload) return null;

  const go = async () => {
    setBusy(true);
    const { ok } = await continueInChat(payload, { fetch, navigate });
    if (!ok) {
      setBusy(false);
      toast?.(t("tools:result.continueBlocked", "Your browser blocked saving this for the chat. Allow site storage and try again."));
    }
  };

  return (
    <>
      <button type="button" className="ws-btn ws-btn-sm ws-continue" onClick={go} disabled={busy} title={hint} aria-describedby={hintId}>
        <MessageSquare className="h-4 w-4" aria-hidden /> {busy ? t("tools:result.continueOpening", "Opening the chat…") : t("tools:result.continue", "Continue in chat")}
      </button>
      <span id={hintId} className="sr-only">
        {hint}
      </span>
    </>
  );
}
