/**
 * WMO weather codes — the numbers a forecast actually speaks in.
 * ------------------------------------------------------------------
 * ⚠️ THIS IS WHY AN ICON CAN BE TRUSTED HERE AND NOT ELSEWHERE.
 *
 * A model writing prose gives us "Humid with light showers" or "Sunny
 * spells" — free text, in any language, invented per answer. Matching
 * that to a picture is guesswork, and a wrong icon is worse than none:
 * it states a fact the words did not.
 *
 * A weather service speaks WMO 4677 instead, a closed set of integers
 * where 61 IS rain and 71 IS snow. That is a mapping rather than a
 * guess, and it is the reason the enriched card can carry icons the
 * model-authored one cannot.
 *
 * Ranges collapsed to what a reader distinguishes at a glance: drizzle
 * and freezing drizzle both read as drizzle on a 16px icon, so they
 * share one. The LABEL keeps the distinction where the code makes one.
 */

/** Icon keys, resolved to components by the widget. */
export const WEATHER_ICONS = {
  clear: "clear",
  partly: "partly",
  cloud: "cloud",
  fog: "fog",
  drizzle: "drizzle",
  rain: "rain",
  snow: "snow",
  storm: "storm",
};

/**
 * ⚠️ ORDERED, AND CHECKED IN ORDER. The ranges do not overlap, but
 * writing them as a list keeps the WMO groupings visible — someone
 * comparing this against the spec can read it straight down.
 */
const CODES = [
  [[0], "Clear", WEATHER_ICONS.clear],
  [[1], "Mainly clear", WEATHER_ICONS.partly],
  [[2], "Partly cloudy", WEATHER_ICONS.partly],
  [[3], "Overcast", WEATHER_ICONS.cloud],
  [[45, 48], "Fog", WEATHER_ICONS.fog],
  [[51, 53, 55], "Drizzle", WEATHER_ICONS.drizzle],
  [[56, 57], "Freezing drizzle", WEATHER_ICONS.drizzle],
  [[61, 63, 65], "Rain", WEATHER_ICONS.rain],
  [[66, 67], "Freezing rain", WEATHER_ICONS.rain],
  [[71, 73, 75], "Snow", WEATHER_ICONS.snow],
  [[77], "Snow grains", WEATHER_ICONS.snow],
  [[80, 81, 82], "Rain showers", WEATHER_ICONS.rain],
  [[85, 86], "Snow showers", WEATHER_ICONS.snow],
  [[95], "Thunderstorm", WEATHER_ICONS.storm],
  [[96, 99], "Thunderstorm with hail", WEATHER_ICONS.storm],
];

/**
 * @param {number|string} code
 * @returns {{label: string, icon: string}|null} null for a code outside
 *   the standard — better to show the number's absence than to round it
 *   to the nearest thing that happens to be listed.
 */
export function fromWmoCode(code) {
  const n = Number(code);
  if (!Number.isFinite(n)) return null;
  for (const [codes, label, icon] of CODES) {
    if (codes.includes(n)) return { label, icon };
  }
  return null;
}

/**
 * The same icon, guessed from prose, for payloads a model wrote.
 *
 * ⚠️ DELIBERATELY RETURNS null MORE OFTEN THAN IT GUESSES. Ordered so
 * the more specific word wins: "light snow showers" is snow, not
 * showers, and "thunderstorm" outranks the "storm" inside it.
 */
const KEYWORDS = [
  [/thunder|lightning|storm/i, WEATHER_ICONS.storm],
  [/snow|sleet|blizzard|flurr/i, WEATHER_ICONS.snow],
  [/drizzl/i, WEATHER_ICONS.drizzle],
  [/rain|shower|wet/i, WEATHER_ICONS.rain],
  [/fog|mist|haze/i, WEATHER_ICONS.fog],
  // ⚠️ BEFORE the cloud rule, not after. "Partly Cloudy" contains
  // "cloudy", so a cloud-first list matched it as overcast and never
  // reached this line — the commonest condition in any forecast drew the
  // dullest icon, while "Sunny spells" got the right one purely because
  // it happens not to contain the word.
  [/partly|partial|spells|intervals|scattered|broken/i, WEATHER_ICONS.partly],
  [/overcast|cloudy|clouds/i, WEATHER_ICONS.cloud],
  [/clear|sunny|sun\b|fair/i, WEATHER_ICONS.clear],
];

/**
 * @param {string} condition - free text as a model wrote it.
 * @returns {string|null} an icon key, or null when nothing matches —
 *   which is the honest answer for "Pleasant" or "Typical for August".
 */
export function iconFromCondition(condition) {
  const s = String(condition || "");
  if (!s.trim()) return null;
  for (const [pattern, icon] of KEYWORDS) {
    if (pattern.test(s)) return icon;
  }
  return null;
}
