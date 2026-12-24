/**
 * The code widget in an assistant answer.
 * ------------------------------------------------------------------
 * Two slots that @assistant-ui/react-markdown already provides — see
 * overrides/CodeBlock.js, which renders
 *
 *   <CodeHeader language code />
 *   {language ? <SyntaxHighlighter/> : <DefaultCodeBlockContent/>}
 *
 * so this file supplies the two components and changes nothing else.
 * INLINE CODE AND LANGUAGE-LESS FENCES NEVER REACH HERE: they keep the
 * plain path they have always had, which is why adding this cannot
 * regress existing answers.
 *
 * Highlighting is Prism through react-syntax-highlighter, the pairing
 * assistant-ui documents. The official @assistant-ui/react-syntax-
 * highlighter package would have been the obvious choice, but it peers
 * on @assistant-ui/react ^0.15 and this app is on 0.14.27 — upgrading
 * the runtime the whole thread is built on is not a styling change.
 *
 * `useInlineStyles={false}` is the important flag: Prism then emits
 * `.token.keyword` CLASSES instead of a baked-in JS theme, so the
 * palette lives in globals.css beside every other token and light/dark
 * come out of the same place as the rest of the app.
 */

"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Check, Copy } from "lucide-react";
import { PrismAsyncLight } from "react-syntax-highlighter";
import { useTranslation } from "react-i18next";

/*
 * Grammar LOADERS, not grammars: each language is its own chunk, fetched
 * the first time a block in it appears (see useGrammar). They used to be
 * imported up front, which put all 27 into every chat page's bundle.
 */
const bash = () => import("react-syntax-highlighter/dist/esm/languages/prism/bash");
const c = () => import("react-syntax-highlighter/dist/esm/languages/prism/c");
const cpp = () => import("react-syntax-highlighter/dist/esm/languages/prism/cpp");
const csharp = () => import("react-syntax-highlighter/dist/esm/languages/prism/csharp");
const css = () => import("react-syntax-highlighter/dist/esm/languages/prism/css");
const diff = () => import("react-syntax-highlighter/dist/esm/languages/prism/diff");
const docker = () => import("react-syntax-highlighter/dist/esm/languages/prism/docker");
const graphql = () => import("react-syntax-highlighter/dist/esm/languages/prism/graphql");
const go = () => import("react-syntax-highlighter/dist/esm/languages/prism/go");
const ini = () => import("react-syntax-highlighter/dist/esm/languages/prism/ini");
const java = () => import("react-syntax-highlighter/dist/esm/languages/prism/java");
const javascript = () => import("react-syntax-highlighter/dist/esm/languages/prism/javascript");
const json = () => import("react-syntax-highlighter/dist/esm/languages/prism/json");
const jsx = () => import("react-syntax-highlighter/dist/esm/languages/prism/jsx");
const kotlin = () => import("react-syntax-highlighter/dist/esm/languages/prism/kotlin");
const markdown = () => import("react-syntax-highlighter/dist/esm/languages/prism/markdown");
const markup = () => import("react-syntax-highlighter/dist/esm/languages/prism/markup");
const php = () => import("react-syntax-highlighter/dist/esm/languages/prism/php");
const python = () => import("react-syntax-highlighter/dist/esm/languages/prism/python");
const ruby = () => import("react-syntax-highlighter/dist/esm/languages/prism/ruby");
const rust = () => import("react-syntax-highlighter/dist/esm/languages/prism/rust");
const sql = () => import("react-syntax-highlighter/dist/esm/languages/prism/sql");
const swift = () => import("react-syntax-highlighter/dist/esm/languages/prism/swift");
const toml = () => import("react-syntax-highlighter/dist/esm/languages/prism/toml");
const tsx = () => import("react-syntax-highlighter/dist/esm/languages/prism/tsx");
const typescript = () => import("react-syntax-highlighter/dist/esm/languages/prism/typescript");
const yaml = () => import("react-syntax-highlighter/dist/esm/languages/prism/yaml");

/**
 * The languages models actually produce; anything else falls through to
 * the plain path below. Loaded on demand: until a block's grammar has
 * arrived it renders as plain code (the same <Pre><Code> as an unknown
 * language), then gains its colours. A grammar loads once per page and
 * every later block in that language is highlighted from its first render.
 */
const LANGUAGES = {
  bash,
  c,
  /* ⚠️ `cpp` WAS AN ALIAS TARGET THAT DID NOT EXIST: ALIASES mapped
     "c++" -> "cpp" while LANGUAGES had no such entry, so resolveLanguage
     returned null and every C++ block silently lost its colours. */
  cpp,
  csharp,
  css,
  diff,
  docker,
  go,
  graphql,
  html: markup,
  ini,
  java,
  javascript,
  json,
  jsx,
  kotlin,
  markdown,
  markup,
  php,
  python,
  ruby,
  rust,
  sql,
  swift,
  toml,
  tsx,
  typescript,
  yaml,
};

/** What models write in the fence vs what Prism calls the grammar. */
const ALIASES = {
  js: "javascript",
  mjs: "javascript",
  cjs: "javascript",
  ts: "typescript",
  py: "python",
  rb: "ruby",
  sh: "bash",
  shell: "bash",
  zsh: "bash",
  console: "bash",
  yml: "yaml",
  htm: "html",
  xml: "markup",
  svg: "markup",
  md: "markdown",
  mdx: "markdown",
  "c++": "cpp",
  cxx: "cpp",
  cs: "csharp",
  dockerfile: "docker",
  patch: "diff",
  gql: "graphql",
  cfg: "ini",
  conf: "ini",
};

const registered = new Set(); // grammar names registered with Prism
const pending = new Map(); // name -> Promise

/** Load and register one grammar (once); resolves when it can highlight. */
export function loadGrammar(name) {
  if (registered.has(name)) return Promise.resolve(true);
  const loader = LANGUAGES[name];
  if (!loader) return Promise.resolve(false);
  if (!pending.has(name)) {
    pending.set(
      name,
      loader()
        .then((mod) => {
          PrismAsyncLight.registerLanguage(name, mod.default || mod);
          registered.add(name);
          return true;
        })
        .catch(() => {
          pending.delete(name);
          return false;
        }),
    );
  }
  return pending.get(name);
}

/** Whether `name`'s grammar is registered; loads it the first time it's asked for. */
function useGrammar(name) {
  const [ready, setReady] = useState(() => Boolean(name) && registered.has(name));
  const isReady = Boolean(name) && (ready || registered.has(name));
  useEffect(() => {
    if (!name || isReady) return undefined;
    let alive = true;
    loadGrammar(name).then((ok) => alive && ok && setReady(true));
    return () => {
      alive = false;
    };
  }, [name, isReady]);
  return isReady;
}

/**
 * What assistant-ui passes when a fence carried NO language — see
 * CodeOverride.js: `language: language || "unknown"`. It is a sentinel,
 * not something a user typed, so it must never reach the UI.
 */
const NO_LANGUAGE = "unknown";

/** The grammar for a fence label, or null when we cannot highlight it. */
function resolveLanguage(language) {
  if (typeof language !== "string") return null;
  const key = language.trim().toLowerCase();
  const resolved = ALIASES[key] || key;
  return resolved in LANGUAGES ? resolved : null;
}

/**
 * A language for a fence that carried none.
 *
 * ⚠️ ONLY WHAT CAN BE PROVED, NEVER GUESSED. A wrong label is worse
 * than no label: it colours the code by the wrong grammar and states a
 * fact about the content that is not true. So JSON has to actually
 * parse, and markup has to open and close like a tag — no scoring
 * heuristics that pick between Python and Ruby from a few lines.
 *
 * Cheap enough to run on every render of a streaming block: a length
 * cap keeps the JSON attempt off very large payloads, and both tests
 * bail on the first character for anything else.
 */
const DETECT_LIMIT = 100_000;

function detectLanguage(code) {
  if (typeof code !== "string") return null;
  const body = code.trim();
  if (!body || body.length > DETECT_LIMIT) return null;

  const first = body[0];
  if (first === "{" || first === "[") {
    try {
      JSON.parse(body);
      return "json";
    } catch {
      return null;
    }
  }
  if (first === "<" && body.endsWith(">")) return "markup";
  return null;
}

const FEEDBACK_MS = 1800;

/**
 * Above this many lines a block is clipped and offers to expand.
 *
 * 24 is about a screenful on a laptop: enough that most snippets are
 * never touched, and short enough that a 200-line file does not bury the
 * next question.
 */
const LONG_BLOCK_LINES = 24;

/**
 * The bar above the code: language on the left, copy on the right.
 *
 * Shown for a labelled fence even when the language is one we have no
 * grammar for — the label and the copy button are useful either way.
 *
 * NOT shown for a fence with no language at all. Such a block rendered
 * as a plain rounded <pre> before this widget existed and still does, so
 * nothing that already worked changes appearance.
 */
export function CodeHeader({ language, code }) {
  const { t } = useTranslation("chat");
  const [copied, setCopied] = useState(false);
  const timer = useRef(null);
  useEffect(() => () => clearTimeout(timer.current), []);

  const copy = useCallback(() => {
    if (!code) return;
    navigator.clipboard
      .writeText(code)
      .then(() => setCopied(true))
      .catch(() => {
        /* denied clipboard — the code is still selectable */
      })
      .finally(() => {
        clearTimeout(timer.current);
        timer.current = setTimeout(() => setCopied(false), FEEDBACK_MS);
      });
  }, [code]);

  const written = typeof language === "string" ? language.trim().toLowerCase() : "";
  // An unlabelled fence still gets a header when the content proves what
  // it is — see detectLanguage. Before, JSON pasted without a fence tag
  // had no language, no copy button and no colours at all.
  const label = !written || written === NO_LANGUAGE ? detectLanguage(code) : written;
  if (!label) return null;

  const lines = typeof code === "string" ? code.split("\n").length : 0;

  return (
    <div className="ethos-code-header">
      <span className="ethos-code-lang">{label}</span>
      {/* The size of the thing you are about to scroll, so a long block
          announces itself rather than surprising you. */}
      {lines > LONG_BLOCK_LINES ? (
        <span className="ethos-code-meta">
          {t("code.lines", { count: lines, defaultValue_one: "{{count}} lines", defaultValue_other: "{{count}} lines" })}
        </span>
      ) : null}
      <span className="ethos-code-spacer" />
      <button
        type="button"
        onClick={copy}
        aria-label={copied ? t("code.copied", "Code copied") : t("code.copy", "Copy code")}
        title={copied ? t("common:actions.copied", "Copied") : t("code.copy", "Copy code")}
        className="ethos-code-copy"
      >
        {copied ? (
          <Check className="h-4 w-4" aria-hidden />
        ) : (
          <Copy className="h-4 w-4" aria-hidden />
        )}
      </button>
    </div>
  );
}

/**
 * The highlighted body.
 *
 * `Pre` and `Code` are handed in by assistant-ui and are passed straight
 * through as the tags Prism renders into, so its own memoisation and
 * streaming behaviour keep working.
 */
export function SyntaxHighlighter({ components: { Pre, Code }, language, code }) {
  const { t } = useTranslation("chat");
  // The written label wins; detection only fills a gap.
  const grammar = resolveLanguage(language) || resolveLanguage(detectLanguage(code));
  const loaded = useGrammar(grammar);

  const lines = typeof code === "string" ? code.split("\n").length : 0;
  const collapsible = lines > LONG_BLOCK_LINES;
  const [expanded, setExpanded] = useState(false);

  const body = !grammar || !loaded ? (
    <Pre>
      <Code>{code}</Code>
    </Pre>
  ) : (
    <PrismAsyncLight
      language={grammar}
      // Emit token CLASSES; the palette lives in globals.css.
      useInlineStyles={false}
      PreTag={Pre}
      CodeTag={Code}
    >
      {code}
    </PrismAsyncLight>
  );

  if (!collapsible) return body;

  /**
   * ⚠️ CLIPPED, NOT TRUNCATED. The whole block stays in the DOM behind a
   * max-height, so Copy still takes every line, find-in-page still finds
   * text below the fold, and expanding costs no re-highlight. Cutting the
   * string would have broken all three.
   */
  return (
    <div className={`ethos-code-collapsible ${expanded ? "is-expanded" : ""}`}>
      {body}
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={expanded}
        className="ethos-code-expand"
      >
        {expanded
          ? t("code.showLess", "Show less")
          : t("code.showAll", { count: lines, defaultValue_one: "Show all {{count}} lines", defaultValue_other: "Show all {{count}} lines" })}
      </button>
    </div>
  );
}
