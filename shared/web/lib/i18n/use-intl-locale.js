/**
 * In components: the Intl locale of the language this page renders in.
 *
 *   const locale = useIntlLocale();
 *   new Intl.DateTimeFormat(locale, { month: "short" }).format(date)
 *
 * Its own module because react-i18next's server build (the one route
 * handlers and server components get) has no hooks: format.js, which
 * route handlers import, must not import react-i18next.
 */
import { useTranslation } from "react-i18next";
import { intlLocaleFor } from "./format";

export function useIntlLocale() {
  const { i18n } = useTranslation();
  return intlLocaleFor(i18n.language);
}
