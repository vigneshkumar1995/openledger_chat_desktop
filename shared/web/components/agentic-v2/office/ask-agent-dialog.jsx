"use client";

/**
 * "Ask the agent to address comments" (R2 O3). The agent works in Agentic
 * Chat, so this shows the prepared message (editable), copies it, and
 * opens a new chat in another tab where it can be pasted and sent. The
 * agent then makes a proposed new version in the chat (its document card
 * opens back here). The new chat finds the message in its message box
 * (lib/agentic-v2/office-ask.js); copying is the fallback.
 */

import { useState } from "react";
import { Check, Copy, ExternalLink } from "lucide-react";
import { useTranslation } from "react-i18next";
import { AGENTIC_CHAT_PATH } from "@/lib/agentic-chat/constants";
import { BUTTON } from "../cards/card-shell";
import { Modal } from "../modal";
import { OFFICE_ASK_PARAM, putOfficeAsk } from "@/lib/agentic-v2/office-ask";

export { OFFICE_ASK_KEY } from "@/lib/agentic-v2/office-ask";

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

export function AskAgentDialog({ message, onClose, open: openTab = (href) => window.open(href, "_blank", "noopener") }) {
  const { t } = useTranslation("agents");
  const [text, setText] = useState(message);
  const [copied, setCopied] = useState(null);

  async function copy() {
    setCopied((await copyText(text)) ? "yes" : "no");
  }
  async function go() {
    const handedOff = putOfficeAsk(text);
    // Copied too, in case the new chat can't read it (storage blocked, or more than 2 minutes before it opens).
    const ok = await copyText(text);
    setCopied(handedOff ? "opened" : ok ? "opened-copied" : "no");
    openTab(handedOff ? `${AGENTIC_CHAT_PATH}?ask=${OFFICE_ASK_PARAM}` : AGENTIC_CHAT_PATH);
  }

  return (
    <Modal title={t("office.askAgent.title", "Ask the agent to address comments")} onClose={onClose} testId="ask-agent-dialog" wide>
      <p className="mb-2 text-sm text-muted">{t("office.askAgent.intro", "This message goes to the agent in a new chat. It will read the comments, make the changes and give you a new version to look at. Nothing changes here until you open and save it.")}</p>
      <textarea value={text} onChange={(e) => setText(e.target.value)} rows={8} aria-label={t("office.askAgent.messageLabel", "Message to the agent")} className="mb-3 w-full resize-y rounded-lg border border-line bg-canvas px-2.5 py-1.5 text-sm text-ink outline-none focus:border-accent" data-testid="ask-agent-message" />
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={BUTTON.primary} onClick={go} data-testid="ask-agent-open">
          <ExternalLink className="h-3.5 w-3.5" aria-hidden /> {t("office.askAgent.open", "Open in Agentic Chat")}
        </button>
        <button type="button" className={BUTTON.secondary} onClick={copy}>
          {copied === "yes" ? <Check className="h-3.5 w-3.5" aria-hidden /> : <Copy className="h-3.5 w-3.5" aria-hidden />} {t("office.askAgent.copy", "Copy message")}
        </button>
        {copied === "yes" ? <span className="text-xs text-muted">{t("office.askAgent.copied", "Copied.")}</span> : null}
        {copied === "opened" ? <span className="text-xs text-muted" data-testid="ask-agent-opened">{t("office.askAgent.opened", "A new chat opened with this in its message box. Check it and send.")}</span> : null}
        {copied === "opened-copied" ? <span className="text-xs text-muted">{t("office.askAgent.openedCopied", "A new chat opened. Paste the copied message there and send.")}</span> : null}
        {copied === "no" ? <span className="text-xs text-danger">{t("office.askAgent.copyFailed", "Couldn’t copy. Select the text and copy it yourself.")}</span> : null}
      </div>
    </Modal>
  );
}
