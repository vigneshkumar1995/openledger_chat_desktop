/**
 * The AI Tools catalogue for the app: public fields only.
 * ⚠️ Never import "@/lib/tools-hub/catalog" here. The raw catalogue holds the
 * server's system prompts and model ladders; shared/generated/tools-catalog.json
 * is cut down by the web app's own publicTool() (scripts/sync-shared.mjs).
 */
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import catalog from "@generated/tools-catalog.json";
import { FAMILIES } from "@/lib/tools-hub/contract";
import { localizeDocument, recordKey } from "@/lib/i18n/document.mjs";
import { contentSkip } from "@/lib/i18n/content-documents.mjs";
import { DEFAULT_LANGUAGE } from "@/lib/i18n/config";
import { LOADERS } from "@/lib/i18n/loaders.generated";
import { createInstance } from "i18next";

const NS = "toolsContent";
const bySlug = new Map(catalog.tools.map((t) => [t.slug, t]));

export const findTool = (slug) => bySlug.get(slug) ?? null;
export const aliasOf = (slug) => catalog.aliases[slug] ?? null;
export const toolTile = ({ slug, name, summary, family, icon, keywords, free }) => ({ slug, name, summary, family, icon, keywords, free });
export const familiesWith = (tools) => FAMILIES.map((f) => ({ ...f, tools: tools.filter((t) => t.family === f.id) })).filter((f) => f.tools.length);
export const allTools = () => catalog.tools;

/** A function that puts a tool's own text in `lang`; English passes through. */
export async function toolLocalizer(lang) {
  if (lang === DEFAULT_LANGUAGE || !LOADERS[lang]?.[NS]) return (tool) => tool;
  const mod = await LOADERS[lang][NS]();
  const i18n = createInstance();
  await i18n.init({ lng: lang, resources: { [lang]: { [NS]: mod.default ?? mod } }, ns: [NS], defaultNS: NS, interpolation: { escapeValue: false } });
  const skip = contentSkip(NS, "catalog");
  const translate = (key, english) => i18n.t(key, { defaultValue: english });
  return (tool) => localizeDocument(tool, translate, `catalog.${recordKey(tool)}`, skip);
}

const same = (tool) => tool;
/** The localizer for the current language; English text until it has loaded. */
export function useToolText() {
  const { i18n } = useTranslation("tools");
  const [localize, setLocalize] = useState(() => same);
  useEffect(() => {
    let live = true;
    toolLocalizer(i18n.language).then((fn) => live && setLocalize(() => fn));
    return () => {
      live = false;
    };
  }, [i18n.language]);
  return localize;
}
