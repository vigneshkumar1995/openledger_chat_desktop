/**
 * The languages this site speaks, and how a reader's is chosen.
 * ------------------------------------------------------------------
 * ⚠️ IMPORT-FREE ON PURPOSE. middleware.js, the Pages Router, the App
 * Router and the unit tests all read this file; nothing here may pull
 * React, i18next or the app's auth stack into the edge bundle.
 *
 * English is the default and the complete reference set: every other
 * language must carry the same keys (scripts/i18n-check.mjs).
 */

/* pt = Brazilian Portuguese, zh = Simplified Chinese (user, 2026-12-14). */
export const LANGUAGES = Object.freeze(["en", "ko", "ja", "es", "pt", "zh", "ru"]);
export const DEFAULT_LANGUAGE = "en";

/** Each language in its own script, for the switcher. */
export const LANGUAGE_LABELS = Object.freeze({
  en: "English",
  ko: "한국어",
  ja: "日本語",
  es: "Español",
  pt: "Português",
  zh: "简体中文",
  ru: "Русский",
});

/** og:locale values (language_TERRITORY). */
export const OG_LOCALES = Object.freeze({
  en: "en_US",
  ko: "ko_KR",
  ja: "ja_JP",
  es: "es_ES",
  pt: "pt_BR",
  zh: "zh_CN",
  ru: "ru_RU",
});

/** Intl formatting locales for dates and numbers. */
export const INTL_LOCALES = Object.freeze({
  en: "en-US",
  ko: "ko-KR",
  ja: "ja-JP",
  es: "es-ES",
  pt: "pt-BR",
  zh: "zh-CN",
  ru: "ru-RU",
});

/**
 * The reader's choice, readable by the server on every request so the
 * first render is already in their language (no flash, no hydration
 * mismatch). Not httpOnly: the switcher writes it from the page.
 */
export const LANG_COOKIE = "heyopen_lang";
export const LANG_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

/**
 * The language the middleware chose for a request that arrived without
 * the cookie, handed to the App Router's root layout on that same
 * request (the cookie it sets only exists from the next one).
 */
export const LANG_REQUEST_HEADER = "x-heyopen-lang";

/**
 * Country → language. Anything not listed is English. Spain and the
 * Spanish-speaking countries of Latin America; NOT the US (2026-12-03
 * decision).
 */
/* Brazil, Portugal and the Portuguese-speaking African countries. */
const PORTUGUESE_COUNTRIES = ["BR", "PT", "AO", "MZ", "CV", "GW", "ST", "TL"];
/* Simplified Chinese is the one offered; Taiwan, Hong Kong and Macau read it too. */
const CHINESE_COUNTRIES = ["CN", "TW", "HK", "MO", "SG"];
const RUSSIAN_COUNTRIES = ["RU", "BY", "KZ", "KG"];
const SPANISH_COUNTRIES = [
  "ES", "MX", "AR", "CO", "CL", "PE", "VE", "EC", "GT", "CU",
  "BO", "DO", "HN", "PY", "SV", "NI", "CR", "PA", "UY", "PR",
];
export const COUNTRY_LANGUAGE = Object.freeze({
  KR: "ko",
  JP: "ja",
  ...Object.fromEntries(SPANISH_COUNTRIES.map((cc) => [cc, "es"])),
  ...Object.fromEntries(PORTUGUESE_COUNTRIES.map((cc) => [cc, "pt"])),
  ...Object.fromEntries(CHINESE_COUNTRIES.map((cc) => [cc, "zh"])),
  ...Object.fromEntries(RUSSIAN_COUNTRIES.map((cc) => [cc, "ru"])),
});

/**
 * Pages Router routes (pages/). Only these take a /ko, /ja, /es prefix;
 * the App Router ignores Next's i18n routing entirely, so a prefixed app
 * path is sent to its unprefixed self. lib/i18n/__tests__ checks this
 * list against pages/.
 */
export const PREFIXED_PAGES = Object.freeze([
  /* Not "/", "/models", "/memory", "/docs", "/help",
     "/private", "/privacy-policy" or "/terms": App Router pages now
     (app/(marketing)/). Their /ko, /ja and /es versions are redirected to
     the unprefixed page with the language remembered in the cookie, like
     every other app path.
     "/product" (the /product/chat demo, the last prefixed page) was
     removed on 2026-12-16; the prefix routing stays for a future one. */
]);

/**
 * Pages whose CONTENT is translated. Only these advertise hreflang
 * alternates and appear per-language in the sitemap; every other
 * prefixed page points its canonical at the English URL, so /ko/docs
 * (Korean header, English body) is never indexed as a duplicate.
 * Grows as Steps 4–5 translate more pages.
 */
export const TRANSLATED_PAGES = Object.freeze([
  /* Empty since /product/chat was removed (2026-12-16). */
]);

/**
 * Namespaces the App Router root layout does NOT send to the browser:
 * those used only by Pages Router landing pages (each page asks for its
 * own with withI18n), and "api", read only on the server by route
 * handlers (getServerT). The root layout loads every OTHER namespace, so
 * app text never waits on a list edit; a new landing page's namespace must
 * be added here to stay out of the app's payload.
 */
export const PAGE_ONLY_NAMESPACES = Object.freeze([
  "landing", "legal", "models", "api",
  /* site content (lib/i18n/content-documents.mjs): large, read on the server only */
  "toolsContent", "modelsContent", "seoContent", "pagesContent",
]);

/**
 * Namespaces only ONE App Router segment uses, loaded by that segment's
 * layout (<RouteNamespaces>, lib/i18n/route-namespaces.jsx) instead of
 * the root layout, so every other app page stops inlining them. Each
 * one's text must never render outside its segment: anywhere else it
 * would fall back to English. Measured 2026-12-06: the root payload was
 * ~238 KB (English) to ~550 KB (ja) of JSON per page; these two are
 * ~44 KB of the English and ~90 KB of a translated page.
 *   campaign, campaignTerms -> app/campaign/layout.js (components/campaign,
 *   lib/campaign; the landing loads its own through pages/index.js)
 *   memory, docs, help, private -> each one's app/(marketing)/<name>/page.js
 *   (components/<name>), which wraps its page in <RouteNamespaces>
 */
export const ROUTE_NAMESPACES = Object.freeze({
  campaign: Object.freeze(["campaign", "campaignTerms"]),
  memory: Object.freeze(["memory"]),
  docs: Object.freeze(["docs"]),
  help: Object.freeze(["help"]),
  private: Object.freeze(["private"]),
  /* app/(marketing)/layout.js: the landing home, its header and footer, the
     models pages and the content pages (pricing, faq, blog, alternatives…). */
  marketing: Object.freeze(["home", "marketingPages"]),
  /* app/ai-tools/layout.jsx: the AI Tools pages. */
  "ai-tools": Object.freeze(["tools"]),
});

export const isLanguage = (value) => LANGUAGES.includes(value);
