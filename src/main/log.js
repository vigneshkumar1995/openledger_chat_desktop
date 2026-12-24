/** A small local log, rotated at 1 MB. Never write message text, tokens or full addresses to it. */
import fs from "node:fs";
import path from "node:path";

const MAX = 1024 * 1024;
export const redact = (value) =>
  String(value instanceof Error ? value.message : value)
    .replace(/[\w-]{8,}\.[\w-]{8,}\.[\w-]{8,}/g, "<token>")
    .replace(/([?&#][\w.-]*(?:token|nonce|key|code|session)[\w.-]*=)[^&\s]+/gi, "$1<hidden>")
    .replace(/[^\s@]+@[^\s@]+\.[a-z]{2,}/gi, "<email>")
    .slice(0, 500);

export function createLog(dir) {
  const file = path.join(dir, "main.log");
  fs.mkdirSync(dir, { recursive: true });
  const write = (level, parts) => {
    const line = `${new Date().toISOString()} ${level} ${parts.map(redact).join(" ")}\n`;
    if (level !== "debug") process.stderr.write(line);
    try {
      if (fs.existsSync(file) && fs.statSync(file).size > MAX) fs.renameSync(file, `${file}.1`);
      fs.appendFileSync(file, line);
    } catch {
      /* a full disk must not take the app down */
    }
  };
  return Object.fromEntries(["debug", "info", "warn", "error"].map((level) => [level, (...parts) => write(level, parts)]));
}
