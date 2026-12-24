/**
 * Agentic Chat features switched off for now (2026-12-11). The code stays in
 * place: set a flag to true to bring its feature back everywhere it appears.
 *
 * - TEMPLATES: the composer's Templates button, gallery and template chip.
 * - DEEP_TOGGLE: the composer's "Deep" toggle. While it is off, messages ask
 *   for the normal engine and the agent service picks the planner itself for
 *   research-shaped questions (agentic-chat engines/planner.py auto_engine).
 *   Forcing the planner here breaks files and pictures (the planner has no
 *   file or vision tools) and moves every answer to the planner's writer.
 * - ASSISTANTS: the composer's assistant picker, the sidebar link, the
 *   /agentic-chat/assistants page, `?assistant=` launch links, tools that
 *   pick an assistant, and a saved chat's own assistant (runs send
 *   `assistant_id: null`, i.e. none).
 * - VOICE_MODE: the voice-mode button and bar, and the "Talk by voice" tool.
 *   Dictation (the mic) is a different feature and stays.
 * - PROJECTS (hidden 2026-12-12, owner request): the sidebar "Projects" row,
 *   "Move to project…" in the History row menu, the All-tools "Projects"
 *   tile, the chat header's project chip + "Project files" button, the
 *   Library "Project" filter, and the /agentic-chat/projects page (it
 *   redirects to the chat). UI ONLY: project data, the API and chats already
 *   in a project are untouched — such a chat still opens and its runs still
 *   use the project's files.
 */
export const TEMPLATES_ENABLED = false;
export const DEEP_TOGGLE_ENABLED = false;
export const ASSISTANTS_ENABLED = false;
export const VOICE_MODE_ENABLED = false;
export const PROJECTS_ENABLED = false;

/** The engine a composer message runs on. */
export function messageEngine({ soulChat = false, deep = false } = {}) {
  return !soulChat && DEEP_TOGGLE_ENABLED && deep ? "planner" : "react";
}
