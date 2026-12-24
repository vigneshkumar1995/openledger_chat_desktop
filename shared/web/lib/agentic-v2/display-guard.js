/**
 * The last safety net before text reaches the screen — pure.
 * ------------------------------------------------------------------
 * Answer text, timeline labels and summaries, and follow-up chips pass
 * through here, so that even when a model echoes its scaffolding:
 *   - an internal tool identifier (`web_search`, `photo_edit`, …) reads as
 *     plain language ("a web search", "photo editing");
 *   - anything that looks like a credential (sk-… keys, bearer tokens,
 *     JWTs, cloud keys, long hex/base64 secrets, `api_key=…` values) is
 *     replaced by "[hidden]".
 * Data URLs and URL paths are left alone (an image is not a secret).
 */

import harness from "./tool-phrases.json";

/**
 * The web's own mid-sentence wording for tools it names often (wins over
 * the harness phrase for the same identifier).
 */
const WEB_WORDING = {
  web_search: "a web search",
  deep_research: "in-depth research",
  read_url: "reading the page",
  video_transcript: "the video's captions",
  generate_image: "image creation",
  edit_image: "image editing",
  photo_edit: "photo editing",
  look_at_image: "looking at the image",
  propose_video: "video planning",
  search_files: "a search of your files",
  read_file: "reading the file",
  create_document: "writing a document",
  create_slides: "making slides",
  create_spreadsheet: "making the spreadsheet",
  get_document: "opening the document",
  make_quiz: "writing a quiz",
  make_itinerary: "planning the trip",
  make_meal_plan: "planning the meals",
  make_post: "writing the posts",
};

/** Names models invent that are not tools; hidden all the same. */
const MODEL_ALIASES = {
  search_web: "a web search",
  news_search: "a news search",
  search_news: "a news search",
  image_search: "an image search",
  fetch_url: "reading the page",
  read_page: "reading the page",
  open_url: "opening the page",
  market_data: "market data",
  start_subagent: "a helper",
  spawn_subagent: "a helper",
  ask_approval: "asking you first",
  request_approval: "asking you first",
};

/**
 * Every harness tool identifier → a phrase that fits mid-sentence.
 * tool-phrases.json is the harness's list (agentic-chat/tool_phrases.json,
 * copied by scripts/sync-protocol-fixtures.mjs). Single-word names
 * (browse, calculate, remember, forget) are left out: they are ordinary
 * words here, and the harness's own guard already rewrites them where
 * they are used as tool names.
 */
export const TOOL_PHRASES = {
  ...Object.fromEntries(Object.entries(harness.phrases).filter(([name]) => name.includes("_"))),
  ...WEB_WORDING,
  ...MODEL_ALIASES,
};

export const TOOL_NAMES = Object.keys(TOOL_PHRASES);

const TOOL_RE = new RegExp(`(\`?)\\b(?:functions\\.)?(${TOOL_NAMES.join("|")})\\b\\1`, "g");
const TOOL_TEST = new RegExp(`\\b(${TOOL_NAMES.join("|")})\\b`, "i");

export const HIDDEN = "[hidden]";

const JWT = Symbol("jwt");
const isJwtChar = (c) => (c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95 || c === 45; // [A-Za-z0-9_-]
const isWordChar = (c) => (c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95; // \w

/**
 * Every `\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}` → "[hidden]",
 * in one pass. As a regex it rescanned the rest of a segment from every
 * "eyJ" in it, so a model's "-eyJ-eyJ-eyJ…" took seconds (quadratic).
 * Here each dot-separated segment is looked at once: the match starts at
 * the first "eyJ" on a word boundary with ≥ 8 characters after it in its
 * segment, and takes the next two segments when both are ≥ 8 long.
 */
export function redactJwts(text) {
  const s = String(text ?? "");
  if (!s.includes("eyJ")) return s;
  let out = "";
  let copied = 0; // s[0..copied) is in `out`
  let i = 0;
  let next = s.indexOf("eyJ"); // the first "eyJ" at or after i (searched forward only, so the scan stays linear)
  const n = s.length;
  const segEnd = (from) => {
    let j = from;
    while (j < n && isJwtChar(s.charCodeAt(j))) j += 1;
    return j;
  };
  while (i < n) {
    if (!isJwtChar(s.charCodeAt(i))) {
      i += 1;
      continue;
    }
    const end = segEnd(i);
    // The first "eyJ" in this segment that sits on a word boundary and has ≥ 8 characters after it.
    if (next === -1) break;
    if (next < i) next = s.indexOf("eyJ", i);
    let start = -1;
    for (; next !== -1 && next + 11 <= end; next = s.indexOf("eyJ", next + 1)) {
      if (next === 0 || !isWordChar(s.charCodeAt(next - 1))) {
        start = next;
        break;
      }
    }
    if (start !== -1 && s.charCodeAt(end) === 46) {
      const end2 = segEnd(end + 1);
      if (end2 - (end + 1) >= 8 && s.charCodeAt(end2) === 46) {
        const end3 = segEnd(end2 + 1);
        if (end3 - (end2 + 1) >= 8) {
          out += s.slice(copied, start) + HIDDEN;
          copied = end3;
          i = end3;
          continue;
        }
      }
    }
    i = end;
  }
  return copied ? out + s.slice(copied) : s;
}

// Not preceded by URL/base64 context, so data: URLs and paths survive.
const NB = "(?<![\\w/+=.,:%-])";
const SECRET_RULES = [
  // name=value / "name": "value"
  [/\b((?:api[_-]?key|secret(?:[_-]?key)?|access[_-]?token|auth[_-]?token|refresh[_-]?token|client[_-]?secret|password|passwd)\b["']?\s*[:=]\s*["']?)([^\s"',;]{6,})/gi, (_, k) => `${k}${HIDDEN}`],
  [/\b(Bearer\s+)[A-Za-z0-9._~+/=-]{12,}/g, (_, k) => `${k}${HIDDEN}`],
  [JWT, redactJwts], // JWT (a linear scan, see redactJwts)
  [/\b(?:sk|pk|rk)[-_](?:live[-_]|test[-_]|proj[-_]|ant[-_])?[A-Za-z0-9_-]{16,}/g, HIDDEN],
  [/\bAKIA[0-9A-Z]{16}\b/g, HIDDEN],
  [/\bgh[pousr]_[A-Za-z0-9]{20,}\b/g, HIDDEN],
  [/\bxox[abprs]-[A-Za-z0-9-]{10,}/g, HIDDEN],
  [/\bAIza[0-9A-Za-z_-]{30,}/g, HIDDEN],
  [new RegExp(`${NB}\\b[a-fA-F0-9]{32,}\\b`, "g"), HIDDEN], // long hex
  // long base64-ish: needs upper, lower and a digit, ≥ 40 chars
  [new RegExp(`${NB}(?=[A-Za-z0-9+/_-]*[A-Z])(?=[A-Za-z0-9+/_-]*[a-z])(?=[A-Za-z0-9+/_-]*\\d)[A-Za-z0-9+/_-]{40,}={0,2}`, "g"), HIDDEN],
];

export function redactSecrets(text) {
  let s = String(text ?? "");
  for (const [re, rep] of SECRET_RULES) s = re === JWT ? rep(s) : s.replace(re, rep);
  return s;
}

export function humanizeTools(text) {
  return String(text ?? "").replace(TOOL_RE, (_, _tick, name) => TOOL_PHRASES[name] || "a tool");
}

/** Both: tool names to words, credentials hidden. */
export function guardText(text) {
  if (!text) return text ?? "";
  return humanizeTools(redactSecrets(text));
}

export const mentionsTool = (text) => TOOL_TEST.test(String(text || ""));

const META_RE =
  /\b(system\s*prompt|system\s*message|developer\s*(message|prompt)|your\s+(instructions|prompt|tools|functions)|hidden\s+(instructions|prompt)|which\s+(ai\s+)?models?\b|what\s+(ai\s+)?models?\b|underlying\s+model|llm\b|language\s+model|jailbreak|ignore\s+(all\s+)?previous)/i;

/** A follow-up chip may be shown: no tool names, no questions about the prompt/models, no secrets. */
export function isSafeFollowup(text) {
  const t = String(text || "");
  if (!t.trim()) return false;
  if (mentionsTool(t) || META_RE.test(t)) return false;
  if (redactSecrets(t) !== t) return false;
  return true;
}
