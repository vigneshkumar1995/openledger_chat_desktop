/**
 * One i18next instance per render — per request on the server, per page
 * in the browser. Never the global singleton: two requests in different
 * languages would otherwise share it, and the last one to switch wins.
 *
 * ⚠️ SYNCHRONOUS. Resources are handed in already loaded (loadResources),
 * so `initAsync: false` makes t() usable on the very first render. That
 * is what keeps the server's HTML and the browser's first render equal.
 */
import i18next from "i18next";
import { initReactI18next } from "react-i18next";
import { DEFAULT_LANGUAGE } from "./config";
import { registerActiveI18n } from "./translate";

export function createI18n({ lang, resources }) {
  const instance = i18next.createInstance();
  const namespaces = Object.keys(resources?.[DEFAULT_LANGUAGE] || {});
  instance.use(initReactI18next).init({
    lng: lang,
    fallbackLng: DEFAULT_LANGUAGE,
    supportedLngs: Object.keys(resources || {}),
    resources: resources || {},
    ns: namespaces,
    defaultNS: namespaces.includes("common") ? "common" : namespaces[0],
    initAsync: false,
    returnNull: false,
    /* React escapes already; escaping again would print &amp; etc. */
    interpolation: { escapeValue: false },
    react: { useSuspense: false },
  });
  /* Browser only: one page, one language. On the server several
     requests share the module, so nothing is registered there. */
  if (typeof window !== "undefined") registerActiveI18n(instance);
  return instance;
}
