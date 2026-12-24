/**
 * Compare — shared constants (client + server safe, no secrets).
 * ------------------------------------------------------------------
 * One question, 2-4 text models answering side by side, then a judge
 * pass that compares them and writes one synthesized answer. Every call
 * is an ordinary gateway request under the user's own key, so a run
 * costs exactly the sum of its N member calls plus the judge call.
 *
 * ⚠️ THE FEATURE IS CALLED "CONSENSUS MODE" TO USERS AND "council" IN
 * THE CODE, AND THAT SPLIT IS DELIBERATE. Three internal names must not
 * follow the rename, because each one is a key into data we do not own:
 *
 *   1. COUNCIL_MEMBER_TAGS / COUNCIL_JUDGE_TAGS below are gateway
 *      spend-log tags. Renaming them silently detaches every future
 *      charge from the history already logged under "council", and the
 *      per-feature spend queries that read it.
 *   2. `ethos:councilConversations:<guestId>` in
 *      lib/chat/council-conversations.js keys each saved lineup in the
 *      user's own localStorage. A new key orphans every lineup already
 *      stored on every device.
 *   3. /api/council/judge is called by lib/council/run.js. It is not a
 *      URL anyone sees or bookmarks, and renaming it would only create
 *      a window where a loaded page calls a path the new deploy no
 *      longer serves.
 *
 * The USER-FACING route has changed twice: /council and /consensus both
 * 308-redirect to /compare (next.config.mjs).
 */

/**
 * Where the feature lives.
 *
 * ⚠️ THE VALUE IS THE PRODUCT NAME; THE IDENTIFIER IS NOT. The feature
 * is called Compare to readers and `council` to this codebase, and that
 * split is deliberate — see the note above. Renaming the constant,
 * lib/council/* or /api/council/judge would touch every import for no
 * reader-visible gain, and the judge endpoint in particular cannot be
 * renamed safely: a page loaded before the deploy would keep calling
 * the old path.
 */
export const COUNCIL_PATH = "/compare";

export const COUNCIL_MIN_MEMBERS = 2;
export const COUNCIL_MAX_MEMBERS = 4;

/**
 * The judge is OPT-IN: a council runs without one unless the reader picks
 * a judge model, in which case the cards give up a third of the width to
 * the Summary / Analysis rail. NO_JUDGE is the picker's "None" value.
 */
export const NO_JUDGE = "none";

/**
 * Suggested judge once the reader opts in: fast and cheap, PRO tier.
 * Measured over four answers: ~2.5s and ~$0.0002 with search switched off
 * (see app/api/council/judge). deepseek-v4-flash reasoned for 80s+ on
 * the same job.
 */
export const DEFAULT_JUDGE_MODEL = "gpt-5.6-luna";

/**
 * The text models a council may use — a CURATED LINEUP, not "whatever the
 * gateway happens to serve". A comparison is only worth reading if the
 * panel was chosen on purpose.
 *
 * ⚠️ THESE ARE THE GATEWAY'S BARE `model_name` VALUES — the same form
 * DEFAULT_JUDGE_MODEL above uses, and what lib/ai/gateway.js reads into
 * `model.id`. A model published under any other name (a provider prefix,
 * a date suffix) will not match and will not appear; eligibility.js says
 * so in the console in development rather than leaving it a mystery.
 *
 * DEFAULT_JUDGE_MODEL must stay in this set, or the suggested judge
 * cannot be selected. Image councils do NOT consult this list — they have
 * their own rule — and Classic chat never consults it at all.
 */
/**
 * ⚠️ TWO ROWS PER PROVIDER, AND THE SECOND ONE IS THE POINT. A lineup
 * of flagships alone is a lineup only an Enterprise account can field.
 * Measured 2026-10-25: of the thirteen models this list used to name,
 * exactly TWO were PRO tier — so a Pro subscriber opened Consensus,
 * which needs two models to run, and was offered precisely two. No
 * margin, and nine of the ten providers unreachable.
 *
 * Meanwhile twelve PRO-tier models passed every Consensus rule and were
 * excluded for one reason only: nobody had added them here. So each
 * provider now gets its premium entry AND its accessible one where the
 * gateway publishes one. Pro goes 2 -> 11 selectable and 2 -> 10
 * providers; Enterprise goes 13 -> 24.
 *
 * ⚠️ ADD-ONLY, DELIBERATELY. Nothing was removed even where the lineup
 * looks lopsided (three gpt-5.6 variants): a saved conversation's lineup
 * is filtered against this set on reopen (council-screen.jsx), so
 * dropping an id silently edits panels people already ran. And
 * DEFAULT_JUDGE_MODEL must stay in the set or the suggested judge cannot
 * be selected.
 */
export const COUNCIL_TEXT_MODELS = new Set([
  /* OpenAI */    "gpt-5.6-sol", "gpt-5.6-terra", "gpt-5.6-luna", "gpt-oss-120b",
  /* Anthropic */ "claude-opus-5", "claude-sonnet-5", "claude-fable-5", "claude-haiku-4.5",
  /* Google */    "gemini-2.5-pro", "gemini-3.7-flash",
  /* xAI */       "grok-4.6", "grok-4.5",
  /* DeepSeek */  "deepseek-v4-pro", "deepseek-v4-flash",
  /* Zhipu */     "glm-5.3", "glm-4.7-flash",
  /* Moonshot */  "kimi-k3",
  /* MiniMax */   "minimax-m3",
  /* Alibaba */   "qwen3.8-max", "qwen3.7-max",
  /* Mistral */   "mistral-large-4-0",
  /* NVIDIA */    "nemotron-3.5-lightning",
  /* Xiaomi */    "mimo-v2.6-pro",
  /* Tencent */   "hy3",
]);

/** Lowest plan that may use Consensus — see lib/council/eligibility.js. */
export const COUNCIL_MIN_PLAN = "pro";

/**
 * Spend-log labels (gateway `x-litellm-tags`). "council" marks the whole
 * turn; the second tag says which call this was.
 *
 * ⚠️ DO NOT RENAME THESE TO "compare" (or "consensus"). They are the key
 * the gateway's spend history is already written under — see the warning
 * at the top of this file. The feature has now been renamed twice and
 * these tags have survived both, on purpose: renaming them would split
 * the spend history in two, with no way to add the old rows back.
 */
export const COUNCIL_MEMBER_TAGS = ["council", "council-member"];
export const COUNCIL_JUDGE_TAGS = ["council", "council-judge"];

/** The judge's three markdown sections — parsed back out by splitJudge(). */
export const JUDGE_WINNER_HEADING = "## Winner";
export const JUDGE_VERDICT_HEADING = "## Verdict";
export const JUDGE_SYNTHESIS_HEADING = "## Synthesis";
