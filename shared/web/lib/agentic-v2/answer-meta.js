/**
 * What sits under a finished answer (F3, F5, F6, F7): who answered, what
 * it cost, the quick-action prompts, and whether the answer is a research
 * report. Pure.
 */

import { mentionsVendor } from "@/lib/chat/redact-vendor";
import { formatCreditsFromUsd } from "./money";
import { knownCreditsRate } from "@/lib/billing/credits-rate";
import { tx } from "@/lib/i18n/translate";
import { msg } from "@/lib/i18n/msg";
import { lazyText } from "./lazy-text";

/** The driver that produced the answer: USAGE.driver, else the last STEP_STARTED driver. */
export function answerDriver(view) {
  if (!view) return null;
  if (view.usage?.driver) return view.usage.driver;
  if (view.driver) return view.driver;
  const steps = view.steps || [];
  for (let i = steps.length - 1; i >= 0; i -= 1) if (steps[i]?.driver) return steps[i].driver;
  return null;
}

/** USAGE.cost_usd live, `message.cost_usd` when loaded from history. */
export function answerCost(view) {
  const c = view?.usage?.cost_usd ?? view?.cost_usd;
  return typeof c === "number" && Number.isFinite(c) ? c : null;
}

/** A run's USD cost in credits ("0.2 credits"); dollars while the rate is unknown (money.js). */
export const formatCost = (usd, rate = knownCreditsRate()) => formatCreditsFromUsd(usd, rate);

/**
 * "deepseek-v4.1-flash" → "DeepSeek V4.1 Flash"-ish, for the badge. Only
 * the last path segment is shown; one that names a vendor behind the
 * gateway is a routing string, not a public model name, and reads "Other".
 */
export function driverName(id) {
  const raw = String(id || "").split("/").pop();
  if (mentionsVendor(raw)) return tx("agents:lib.answerMeta.otherModel", "Other");
  if (!raw) return "";
  return raw
    .split(/[-_]/)
    .filter(Boolean)
    .map((w) => {
      if (/^v?\d/.test(w)) return w.toUpperCase().startsWith("V") ? `V${w.slice(1)}` : w;
      if (w.length <= 3 && /^[a-z]+$/.test(w) && !["pro", "max", "mini", "fast"].includes(w)) return w.toUpperCase();
      return w[0].toUpperCase() + w.slice(1);
    })
    .join(" ")
    .replace(/^Deepseek/, "DeepSeek")
    .replace(/^Gpt/, "GPT")
    .replace(/^Glm/, "GLM");
}

/* `label` is shown (translated on read); `prompt` is the instruction sent
   to the model and stays English. */
export const QUICK_ACTIONS = [
  lazyText({ id: "shorter", label: msg("agents:lib.answerMeta.quick.shorter", "Shorter"), prompt: "Rewrite your last answer: shorter" }),
  lazyText({ id: "longer", label: msg("agents:lib.answerMeta.quick.longer", "Longer"), prompt: "Rewrite your last answer: longer, with more detail" }),
  lazyText({ id: "simpler", label: msg("agents:lib.answerMeta.quick.simpler", "Simpler"), prompt: "Rewrite your last answer: simpler, in plain words" }),
  lazyText({ id: "formal", label: msg("agents:lib.answerMeta.quick.formal", "More formal"), prompt: "Rewrite your last answer: more formal" }),
  lazyText({ id: "grammar", label: msg("agents:lib.answerMeta.quick.grammar", "Fix grammar"), prompt: "Rewrite your last answer: fix the grammar and spelling, change nothing else" }),
];

export const TRANSLATE_LANGUAGES = ["English", "Spanish", "French", "German", "Portuguese", "Italian", "Hindi", "Tamil", "Chinese", "Japanese", "Korean", "Arabic", "Russian"];

export function translatePrompt(language) {
  return `Rewrite your last answer: translate it into ${language}`;
}

// ---------------------------------------------------------------- report

const RESEARCH_TOOLS = new Set(["deep_research"]);

/**
 * A turn whose answer is a research report: a live/continued run that ran
 * deep_research (timeline) and wrote a report-sized answer (a heading or
 * ≥ 600 chars; a one-line reply stays plain), or a report card, or — for stored turns, which
 * keep no timeline — an answer shaped like one (≥ 2 `##` sections, long,
 * with sources).
 */
export function isResearchReport(view) {
  if (!view || view.running || !view.text?.trim()) return false;
  if ((view.cards || []).some((c) => c.kind === "report")) return true;
  const reportShaped = /^#{1,2}\s+\S/m.test(view.text) || view.text.length >= 600;
  if ((view.timeline || []).some((i) => i.kind === "tool" && RESEARCH_TOOLS.has(i.tool) && i.status === "done")) return reportShaped;
  if (view.timeline?.length) return false;
  const sections = (view.text.match(/^##\s+\S/gm) || []).length;
  return sections >= 2 && view.text.length >= 1200 && (view.sources?.length || 0) >= 2;
}

/**
 * Markdown → {title, intro, sections:[{heading, body}]}. The first `#`
 * heading is the title (else the first `##`'s text, else "Research report").
 */
export function parseReport(markdown) {
  const lines = String(markdown || "").split("\n");
  let title = null;
  const intro = [];
  const sections = [];
  let cur = null;
  let inFence = false;
  for (const line of lines) {
    if (/^\s*```/.test(line)) inFence = !inFence;
    const h1 = !inFence && /^#\s+(.+)$/.exec(line);
    const h2 = !inFence && /^##\s+(.+)$/.exec(line);
    if (h1 && !title && !sections.length) {
      title = h1[1].trim();
      continue;
    }
    if (h2) {
      cur = { heading: h2[1].trim(), body: [] };
      sections.push(cur);
      continue;
    }
    (cur ? cur.body : intro).push(line);
  }
  return {
    title: title || tx("agents:lib.answerMeta.reportTitle", "Research report"),
    intro: intro.join("\n").trim(),
    sections: sections.map((s) => ({ heading: s.heading, body: s.body.join("\n").trim() })),
  };
}

/** The downloadable Markdown: the answer plus a numbered source list. */
export function reportMarkdown(markdown, sources = []) {
  const urls = (sources || []).filter((s) => s?.url);
  const body = String(markdown || "").trim();
  if (!urls.length) return `${body}\n`;
  return `${body}\n\n## ${tx("agents:lib.answerMeta.sourcesHeading", "Sources")}\n\n${urls.map((s, i) => `${i + 1}. [${(s.title || s.url).replace(/[[\]]/g, "")}](${s.url})`).join("\n")}\n`;
}

export function reportFilename(title) {
  const slug = String(title || "report")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 60);
  return `${slug || "report"}.md`;
}
