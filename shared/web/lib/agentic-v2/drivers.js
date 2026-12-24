/**
 * The drivers each lane may answer with (F19 "Answer with another model").
 * ------------------------------------------------------------------
 * Mirrors the harness's lane profiles (agentic-chat/lanes.py, `drivers`).
 * The harness is the authority: a driver it doesn't allow for the run's
 * lane is a 400 `driver_not_allowed`. The BFF's /config reads the same
 * env overrides the harness does (AGENTIC_CHAT_STANDARD_DRIVERS,
 * AGENTIC_CHAT_UNCENSORED_DRIVERS), so one setting moves both.
 */

export const DEFAULT_DRIVERS = Object.freeze({
  standard: ["deepseek-v4.1-flash", "auto-model", "claude-haiku-4.5"],
  uncensored: ["deepseek-v4.1-flash-uncensored", "Qwen3-27b", "qwen3.8-27b"],
});

export const DRIVER_RE = /^[A-Za-z0-9._:/-]{1,128}$/;
export const isDriverId = (s) => typeof s === "string" && DRIVER_RE.test(s);

/** {standard:[…], uncensored:[…]} from an env-like object. */
export function driversFromEnv(env = {}) {
  const list = (raw, fallback) => {
    const items = String(raw || "")
      .split(",")
      .map((s) => s.trim())
      .filter(isDriverId);
    return items.length ? items : [...fallback];
  };
  return {
    standard: list(env.AGENTIC_CHAT_STANDARD_DRIVERS, DEFAULT_DRIVERS.standard),
    uncensored: list(env.AGENTIC_CHAT_UNCENSORED_DRIVERS, DEFAULT_DRIVERS.uncensored),
  };
}

/** The drivers the picker offers for a turn: its lane's list, minus the one that just answered. */
export function alternativeDrivers(drivers, lane, current) {
  const list = (drivers || DEFAULT_DRIVERS)[lane === "uncensored" ? "uncensored" : "standard"] || [];
  return list.filter((d) => d !== current);
}

/** The conversation model a Soul turn should pin. Never auto-model or an image model. */
export function conversationDriver(drivers, lane) {
  const list = (drivers || DEFAULT_DRIVERS)[lane === "uncensored" ? "uncensored" : "standard"] || [];
  return list.find((id) => id !== "auto-model") || list[0] || null;
}
