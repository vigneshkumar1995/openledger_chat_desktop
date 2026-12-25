/**
 * The shared texts say "this browser" where a desktop app means this computer.
 * English only: the other languages build the phrase in their own ways.
 * What a real browser does ("open it in any browser") is left alone.
 */
const WORDS = [
  [/Clearing your browser data may delete it/g, "Deleting the app’s data deletes it"],
  [/clear this browser's data/g, "delete the app’s data"],
  [/clearing site data clears all of it/g, "deleting the app’s data clears all of it"],
  [/supported in this browser/g, "supported in this app"],
  [/blocked in this browser/g, "blocked on this computer"],
  [/in your browser(?:'s site)? settings/g, "in your computer’s settings"],
  [/\b(?:in|on) (?:this|your) browser\b(?!')/g, "on this computer"],
  [/\bin this browser's history/g, "on this computer"],
  [/\bfrom this browser\b/g, "from this computer"],
  [/\bThis browser (is out of storage|can't record)/g, "This computer $1"],
];
const say = (text) => (text.includes("browser") || text.includes("site data") ? WORDS.reduce((out, [from, to]) => out.replace(from, to), text) : text);
export const desktopWords = (value) => (typeof value === "string" ? say(value) : value && typeof value === "object" ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, desktopWords(v)])) : value);
