/**
 * Declare translatable text that lives in DATA rather than in a t() call:
 * tab lists, FAQ entries, error-code → message maps, menu definitions.
 *
 *   const TABS = [{ id: "chat", label: msg("landing:features.tabs.chat", "Chat") }];
 *   …
 *   <Tab>{t(tab.label.key, tab.label.defaultValue)}</Tab>      // or tm(t, tab.label)
 *
 * msg() does nothing at runtime except carry the key and its English. It
 * exists so `npm run i18n` (i18next-cli) can SEE the key and its English
 * in the source — a key only ever named inside an array would look unused
 * and be deleted from every language.
 *
 * @param {string} key           "namespace:dotted.key"
 * @param {string} defaultValue  the English
 * @param {object} [options]     e.g. { defaultValue_one, defaultValue_other }
 * @returns {{ key: string, defaultValue: string, options?: object }}
 */
export function msg(key, defaultValue, options) {
  return options ? { key, defaultValue, options } : { key, defaultValue };
}

/** Render a msg() descriptor with a t function: tm(t, item.label, { count }). */
export function tm(t, descriptor, values) {
  if (!descriptor) return "";
  if (typeof descriptor === "string") return descriptor;
  return t(descriptor.key, descriptor.defaultValue, { ...descriptor.options, ...values });
}

/**
 * For data that stores a KEY and renders it later with t(key): returns the
 * key unchanged, so existing code keeps working, while i18next-cli reads
 * the key and its English from this call. Always give the namespace.
 *
 *   { labelKey: msgKey("common:footer.links.models", "Models") }  →  t(link.labelKey)
 *
 * @param {string} key           "namespace:dotted.key"
 * @param {string} defaultValue  the English (read by the extractor only)
 * @param {object} [options]     plural defaults: { count: 0, defaultValue_one, defaultValue_other }
 * @returns {string} key
 */
export function msgKey(key, defaultValue, options) {
  return key;
}
