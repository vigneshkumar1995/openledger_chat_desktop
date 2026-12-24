"use client";
/**
 * The built-in catalogues (templates.json, assistants.json,
 * prompts/library.json) in the reader's language, for DISPLAY.
 *
 * The JSON files stay the English source of truth and stay what the server
 * and the run payloads use (template ids, assistant instructions, filter
 * values). scripts/i18n-documents.mjs copies their text into the
 * agentsCatalog namespace; this hook swaps each string for its translation.
 * The SKIP lists must match the ones registered there: those fields are
 * values, not text (a template's `group` is compared with the group pills;
 * an assistant's `instructions` go to the model), so they stay English and
 * every comparison against the originals keeps working.
 */
import { useMemo } from "react";
import { useTranslation } from "react-i18next";

import { localizeDocument } from "@/lib/i18n/document.mjs";
import assistantsJson from "./assistants.json";
import promptsJson from "./prompts/library.json";
import templatesJson from "./templates.json";

const SKIP = {
  templates: ["group", "tool", "aspect", "thumbnail"],
  assistants: ["instructions", "emoji"],
  prompts: ["category"],
};

export function useAgentsCatalog() {
  const { t, i18n } = useTranslation("agentsCatalog");
  return useMemo(() => {
    const tr = (key, english) => t(key, { defaultValue: english });
    const templates = localizeDocument(templatesJson, tr, "templates", SKIP.templates);
    const assistants = localizeDocument(assistantsJson, tr, "assistants", SKIP.assistants);
    const prompts = localizeDocument(promptsJson, tr, "prompts", SKIP.prompts);
    /* English filter value → its label, by position in the original list. */
    const labeller = (english, localized) => (value) => {
      const i = english.indexOf(value);
      return i >= 0 ? localized[i] : value;
    };
    const builtinsById = new Map(assistants.builtins.map((b) => [b.id, b]));
    return {
      templates: templates.templates,
      templateGroupLabel: labeller(templatesJson.groups, templates.groups),
      prompts: prompts.prompts,
      promptCategoryLabel: labeller(promptsJson.categories, prompts.categories),
      builtins: assistants.builtins,
      abilities: assistants.abilities,
      /** A built-in assistant's display copy; anything else unchanged. */
      displayAssistant: (a) => (a && builtinsById.get(a.id)) || a,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [t, i18n.language]);
}
