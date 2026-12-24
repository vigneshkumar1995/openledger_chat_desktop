/**
 * Tiny BM25 — the sparse (keyword) half of hybrid retrieval.
 * ------------------------------------------------------------------
 * Hand-rolled, no dependency. Operates over the pre-tokenized `tokens`
 * array stored on each memory record and a freshly tokenized query.
 * The corpus is tens of short docs, so recomputing IDF per query is free.
 */

const STOPWORDS = new Set(
  ("a an and are as at be by for from has have i in is it its of on or that the to " +
    "was were will with you your me my we our they their he she his her this these those " +
    "do does did done can could would should not no yes but if then than so").split(" "),
);

/** Lowercase, strip punctuation, split, drop stopwords and 1-char tokens. */
export function tokenize(text) {
  if (!text) return [];
  return String(text)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter((t) => t.length > 1 && !STOPWORDS.has(t));
}

const K1 = 1.5;
const B = 0.75;

/**
 * Score every doc against the query. Returns a Map<index, score>.
 * @param {string[]} queryTokens
 * @param {string[][]} docsTokens  tokens[] per memory, same order as caller's list
 */
export function bm25Scores(queryTokens, docsTokens) {
  const N = docsTokens.length;
  const scores = new Map();
  if (N === 0 || queryTokens.length === 0) return scores;

  const avgdl =
    docsTokens.reduce((s, d) => s + d.length, 0) / N || 1;

  // document frequency per query term
  const df = new Map();
  for (const term of new Set(queryTokens)) {
    let c = 0;
    for (const d of docsTokens) if (d.includes(term)) c++;
    df.set(term, c);
  }

  for (let i = 0; i < N; i++) {
    const doc = docsTokens[i];
    if (doc.length === 0) continue;
    const tf = new Map();
    for (const t of doc) tf.set(t, (tf.get(t) || 0) + 1);

    let score = 0;
    for (const term of new Set(queryTokens)) {
      const f = tf.get(term) || 0;
      if (f === 0) continue;
      const n = df.get(term) || 0;
      const idf = Math.log(1 + (N - n + 0.5) / (n + 0.5));
      const denom = f + K1 * (1 - B + (B * doc.length) / avgdl);
      score += idf * ((f * (K1 + 1)) / denom);
    }
    if (score > 0) scores.set(i, score);
  }
  return scores;
}
