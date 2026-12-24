/**
 * The fence labels that mean CODE, by name only.
 * ------------------------------------------------------------------
 * ⚠️ NAMES, DELIBERATELY WITHOUT THE GRAMMARS. components/chat/code-block.jsx
 * holds the Prism grammar objects and must stay a client component
 * because of them; this question — "is `screenplay` a real language?" —
 * is asked in the markdown pre-pass, which runs on every streaming
 * update and has no business importing a syntax highlighter.
 *
 * ⚠️ THE TWO LISTS MUST AGREE, and nothing at runtime makes them.
 * `lib/chat/__tests__/code-languages.test.js` pins that every grammar
 * registered in code-block.jsx appears here and vice versa — add a
 * language there and the test says to add it here. Without that guard a
 * newly supported grammar would quietly become eligible for the JSON
 * rewrite below.
 */

/** Grammars code-block.jsx registers with Prism. */
export const CODE_LANGUAGE_NAMES = Object.freeze([
  "bash",
  "c",
  "cpp",
  "csharp",
  "css",
  "diff",
  "docker",
  "go",
  "graphql",
  "ini",
  "java",
  "javascript",
  "json",
  "jsx",
  "kotlin",
  "markdown",
  "markup",
  "php",
  "python",
  "ruby",
  "rust",
  "sql",
  "swift",
  "toml",
  "tsx",
  "typescript",
  "yaml",
]);

/**
 * What models write in the fence vs what Prism calls the grammar.
 *
 * ⚠️ KEPT IN STEP WITH code-block.jsx'S OWN ALIASES BY THE SAME TEST.
 * An alias that exists there and not here would let `py` or `sh` look
 * like an invented label and be eligible for the rewrite.
 */
export const CODE_LANGUAGE_ALIASES = Object.freeze({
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
});

const KNOWN = new Set([
  ...CODE_LANGUAGE_NAMES,
  ...Object.keys(CODE_LANGUAGE_ALIASES),
  /* ⚠️ NOT A PRISM GRAMMAR, BUT UNMISTAKABLY CODE. `html` is only ever
     reached through the `markup` grammar, so it is absent from the list
     above while being one of the labels models write most. Treating it
     as an invented name would make an HTML fence eligible for a rewrite
     the moment its body happened to parse as JSON. */
  "html",
]);

/**
 * Is this fence label a programming language we recognise?
 *
 * ⚠️ THE POINT IS THE `false` ANSWER. It is what tells the fence pass
 * that a label like `screenplay` is an invented NAME rather than a
 * language — the one case where a JSON body may be relabelled. Anything
 * matched here is left alone whatever its body contains.
 *
 * @param {string} language
 */
export function isCodeLanguage(language) {
  if (typeof language !== "string") return false;
  return KNOWN.has(language.trim().toLowerCase());
}
