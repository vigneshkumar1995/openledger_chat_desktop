/**
 * The starter pills under an empty chat's message box (Weather, Code, …).
 * Quick Chat (components/chat/thread.jsx) and Agentic Chat
 * (components/agentic-v2/agentic-v2-screen.jsx) both read this one list, so
 * the two pages cannot drift apart. A pill only fills the box; nothing is
 * sent until the user presses Send. Prompts that end in a space are meant
 * to be finished by the user.
 */

import { BarChart3, CloudSun, Code2, Lightbulb, PenLine } from "lucide-react";
import { msg } from "@/lib/i18n/msg";

export const SUGGESTIONS = [
  {
    label: msg("chat:suggestions.weather.label", "Weather"),
    icon: CloudSun,
    prompt: msg("chat:suggestions.weather.prompt", "What's the weather like today?"),
  },
  {
    label: msg("chat:suggestions.code.label", "Code"),
    icon: Code2,
    prompt: msg("chat:suggestions.code.prompt", "Help me write a function that "),
  },
  {
    label: msg("chat:suggestions.write.label", "Write"),
    icon: PenLine,
    prompt: msg("chat:suggestions.write.prompt", "Help me write "),
  },
  {
    label: msg("chat:suggestions.analyze.label", "Analyze"),
    icon: BarChart3,
    prompt: msg("chat:suggestions.analyze.prompt", "Analyze the following data: "),
  },
  {
    label: msg("chat:suggestions.brainstorm.label", "Brainstorm"),
    icon: Lightbulb,
    prompt: msg("chat:suggestions.brainstorm.prompt", "Brainstorm ideas for "),
  },
];

/** The pill's classes, shared so both pages draw the same pill. */
export const SUGGESTION_PILL_CLASS = "inline-flex items-center gap-2 rounded-full border border-line bg-surface px-3.5 py-2 text-sm text-ink transition hover:bg-selected";
