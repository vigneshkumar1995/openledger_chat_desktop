/** The line an empty chat opens with, in the app's languages. */
const LINES = {
  en: ["Good morning", "Good afternoon", "Good evening"],
  es: ["Buenos días", "Buenas tardes", "Buenas noches"],
  pt: ["Bom dia", "Boa tarde", "Boa noite"],
  ru: ["Доброе утро", "Добрый день", "Добрый вечер"],
  zh: ["早上好", "下午好", "晚上好"],
  ja: ["おはようございます", "こんにちは", "こんばんは"],
  ko: ["좋은 아침입니다", "좋은 오후입니다", "좋은 저녁입니다"],
};
export function greeting(lang, hour = new Date().getHours()) {
  const lines = LINES[String(lang ?? "").slice(0, 2)] ?? LINES.en;
  if (hour >= 5 && hour < 12) return lines[0];
  return hour >= 12 && hour < 18 ? lines[1] : lines[2];
}

/** "ada.lovelace42@example.com" is greeted as "Ada". An X handle is greeted as it is written. */
export function firstName(name) {
  const text = String(name ?? "").trim();
  if (text.startsWith("@")) return text;
  const word = /^\p{L}+/u.exec(text.replace(/@.*$/, ""))?.[0] ?? "";
  return word ? word[0].toUpperCase() + word.slice(1) : "";
}
