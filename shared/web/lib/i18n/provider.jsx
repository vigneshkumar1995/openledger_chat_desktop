"use client";

/**
 * Hands a page's translations to every component below it (both routers).
 * `lang` and `resources` come from the server — getStaticProps /
 * getServerSideProps on the Pages Router, the root layout on the App
 * Router — so the first browser render matches the server's HTML.
 */
import { useMemo } from "react";
import { I18nextProvider } from "react-i18next";
import { createI18n } from "./create-i18n";

export function I18nProvider({ lang, resources, children }) {
  const i18n = useMemo(() => createI18n({ lang, resources }), [lang, resources]);
  return <I18nextProvider i18n={i18n}>{children}</I18nextProvider>;
}
