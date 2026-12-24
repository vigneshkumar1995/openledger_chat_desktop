"use client";

/**
 * Agentic Chat as the default chat. For a signed-in member whose plan
 * includes Agentic Chat (Pro and above), and only while the flag is on:
 *   - New Chat opens Agentic Chat;
 *   - the sidebar leads with "Quick Chat" (/chat), then Compare,
 *     then "Agentic Chat", which starts a new agentic chat. No row is called
 *     "New Chat" there, since it would open Agentic Chat without saying so.
 * Everyone else keeps the regular chat exactly as before. Until the plan is
 * known nothing changes, so a free member never sees a flash of the gate.
 *
 * ⚠️ NOTHING HERE REDIRECTS (user, 2026-12-13). The bare /chat used to move
 * these members on to Agentic Chat (DefaultChatRedirect); that was removed.
 * Only what a click does differs — a URL always opens the page it names.
 */

import { useSendGate } from "@/lib/chat/send-gate";
import { useUserPlan } from "@/lib/chat/plan-store";
import { canUseAgenticChat } from "@/lib/agentic-chat/eligibility";
import { isAgenticDefaultEnabled } from "./flags";

/* Plain /chat (2026-12-13). It was "/chat?classic=1" only so the removed
   redirect would let it through; the parameter meant nothing else. */
export const CLASSIC_CHAT_HREF = "/chat";

/** Window event: New Chat pressed while Agentic Chat is open. */
export const AGENTIC_NEW_CHAT_EVENT = "agentic-v2:new-chat";

/** Pure: is Agentic Chat this member's default chat right now? */
export function agenticIsDefault({ flag, signedIn, plan, status }) {
  // Only a LOADED plan counts: before that (and on a failed lookup) the
  // plan store reports a "pro" guess, which must not send a free member on.
  return Boolean(flag && signedIn && status === "ready" && plan && canUseAgenticChat(plan));
}

export function useAgenticDefault() {
  const { signedIn } = useSendGate();
  const { displayPlan, status } = useUserPlan();
  return agenticIsDefault({ flag: isAgenticDefaultEnabled(), signedIn, plan: displayPlan, status });
}

/**
 * The sidebar's main rows for a member whose default chat is Agentic Chat:
 * `classicItem` takes New Chat's place at the top and the Agentic Chat row,
 * now starting a new agentic chat, moves to third. Without an Agentic Chat
 * row the nav is returned unchanged.
 */
export function agenticDefaultNav(nav, classicItem) {
  const agentic = nav.find((item) => item.id === "agentic-chat");
  if (!agentic) return nav;
  const rest = nav.filter((item) => item.id !== "agentic-chat").map((item) => (item.id === "new" ? classicItem : item));
  const at = Math.min(2, rest.length);
  return [...rest.slice(0, at), { ...agentic, action: "new" }, ...rest.slice(at)];
}
