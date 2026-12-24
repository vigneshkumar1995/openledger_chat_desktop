/**
 * Agent-chat context.
 * ------------------------------------------------------------------
 * Marks the subtree as "this is an agent conversation" and carries the
 * agent record. `null` (the default) means a regular chat, so every
 * consumer keeps its existing behaviour on /chat with no prop passed.
 *
 * A context rather than props because the two consumers sit deep inside
 * the composer — ModelPill and the agent chip both live under
 * Thread -> ThreadRoot -> the control row — and threading a prop through
 * would touch components that have no other interest in agents.
 */

"use client";

import { createContext, useContext } from "react";

const AgentChatContext = createContext(null);

/** @param {{agent: object|null}} props - the adapted agent, or null */
export function AgentChatProvider({ agent, children }) {
  return <AgentChatContext.Provider value={agent}>{children}</AgentChatContext.Provider>;
}

/**
 * The agent this conversation belongs to, or null in a regular chat.
 * @returns {object|null}
 */
export function useAgentChat() {
  return useContext(AgentChatContext);
}
