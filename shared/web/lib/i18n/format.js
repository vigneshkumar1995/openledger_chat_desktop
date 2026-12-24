/**
 * Dates, numbers and money in the reader's language.
 * ------------------------------------------------------------------
 * Replaces hard-coded toLocaleString("en-US", …). Two ways in:
 *
 *   Components (client or server-rendered) — useIntlLocale() from
 *   ./use-intl-locale (kept apart: this file must stay hook-free for
 *   route handlers):
 *     const locale = useIntlLocale();
 *     value.toLocaleString(locale, { maximumFractionDigits: 2 })
 *     new Intl.DateTimeFormat(locale, { month: "short", day: "numeric" }).format(date)
 *
 *   Plain modules (event handlers, lib code that runs in the browser):
 *     value.toLocaleString(intlLocale())
 *
 * ⚠️ In a component ALWAYS use the hook. It reads the language from the
 * page's i18n provider, which is the same on the server and in the
 * browser; intlLocale() reads a browser-only global, so a server render
 * would format in English and the browser in Korean — a hydration error.
 *
 * Server components / route handlers: intlLocaleFor(await getRequestLanguage()).
 */
import { DEFAULT_LANGUAGE, INTL_LOCALES } from "./config";
import { activeLanguage } from "./translate";

export const intlLocaleFor = (lang) => INTL_LOCALES[lang] || INTL_LOCALES[DEFAULT_LANGUAGE];

/** Outside components only (see above). */
export const intlLocale = () => intlLocaleFor(activeLanguage());

