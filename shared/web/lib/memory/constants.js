/**
 * Memory feature — shared constants.
 * ------------------------------------------------------------------
 * Venice-style local-first memory: everything lives in the browser's
 * IndexedDB. The only server touch is a transient embedding call through
 * our gateway (see /api/memory/embed) — the proxy stores nothing.
 *
 * See the plan: lib/memory/README is intentionally absent; the module
 * headers carry the design notes.
 */

/** Fixed embedding width. Must match the gateway model's output size
 *  (proxy_server_config.yaml → text-embedding-3-small, output_vector_size). */
export const VECTOR_DIM = 1024;

/** Gateway model ids used by the feature. */
export const EMBED_MODEL = "text-embedding-3-small";
/**
 * Cheap + reliable for the extract-facts-as-JSON task. `auto-model` (the
 * free pool) is avoided — OpenRouter blocks :free variants under this
 * account's data policy. Extraction runs only every Nth turn, ~700 tokens.
 *
 * ⚠️ WAS "gpt-3.5-turbo" - OpenAI retired that model on 2026-10-23, and it
 * was never in our own chat catalog to begin with (confirmed by grepping
 * config/chat/*.yaml - it only ever appeared in proxy_server_config.yaml's
 * unrelated context_window_fallbacks map). pickModel()'s catalog check
 * therefore always missed, so extraction silently ran on whatever chat
 * model happened to be first in a given account's catalog - uncontrolled,
 * not a deliberate choice. gemini-3.1-flash-lite is deployed
 * (config/chat/primary.yaml, visibility: [Incognito] - already
 * internal-only, a good fit for a background task) and matches current
 * guidance for cheap/fast/JSON-reliable extraction work.
 */
export const EXTRACT_MODEL = "gemini-3.1-flash-lite";

/** Per-scope memory cap (Venice: 50 for the general pool). At the cap the
 *  lowest-importance record is dropped to make room. */
export const MAX_MEMORIES_PER_SCOPE = 50;

/** How many memories to inject into a prompt when the pool is too big to send whole. */
export const RETRIEVE_TOP_K = 8;

/** A fact pool that fits this many tokens (chars / 4) is injected whole,
 *  ordered by importance, so always-relevant facts never depend on the query. */
export const FACTS_TOKEN_BUDGET = 1500;

/** Document chunks get their own slots so they can never push a fact out. */
export const FILE_RETRIEVE_TOP_K = 3;

/** Stored-vector cosine at or above which an extracted fact counts as one we already have. */
export const DUPLICATE_SIMILARITY = 0.9;

/** Reciprocal Rank Fusion constant. */
export const RRF_K = 60;

/** RRF weights (dense, sparse). Short queries lean on keywords. */
export const RRF_WEIGHTS_SHORT = { dense: 0.3, sparse: 0.7 }; // query <= 4 words
export const RRF_WEIGHTS_LONG = { dense: 0.7, sparse: 0.3 };
export const SHORT_QUERY_WORDS = 4;

/**
 * Abstain floor for retrieval. Raw int8Cosine (pre-fusion, pre-rank) below
 * this AND zero BM25 hits means "not actually relevant" - dropped rather
 * than ranked in. Thresholding the FUSED RRF score instead would be wrong:
 * RRF only ever sees ranks, not magnitudes, so its top score looks the
 * same whether or not anything in the pool is relevant to begin with.
 * 0.15 is conservative (few false negatives) - raise it if irrelevant
 * memories are still getting injected.
 */
export const MIN_DENSE_SIMILARITY = 0.15;

/** Auto-extraction cadence: run once a conversation has this many user turns
 *  not yet extracted (flushPendingExtraction picks up shorter remainders). */
/*
 * ⚠️ EACH EXTRACTION IS A WHOLE EXTRA MODEL CALL, billed like any other,
 * and it lands on the SAME /v1/chat/completions endpoint as the chat
 * turn it follows — milliseconds later. In a proxy log that reads as a
 * duplicate request, which is exactly how it was reported.
 *
 * ⚠️ THIS WAS 1, AND 1 MEANS "EVERY REPLY". `isExtractionTurn` is
 * `count % N === 0`, so at 1 every single reply paid for a second
 * model call. Measured 2026-11-14 against a recording mock gateway:
 *
 *            3 text sends in one conversation
 *   N = 1 →  7 upstream completions  (3 chat + 3 extraction + 1 summary)
 *   N = 3 →  5 upstream completions  (3 chat + 1 extraction + 1 summary)
 *
 * The 1 came from commit e29a4c0 ("fact pick memory added as 1") while
 * this comment still said "kept at 3" — the file contradicted itself,
 * which is most of why a 2.3x bill went unnoticed. If you change it,
 * change these numbers with it.
 *
 * The call costs ~950 input tokens and grows with the window. Back at 3
 * deliberately: memory freshness is worth SOME extra calls, not one per
 * reply.
 *
 * ⚠️ AND IT CAN COST TWO. app/api/memory/extract/route.js retries once
 * when the model's output will not parse, so a bad turn is 2 extraction
 * calls, not 1 — see generateAndParse there.
 */
export const EXTRACT_EVERY_N_REPLIES = 3;

/** Extraction looks at this many recent messages of each role. */
export const EXTRACT_WINDOW_PER_ROLE = 5;

/**
 * Per-conversation summary pool — recalls what happened in a specific past
 * conversation, separate from the sparse cross-conversation facts above.
 * One row per conversation, upserted (merged), never competing with
 * MAX_MEMORIES_PER_SCOPE for eviction.
 */
/** Fire the incremental summarizer once this many new messages (user +
 *  assistant) have landed in a conversation since its last checkpoint. */
export const SUMMARIZE_EVERY_N_MESSAGES = 6;

/** Per-scope cap on stored conversation summaries. At the cap, the oldest
 *  (by updatedAt) is dropped. */
export const MAX_CONVERSATION_SUMMARIES = 30;

/** Clip each message before sending it to the summarizer - matches the
 *  facts extract route's own per-message clip. */
export const MAX_SUMMARY_INPUT_CHARS_PER_MSG = 2000;

/** Cap on the injected conversation-summaries block, mirroring
 *  MAX_MEMORY_CHARS's role for the facts block. */
export const MAX_CONVERSATION_SUMMARY_CHARS = 2000;

/** One-time catch-up pass, bounded so it never bursts the embeddings/chat
 *  endpoints on first load after this feature ships. */
export const MAX_BACKFILL_CONVERSATIONS = 20;

/** Importance is 1..10, lower = more important. Anything above this is
 *  treated as too trivial to keep (Venice drops importance > 8). */
export const MIN_IMPORTANCE_TO_KEEP = 8;

/**
 * Default user settings.
 *
 * ⚠️ BOTH MEMORY TOGGLES START OFF, AND THAT IS A DELIBERATE REVERSAL.
 * memoryEnabled and extractionEnabled were true: memory was on until
 * you turned it off. Nothing may now read or write a memory until the
 * reader has been asked, which is what the first-login dialog does
 * (components/onboarding/first-login-modal.jsx).
 *
 * ⚠️ THIS DOES NOT TOUCH ANYONE ALREADY USING THE APP. getSettings()
 * seeds a row the first time it is read, so an existing browser has
 * `true` STORED and the stored value wins over anything here. The v3
 * upgrade in db.js is what keeps it that way — see the note there.
 */
export const DEFAULT_SETTINGS = {
  memoryEnabled: false,
  extractionEnabled: false,
  /**
   * On unless the user switched it off themselves (owner decision,
   * 2026-12-03). Rows written under the old `false` default carry no
   * marker and read as on; see withEffectiveSharing in db.js.
   */
  shareWithExternalModels: true,
  assistantReplyCount: 0,
  /**
   * Has the reader been asked yet? false shows the first-login dialog;
   * either button answers it. Device-wide, like the settings row it
   * lives in — see the note on SETTINGS_ID in db.js.
   */
  onboardingAnswered: false,
  /** One-time conversation-summary catch-up pass has run (or was capped and
   *  deliberately not retried - see MAX_BACKFILL_CONVERSATIONS). */
  conversationBackfillDone: false,
  /**
   * What happened the last time each background pass ran - surfaced in
   * components/modals/memory-modal.jsx so "did it actually do anything"
   * is visible without opening devtools. `outcome` is one of "none"
   * (never run), "added", "updated", "skipped" (ran, nothing new), or
   * "error". `detail` is a short qualitative string only, never a raw
   * error message - this is shown directly in the UI.
   */
  lastExtractionStatus: { at: 0, outcome: "none", detail: "" },
  lastSummaryStatus: { at: 0, outcome: "none", detail: "" },
};

/* ------------------------------------------------------------------ */
/* Phase 3: file memory                                               */
/* ------------------------------------------------------------------ */

/** Chunk size / overlap for uploaded documents, in characters. */
export const FILE_CHUNK_SIZE = 1200;
export const FILE_CHUNK_OVERLAP = 200;

/** Reject a file before parsing if it's larger than this. */
export const MAX_FILE_BYTES = 10 * 1024 * 1024; // 10 MB

/** Truncate a single document's chunks at this count (~240K chars). */
export const MAX_CHUNKS_PER_FILE = 200;

/** Files live in their own per-scope budget — separate from
 *  MAX_MEMORIES_PER_SCOPE — so uploading a document can never evict a
 *  manually-saved or extracted fact. At the cap, the oldest file (and all
 *  of its chunks) is dropped to make room for a new upload. */
export const MAX_FILES_PER_SCOPE = 10;

export const ACCEPTED_FILE_EXTENSIONS = ["pdf", "txt", "md"];
export const ACCEPTED_FILE_ACCEPT_ATTR =
  ".pdf,.txt,.md,application/pdf,text/plain,text/markdown";

/** Matches the /api/memory/embed route's MAX_INPUTS cap — batch larger
 *  uploads into calls of this size. */
export const EMBED_BATCH_SIZE = 32;
