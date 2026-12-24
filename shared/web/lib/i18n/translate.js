/**
 * t() for code that is not a component — the sign-in error sentences in
 * lib/auth/*.js, data modules — called from event handlers in the
 * browser, where hooks are not available.
 *
 * The page's I18nProvider registers its instance here when it is created
 * in the browser (create-i18n.js). Anywhere else — the server, a unit test
 * with no provider — it answers from the English resources, so a caller
 * always gets a real sentence, never a raw key.
 *
 *   tx("auth:network")                → the sentence in the page's language
 *   tx("auth:providerOff", { provider: "Apple" })
 */
import i18next from "i18next";
import enAuth from "./locales/en/auth.json";
import enCommon from "./locales/en/common.json";
import enWaitlist from "./locales/en/waitlist.json";
import enCampaign from "./locales/en/campaign.json";

let active = null;

/** Called by createI18n in the browser; the latest page wins. */
export function registerActiveI18n(instance) {
  active = instance;
}

let english = null;
function englishInstance() {
  if (!english) {
    english = i18next.createInstance();
    english.init({
      lng: "en",
      resources: { en: { auth: enAuth, common: enCommon, waitlist: enWaitlist, campaign: enCampaign } },
      ns: ["auth", "common", "waitlist", "campaign"],
      defaultNS: "common",
      initAsync: false,
      interpolation: { escapeValue: false },
    });
  }
  return english;
}

/**
 * t() for code outside components: tx("ns:key", "English", { count }).
 * Every argument is passed through, so an inline English default and
 * interpolation options both survive.
 */
export function tx(...args) {
  return (active || englishInstance()).t(...args);
}

/** The active language, for Intl formatting outside components. */
export function activeLanguage() {
  return active?.language || "en";
}

/**
 * Tell our backends which language the reader is using, so text they
 * return (model descriptions, quest titles, error sentences) can come
 * back in it. Accept-Language is CORS-safelisted for values like "ko",
 * so adding it triggers no preflight. Browser only; a caller's own
 * header wins.
 */
export function withReaderLanguage(config) {
  if (typeof window !== "undefined" && config?.headers && !config.headers["Accept-Language"]) {
    config.headers["Accept-Language"] = activeLanguage();
  }
  return config;
}
