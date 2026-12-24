/**
 * Hybrid retrieval — dense + sparse + Reciprocal Rank Fusion.
 * ------------------------------------------------------------------
 * Pure functions: given the enabled memories for a scope and the query's
 * embedding + text, return the top-K memory records to inject.
 *
 * RRF fuses the two rankings so a record that scores decently on BOTH
 * lists beats one that spikes on only one. Weighting shifts toward
 * keywords for short queries (Venice's heuristic).
 */

import {
  RRF_K,
  RRF_WEIGHTS_SHORT,
  RRF_WEIGHTS_LONG,
  SHORT_QUERY_WORDS,
  RETRIEVE_TOP_K,
  MIN_DENSE_SIMILARITY,
} from "./constants";
import { base64ToInt8, int8Cosine, quantize, normalize } from "./vectors";
import { tokenize, bm25Scores } from "./bm25";

/** Map<index,score> -> ranks (1 = best). Items absent from the map get no rank. */
function toRanks(scoreMap) {
  const ranked = [...scoreMap.entries()].sort((a, b) => b[1] - a[1]);
  const ranks = new Map();
  ranked.forEach(([idx], i) => ranks.set(idx, i + 1));
  return ranks;
}

/**
 * @param {Array} memories  enabled records for the scope
 * @param {Float32Array|null} queryEmbedding  raw (un-normalized) query vector;
 *   null ranks on keywords alone (the embedding call failed)
 * @param {string} queryText
 * @param {number} [topK]
 * @returns {Array} the chosen memory records, best first
 */
export function retrieve(memories, queryEmbedding, queryText, topK = RETRIEVE_TOP_K) {
  if (!memories || memories.length === 0) return [];

  // ---- dense ----
  const dense = new Map();
  if (queryEmbedding) {
    const { q: qInt8 } = quantize(normalize(Float32Array.from(queryEmbedding)));
    memories.forEach((m, i) => {
      try {
        const v = base64ToInt8(m.vector);
        dense.set(i, int8Cosine(qInt8, v));
      } catch {
        /* skip a corrupt record */
      }
    });
  }

  // ---- sparse ----
  const qTokens = tokenize(queryText);
  const docTokens = memories.map((m) => m.tokens || []);
  const sparse = bm25Scores(qTokens, docTokens);

  /**
   * ---- abstain floor ----
   * A candidate with no keyword overlap (bm25Scores only sets an entry
   * when score > 0, so a miss means `sparse.has(i)` is false) AND a weak
   * raw cosine is not actually relevant to this query - drop it before
   * ranking rather than let RRF rank it in anyway. RRF fuses RANKS, not
   * magnitudes, so with only a few records in the pool its top score
   * looks the same whether anything relevant exists or not; thresholding
   * the raw dense score here, before fusion, is where this can actually
   * be caught.
   */
  for (const [i, score] of dense) {
    if (score < MIN_DENSE_SIMILARITY && !sparse.has(i)) dense.delete(i);
  }

  // ---- fuse ----
  const denseRanks = toRanks(dense);
  const sparseRanks = toRanks(sparse);
  const w =
    qTokens.length <= SHORT_QUERY_WORDS ? RRF_WEIGHTS_SHORT : RRF_WEIGHTS_LONG;

  const fused = [];
  for (let i = 0; i < memories.length; i++) {
    const dr = denseRanks.get(i);
    const sr = sparseRanks.get(i);
    if (dr == null && sr == null) continue;
    const score =
      (dr != null ? w.dense / (RRF_K + dr) : 0) +
      (sr != null ? w.sparse / (RRF_K + sr) : 0);
    fused.push([i, score]);
  }
  fused.sort((a, b) => b[1] - a[1]);

  return fused.slice(0, topK).map(([i]) => memories[i]);
}
