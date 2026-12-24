/** Desktop: the language is an app preference. The main process also tells the backend. */
import { DEFAULT_LANGUAGE, LANG_COOKIE, isLanguage } from "@/lib/i18n/config";
import { getCookie, setCookie } from "cookies-next";

export { DEFAULT_LANGUAGE };
export function writeLanguageCookie(lang) {
  if (!isLanguage(lang)) return;
  setCookie(LANG_COOKIE, lang);
  void window.heyopen.preferences.setLanguage(lang);
}
export function savedLanguage() {
  const saved = getCookie(LANG_COOKIE);
  if (isLanguage(saved)) return saved;
  const system = String(navigator.language || "").slice(0, 2).toLowerCase();
  return isLanguage(system) ? system : DEFAULT_LANGUAGE;
}
export function switchAppLanguage(lang) {
  if (!isLanguage(lang)) return;
  writeLanguageCookie(lang);
  window.location.reload();
}
export const switchPagesLanguage = (_router, lang) => switchAppLanguage(lang);
