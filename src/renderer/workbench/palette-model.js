/** Ranking for the palette: exact, then start, then word start, then inside, then letters in order. */
export function score(query, text) {
  const q = query.trim().toLowerCase();
  const t = String(text ?? "").toLowerCase();
  if (!q) return 1;
  if (t === q) return 100;
  if (t.startsWith(q)) return 80;
  if (t.split(/[\s\-/]+/).some((w) => w.startsWith(q))) return 60;
  if (t.includes(q)) return 40;
  const words = q.split(/\s+/);
  if (words.length > 1 && words.every((w) => t.includes(w))) return 30;
  if (q.length < 3) return 0;
  let at = -1;
  for (const c of q.replace(/\s+/g, "")) {
    at = t.indexOf(c, at + 1);
    if (at < 0) return 0;
  }
  return 10;
}

/** Best matches of each section, in section order; a section whose best hit is weak moves below stronger ones. */
export function rank(query, sections, { limit = 8 } = {}) {
  const found = sections
    .map((section, order) => {
      const items = section.items
        .map((item, i) => ({ item, i, points: item.found ? 35 : Math.max(score(query, item.label), score(query, item.hint) * 0.5) }))
        .filter((x) => x.points > 0)
        .sort((a, b) => b.points - a.points || a.i - b.i)
        .slice(0, query.trim() ? limit : (section.initial ?? limit));
      return { ...section, order, best: items[0]?.points ?? 0, items: items.map((x) => x.item) };
    })
    .filter((s) => s.items.length);
  return query.trim() ? found.sort((a, b) => b.best - a.best || a.order - b.order) : found;
}
