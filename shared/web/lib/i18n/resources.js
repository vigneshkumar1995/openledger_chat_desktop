/**
 * Translation resources: lib/i18n/locales/<lang>/<namespace>.json.
 * ------------------------------------------------------------------
 * The loader map is GENERATED (lib/i18n/loaders.generated.js, by
 * `npm run i18n`): every file named literally, so each becomes its own
 * chunk and a page only loads its own namespaces in its own language
 * (plus English, the fallback for a key a translation has not caught up
 * with). A template import would pack every file into every page.
 *
 * Which namespaces a page loads:
 *   - Pages Router pages list theirs in getStaticProps / getServerSideProps
 *     (lib/i18n/pages.js), e.g. ["landing", "waitlist", "auth"].
 *   - App Router pages get APP_NAMESPACES from the root layout: every
 *     namespace except the landing-only ones in PAGE_ONLY_NAMESPACES and
 *     the per-segment ones in ROUTE_NAMESPACES, which that segment's
 *     layout adds (lib/i18n/route-namespaces.jsx).
 */
import { DEFAULT_LANGUAGE, PAGE_ONLY_NAMESPACES, ROUTE_NAMESPACES, isLanguage } from "./config";
import { LOADERS, NAMESPACES } from "./loaders.generated";

export { NAMESPACES };

const ROUTE_ONLY = new Set(Object.values(ROUTE_NAMESPACES).flat());

/**
 * What the App Router root layout sends to every app page: all but the
 * landing-only namespaces and those one segment loads for itself
 * (ROUTE_NAMESPACES, lib/i18n/route-namespaces.jsx).
 */
export const APP_NAMESPACES = Object.freeze(
  NAMESPACES.filter((ns) => !PAGE_ONLY_NAMESPACES.includes(ns) && !ROUTE_ONLY.has(ns)),
);

async function loadOne(lang, namespaces) {
  const entries = await Promise.all(
    namespaces.map(async (ns) => {
      const mod = await LOADERS[lang][ns]();
      return [ns, mod.default ?? mod];
    }),
  );
  return Object.fromEntries(entries);
}

/**
 * Resources for one page: its namespaces in its language, plus English.
 * JSON-serialisable, so it can travel as page props to the browser.
 *
 * @returns {Promise<{ lang: string, resources: Record<string, Record<string, object>> }>}
 */
export async function loadResources(lang, namespaces = NAMESPACES) {
  const safe = isLanguage(lang) ? lang : DEFAULT_LANGUAGE;
  const wanted = namespaces.filter((ns) => NAMESPACES.includes(ns));
  const resources = { [DEFAULT_LANGUAGE]: await loadOne(DEFAULT_LANGUAGE, wanted) };
  if (safe !== DEFAULT_LANGUAGE) resources[safe] = await loadOne(safe, wanted);
  return { lang: safe, resources };
}
