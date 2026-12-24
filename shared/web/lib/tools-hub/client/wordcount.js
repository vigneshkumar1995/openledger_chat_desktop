export const READING_WPM = 240;
export const SPEAKING_WPM = 130;

export const PLATFORM_LIMITS = Object.freeze([
  { id: "x", label: "X post", max: 280 },
  { id: "instagram", label: "Instagram caption", max: 2200 },
  { id: "linkedin", label: "LinkedIn post", max: 3000 },
  { id: "meta", label: "Meta description", max: 160 },
]);

const STOPWORDS = new Set(
  ("the and for are but not you all any can had her was one our out has his how its may new now old see two who did get him let say she too use that with have this will your from they know want been good much some time very when come here just like long make many more only over such take than them well were what into also back after first even most then there these thing think those through where which while would about could other their should because before being between both does doing each few further itself just own same so than under until again against below down during once off why yours yourself ourselves themselves")
    .split(" "),
);

const HAS_WORD = /[\p{L}\p{N}]/u;
const WORD = /[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*/gu;

const countWords = (text) => text.trim().split(/\s+/).filter(Boolean).length;

/** Pieces between sentence-ending marks that contain a letter or digit (linear: a regex here backtracked badly on long unpunctuated text). */
const countSentences = (text) => text.split(/[.!?…]+/).filter((p) => HAS_WORD.test(p)).length;

const countParagraphs = (text) => text.split(/\n\s*\n/).filter((p) => HAS_WORD.test(p)).length;

function topWords(text, limit = 6) {
  const counts = (text.toLowerCase().match(WORD) ?? [])
    .filter((w) => w.length > 2 && !STOPWORDS.has(w))
    .reduce((acc, w) => acc.set(w, (acc.get(w) ?? 0) + 1), new Map());
  return [...counts]
    .filter(([, n]) => n > 1)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([word, count]) => ({ word, count }));
}

/** "45 sec" or "3 min 20 s". */
export function formatDuration(seconds) {
  if (seconds < 60) return `${seconds} sec`;
  const min = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return rest ? `${min} min ${rest} s` : `${min} min`;
}

export function textStats(raw) {
  const text = String(raw ?? "");
  const words = countWords(text);
  const characters = Array.from(text).length;
  return {
    words,
    characters,
    charactersNoSpaces: Array.from(text.replace(/\s/g, "")).length,
    sentences: countSentences(text),
    paragraphs: countParagraphs(text),
    readingSeconds: Math.round((words / READING_WPM) * 60),
    speakingSeconds: Math.round((words / SPEAKING_WPM) * 60),
    limits: PLATFORM_LIMITS.map((l) => ({ ...l, used: characters, over: characters > l.max })),
    topWords: topWords(text),
  };
}
