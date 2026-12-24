/**
 * Renders an assistant text part as Markdown.
 * Used as the `Text` component inside MessagePrimitive.Parts, so it
 * reads the streaming text from assistant-ui context (no props needed).
 * Styling lives in the `.ethos-markdown` rules in globals.css.
 *
 * react-markdown's default urlTransform strips `data:` URLs, which
 * breaks generated images embedded as markdown. We allow data:image/*.
 */

"use client";

import {
  MarkdownTextPrimitive,
  escapeCurrencyDollars,
  normalizeMathDelimiters,
} from "@assistant-ui/react-markdown";
import { useAuiState } from "@assistant-ui/react";
import { useEffect, useState } from "react";
import remarkBreaks from "remark-breaks";
import remarkGfm from "remark-gfm";
import { mapProse } from "@/lib/chat/preprocess-math";
import { suggestionsFromProse } from "@/lib/chat/suggestions-from-prose";
import { stripLeakedToolCalls } from "@/lib/chat/strip-tool-calls";
import { openGluedFence } from "@/lib/chat/open-glued-fence";
import { canonicaliseWidgetFences } from "@/lib/chat/canonical-fence";
import { isPublicMediaUrl } from "@/lib/media/asset-hosts";
import { citationTitle } from "@/lib/agentic-v2/citations";
import { CodeHeader, SyntaxHighlighter } from "./code-block";
import { WIDGET_COMPONENTS_BY_LANGUAGE } from "./widgets";

/**
 * ⚠️ WITHOUT THIS, A MARKDOWN TABLE IS NOT A TABLE — IT IS A PARAGRAPH.
 *
 * Pipe tables are a GitHub-Flavored Markdown extension, not CommonMark,
 * and the parser was running with no plugins at all. So it fell back to
 * the ordinary rule that consecutive lines make ONE paragraph joined by
 * spaces, and an answer asked for "in table format" arrived as a wall of
 * prose with the pipes and the |---|---| rule still in it.
 *
 * That the styling in globals.css already covered `.ethos-markdown
 * table/th/td` is the tell: the table was always meant to render, the
 * plugin that produces one was simply never supplied.
 *
 * GFM brings strikethrough, task lists, autolinks and footnotes with it
 * — all of which models emit routinely and none of which worked before.
 *
 * remark-breaks makes a single newline a line break: models write poems,
 * addresses and short lists one line each, and CommonMark joined them.
 *
 * A module-level constant, not an inline array: the primitive memoises
 * on its props, and a fresh array each render would re-parse the whole
 * message on every streamed token.
 */
const REMARK_PLUGINS = [remarkGfm, remarkBreaks];
const REHYPE_PLUGINS = [];

/**
 * MATH IS LOADED ON DEMAND. remark-math, rehype-katex (KaTeX itself) and
 * KaTeX's stylesheet are a large share of the chat bundle, and most
 * answers have no formula. They load the first time a message could hold
 * one, and stay loaded for every message after.
 *
 * `mightHaveMath` is a superset of what remark-math acts on: after
 * preprocessText, a formula is always `$…$` / `$$…$$`, and the only
 * other spellings it rewrites into those are `\(…\)`, `\[…\]` and the
 * `[/math]` / `[/inline]` tags. A text with none of these parses the same
 * with or without the plugins, so skipping them changes nothing; one that
 * has them renders plain for the moment the chunk takes to arrive.
 *
 * KaTeX ships its own stylesheet; without it every formula renders as
 * unstyled spans in the wrong order. It is loaded with the plugins.
 */
const MATH_MARKER = /\$|\\[([]|\[\/(?:math|inline)\]/i;
export const mightHaveMath = (text) => typeof text === "string" && MATH_MARKER.test(text);

let mathPlugins = null; // {remark, rehype} once loaded
let mathLoading = null;
export function loadMathPlugins() {
  if (mathPlugins) return Promise.resolve(mathPlugins);
  if (!mathLoading) {
    mathLoading = Promise.all([import("remark-math"), import("rehype-katex"), import("katex/dist/katex.min.css")])
      .then(([remarkMath, rehypeKatex]) => {
        mathPlugins = { remark: [...REMARK_PLUGINS, remarkMath.default], rehype: [rehypeKatex.default] };
        return mathPlugins;
      })
      .catch((err) => {
        mathLoading = null;
        throw err;
      });
  }
  return mathLoading;
}

/** The math plugins once this text needs them (null until loaded). */
function useMathPlugins() {
  const needed = useAuiState((s) => mightHaveMath(s.part?.text));
  const [plugins, setPlugins] = useState(mathPlugins);
  useEffect(() => {
    if (!needed || plugins) return undefined;
    let alive = true;
    loadMathPlugins()
      .then((p) => alive && setPlugins(p))
      .catch(() => {
        /* offline / chunk error: formulas stay as text */
      });
    return () => {
      alive = false;
    };
  }, [needed, plugins]);
  return needed ? plugins : null;
}

/**
 * The delimiters models actually write, turned into the ones remark-math
 * actually parses.
 *
 * ⚠️ TWO SEPARATE PROBLEMS, AND THE ORDER MATTERS.
 *
 * Models emit `\(x\)` and `\[x\]` (and sometimes `[/math]` tags) far more
 * often than the `$…$` remark-math recognises, so untouched they render
 * as literal backslashes. normalizeMathDelimiters rewrites them.
 *
 * Then, with single-dollar math on, `$20` in prose reads as an OPENING
 * delimiter and everything to the next `$` disappears into a formula.
 * This app talks about money constantly — "$20 USD/month", "$40", "$199"
 * on the plan cards alone — so escapeCurrencyDollars runs after, and a
 * `$` followed by a digit is treated as currency.
 *
 * The known cost, which assistant-ui documents: a formula that genuinely
 * OPENS with a digit (`$5x = 10$`) loses its delimiter too. Prices are
 * many orders of magnitude more common here than such formulas, so the
 * trade is the right way round.
 *
 * Both helpers run on the whole accumulated text each time, so they are
 * safe on a streaming message.
 */
const preprocessMath = (value) =>
  // ⚠️ PROSE ONLY — see lib/chat/preprocess-math.js. Applied to the whole
  // message, the currency escape rewrote code as well: `"~$1,760"` inside
  // a widget's JSON became `"~\$1,760"`, which is not a valid JSON escape,
  // so the widget failed to parse and a table rendered as raw JSON.
  mapProse(value, (prose) => escapeCurrencyDollars(normalizeMathDelimiters(prose)));

/**
 * Everything the raw message text goes through before it is parsed.
 *
 * ⚠️ ORDER MATTERS. The offer list is rewritten into a ```suggestions
 * fence FIRST, so the math pass — which deliberately skips code — then
 * leaves the JSON payload alone. Run the other way round, a suggestion
 * containing "$40" would have its dollar escaped INSIDE the JSON and the
 * widget would fail to parse.
 *
 * Both passes run on the whole accumulated text on every streaming
 * update, so both have to be cheap and both have to tolerate a fragment.
 */
/**
 * ⚠️ canonicaliseWidgetFences RUNS FIRST OF ALL, AND IT HAS TO.
 * Everything after it recognises a widget fence by its canonical name:
 * openGluedFence builds its pattern from the parse table's languages,
 * suggestionsFromProse looks for ```suggestions exactly, and the
 * renderer's own lookup is a case-sensitive string equality. So a
 * ```Chart or a ```mermaid has to become a ```chart or a ```diagram
 * before any of them look, or each one independently decides it is not
 * a widget. See lib/chat/canonical-fence.js.
 *
 * ⚠️ openGluedFence RUNS NEXT, AND THE ORDER IS THE WHOLE POINT.
 * Every pass below decides what is code and what is prose, and each one
 * does it by finding fences. A fence that lost the line break before it
 * is invisible to all of them AND to the markdown parser, so they agree
 * on the wrong answer together — which is how a price inside a code
 * block came out as `\$2,685.80`. Putting the line break back before
 * anything else looks makes every later scan read the same text the
 * parser will.
 *
 * ⚠️ stripLeakedToolCalls RUNS NEXT, AND THAT ORDER MATTERS TOO. It
 * removes machine syntax a broken deployment printed as prose (see
 * lib/chat/strip-tool-calls.js). Running it before the other two keeps
 * them from ever seeing that text: suggestionsFromProse looks for JSON
 * payloads, and a leaked call IS a JSON payload — one it would try to
 * read as a suggestion list.
 */
const preprocessText = (value) =>
  preprocessMath(
    suggestionsFromProse(
      stripLeakedToolCalls(openGluedFence(canonicaliseWidgetFences(value))),
    ),
  );

/**
 * Schemes that navigate AWAY from the app, and so open in their own tab.
 *
 * `mailto:` is deliberately absent: it hands off to the mail client and
 * leaves the page where it is, so a second tab would only ever be an
 * empty one left behind.
 */
const NAVIGATES_AWAY = /^https?:/i;

/**
 * ⚠️ "//host" AND "/\host" ARE OTHER SITES, NOT IN-APP PATHS. Browsers
 * resolve a protocol-relative URL (and treat a backslash like a slash)
 * against the current scheme, so a model-written `[x](//evil.test)` left
 * the app in place, with no new tab and no noopener. Anything opening
 * with two slashes of either kind is external.
 */
const PROTOCOL_RELATIVE = /^[/\\]{2}/;

/** Does this href leave the app? (http(s), or protocol-relative). */
export function isExternalHref(href) {
  if (typeof href !== "string") return false;
  const h = href.trim();
  return NAVIGATES_AWAY.test(h) || PROTOCOL_RELATIVE.test(h);
}

/**
 * A markdown link destination with no scheme that is plainly a host —
 * "www.example.com", "example.com/page".
 *
 * ⚠️ NARROW ON PURPOSE. It requires a dot BEFORE any slash and rejects
 * anything starting with "/", "#" or a scheme, so in-app paths and
 * anchors are untouched. It only ever sees explicit markdown link
 * destinations, where the author already said "this is a link" — prose
 * is never scanned, so "e.g." and "node.js" cannot be swept up.
 */
const SCHEMELESS_HOST = /^[\w-]+(\.[\w-]+)+(?=[/?#]|$)/;

/**
 * Keep http(s)/relative links; also allow generated data:image URLs.
 *
 * ⚠️ A DESTINATION THIS REJECTS BECOMES href="" — an underlined span
 * that looks exactly like a link and does nothing when clicked. That is
 * what happened to every scheme-less URL a model produced, which is most
 * of the "www.…" links they write. Such a destination is now completed
 * to https:// rather than thrown away.
 */
export function urlTransform(url, key) {
  if (typeof url !== "string") return "";
  const trimmed = url.trim();
  if (!trimmed) return "";
  if (trimmed.startsWith("data:image/")) return trimmed;
  if (key === "src" && trimmed.startsWith("blob:")) return trimmed;
  if (
    trimmed.startsWith("http://") ||
    trimmed.startsWith("https://") ||
    trimmed.startsWith("/") ||
    trimmed.startsWith("#") ||
    trimmed.startsWith("mailto:")
  ) {
    return trimmed;
  }
  // No scheme, but unmistakably a host: complete it rather than drop it.
  if (SCHEMELESS_HOST.test(trimmed)) return `https://${trimmed}`;
  return "";
}

/**
 * A link in an assistant answer.
 *
 * EXTERNAL LINKS OPEN IN A NEW TAB. Following one in place replaced the
 * whole app — the conversation the link was quoted in disappeared, and
 * getting back meant the browser's back button. `rel="noopener"` goes
 * with it so the opened page cannot reach this one through
 * `window.opener`; `noreferrer` keeps the chat URL out of its logs.
 *
 * IN-APP LINKS ("/feed", "#section") DO NOT. Those are ordinary
 * navigation inside the app, and forcing a second tab for them would be
 * the wrong kind of helpful.
 */
function MarkdownLink({ href, children, title, ...props }) {
  const external = isExternalHref(href);
  const cite = citationTitle(title);
  if (cite !== null) {
    // A numbered citation (lib/agentic-v2/citations.js): a small chip that
    // opens the source; its title names the source for a hover.
    return (
      <a
        {...props}
        href={href}
        title={cite}
        data-cite=""
        className="mx-0.5 inline-flex h-4 min-w-4 items-center justify-center rounded bg-selected px-1 align-super text-[10px] font-medium leading-none text-muted no-underline hover:bg-accent/15 hover:text-accent"
        {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
      >
        {children}
      </a>
    );
  }
  return (
    <a
      {...props}
      href={href}
      title={title}
      {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
    >
      {children}
    </a>
  );
}

/**
 * Stable identity: MarkdownTextPrimitive memoises on the components map,
 * so rebuilding it each render would defeat that on every token of a
 * streaming answer.
 */
/**
 * A table wide enough to need it scrolls INSIDE ITS OWN BOX.
 *
 * `.ethos-markdown table` is width:100%, which is right until a model
 * returns eight columns — then the table pushes the message column
 * sideways and takes the whole page's horizontal scroll with it. The
 * wrapper keeps that overflow local, which is the same rule the rest of
 * the app follows for wide content.
 */
function MarkdownTable({ children, ...props }) {
  return (
    /* The border, radius and clip live HERE rather than on the table:
       `border-collapse: collapse` drops a table's own corner radius, so
       the header band would keep square corners inside a rounded box.
       Clipping from the wrapper cuts the band cleanly and lets the whole
       thing read as one object. */
    <div className="my-4 w-full overflow-x-auto rounded-xl border border-line">
      <table {...props}>{children}</table>
    </div>
  );
}

/** Our generated-media routes. Any other path of ours (an API that acts with the reader's cookies) never loads as an image. */
const OWN_MEDIA_PATH = /^\/api\/(?:agentic\/v2\/assets\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|media\/(?!download(?:[?#]|$))[A-Za-z0-9_-]+|video)(?:[?#]|$)/i;

/**
 * May this image load inside an answer? Only pictures we serve: inline
 * data:image, this page's blob:, our media routes, and our media hosts.
 * Loading anything else would let a model (or a page it read) make the
 * reader's browser call a third-party server, or one of our own APIs with
 * the reader's cookies, just by answering. Nothing here reads `window`, so
 * the server and the browser decide alike.
 */
export function isOwnImageSrc(src) {
  if (typeof src !== "string") return false;
  const s = src.trim();
  if (s.startsWith("data:image/") || s.startsWith("blob:")) return true;
  if (s.startsWith("/")) return OWN_MEDIA_PATH.test(s);
  return isPublicMediaUrl(s);
}

function hostOf(url) {
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
}

/** An answer's image: ours renders; any other web image becomes a plain link to it. */
function MarkdownImage({ src, alt, title }) {
  const url = typeof src === "string" ? src.trim() : "";
  const text = typeof alt === "string" ? alt.trim() : "";
  if (url && isOwnImageSrc(url)) {
    // eslint-disable-next-line @next/next/no-img-element -- answer content: data:, blob: and signed media URLs
    return <img src={url} alt={text} title={title} loading="lazy" decoding="async" />;
  }
  if (/^https?:\/\//i.test(url)) {
    return (
      <a href={url} target="_blank" rel="noopener noreferrer nofollow" title={title} data-image-link="">
        {text || hostOf(url)}
      </a>
    );
  }
  return text ? <span>{text}</span> : null;
}

const COMPONENTS = { a: MarkdownLink, img: MarkdownImage, table: MarkdownTable, CodeHeader, SyntaxHighlighter };

/**
 * Is this text part still being written?
 *
 * ⚠️ THE PART'S STATUS, NOT THE MESSAGE'S — the same read the widgets
 * make (useIsStreaming in ./widgets). A message scope exists only in the
 * chat thread, so reading `s.message` here would throw in a Council
 * card, where this same renderer runs behind TextMessagePartProvider.
 */
function useIsStreaming() {
  return useAuiState((s) => s.part?.status?.type) === "running";
}

export function MarkdownText({ smooth } = {}) {
  /**
   * `ethos-streaming` puts a soft caret after the last block while the
   * answer is still arriving, so generation stays visible during
   * RENDERING and not only during the wait before it. The rule lives in
   * globals.css and is motion-safe; it deliberately skips blocks that
   * own their own chrome (tables, widgets, code), where a trailing caret
   * would sit outside the box it belongs to.
   *
   * A class on the wrapper, not a node in the tree: MarkdownTextPrimitive
   * memoises on its props, and injecting an element per token would
   * re-parse the whole message on every one.
   */
  const streaming = useIsStreaming();
  const math = useMathPlugins();
  return (
    <div className={`ethos-markdown${streaming ? " ethos-streaming" : ""}`}>
      <MarkdownTextPrimitive
        remarkPlugins={math ? math.remark : REMARK_PLUGINS}
        rehypePlugins={math ? math.rehype : REHYPE_PLUGINS}
        smooth={smooth}
        preprocess={preprocessText}
        urlTransform={urlTransform}
        components={COMPONENTS}
        // Per-language overrides win over the code widget above, so a
        // ```chart fence becomes a chart and every other fence is
        // unaffected.
        componentsByLanguage={WIDGET_COMPONENTS_BY_LANGUAGE}
      />
    </div>
  );
}
