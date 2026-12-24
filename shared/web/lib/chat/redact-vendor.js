/**
 * The infrastructure vendors behind the gateway, which must never be
 * named to a user, on screen or in anything the browser receives.
 * ------------------------------------------------------------------
 * The ONE list. Every filter that keeps a vendor out of user-facing text
 * (model descriptions, provider errors, the Agentic error card, driver
 * badges) asks this module, so adding a vendor here covers all of them.
 *
 * Client-safe: no server imports.
 */

/* Spelled backwards so this list, which ships to the browser, does not
   itself put the names in the bundle. Matched anywhere in a word. */
const REVERSED_VENDORS = [
  "ecinev",
  "retuornepo",
  "mlletil",
  "ipalmia",
  "norfni",
  "sulprus",
  "oriw",
  "alahp",
  "retuoreno",
  "retuor-eno",
  "retuor_eno",
  "retuoracro",
  "retuor-acro",
];
/* Names that are also ordinary words or parts of words: whole words only. */
const REVERSED_WHOLE_WORDS = ["yaris", "llipder", "iaraen", "ia.raen"];

const reverse = (word) => [...word].reverse().join("");
const escape = (word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const VENDOR_PATTERN = new RegExp(
  [
    ...REVERSED_VENDORS.map((w) => escape(reverse(w))),
    ...REVERSED_WHOLE_WORDS.map((w) => `\\b${escape(reverse(w))}\\b`),
    "\\baiml(?=exception|\\b)",
  ].join("|"),
  "i",
);

/** Does this text name a vendor we keep private? */
export function mentionsVendor(text) {
  return typeof text === "string" && VENDOR_PATTERN.test(text);
}

/**
 * The text with every sentence that names a vendor removed, or null
 * when nothing is left.
 */
export function scrubVendorText(text) {
  if (typeof text !== "string" || !text.trim()) return null;
  if (!mentionsVendor(text)) return text;
  const kept = text
    .split(/(?<=[.!?])\s+/)
    .filter((sentence) => !mentionsVendor(sentence))
    .join(" ")
    .trim();
  return kept || null;
}
