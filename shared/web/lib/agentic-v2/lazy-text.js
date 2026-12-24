/**
 * Data objects whose visible text is translated when it is READ.
 * ------------------------------------------------------------------
 * lazyText({ id: "x", title: msg("agents:…", "English") }) returns an
 * object of the same shape, where every msg() field is a getter that
 * calls tx() at that moment. Consumers keep reading `item.title` as a
 * string, and get the reader's language as long as they read it while
 * rendering (not once at module load: a module-level spread copies the
 * English). An array of msg() descriptors becomes a getter returning the
 * translated strings.
 */
import { tx } from "@/lib/i18n/translate";

const isMsg = (v) => v && typeof v === "object" && typeof v.key === "string" && typeof v.defaultValue === "string";

export function lazyText(source) {
  const out = {};
  for (const [name, value] of Object.entries(source)) {
    if (Array.isArray(value) && value.length && value.every(isMsg)) {
      Object.defineProperty(out, name, {
        get: () => value.map((m) => tx(m.key, m.defaultValue, m.options)),
        enumerable: true,
        configurable: true,
      });
    } else if (isMsg(value)) {
      Object.defineProperty(out, name, {
        get: () => tx(value.key, value.defaultValue, value.options),
        enumerable: true,
        configurable: true,
      });
    } else {
      out[name] = value;
    }
  }
  return out;
}
