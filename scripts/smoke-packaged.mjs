/**
 * Does the packaged app start? Its debugging switches are off, so the only
 * honest check from outside is to run it and read its log.
 *   npm run package && npm run test:packaged
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { ROOT } from "./shared-resolver.mjs";

const PLACES = {
  darwin: [["mac-arm64", "mac", "mac-universal"], "HeyOpen.app/Contents/MacOS/HeyOpen"],
  win32: [["win-unpacked", "win-arm64-unpacked"], "HeyOpen.exe"],
  linux: [["linux-unpacked", "linux-arm64-unpacked"], "heyopen"],
};
const [dirs, exe] = PLACES[process.platform];
const binary = dirs.map((d) => path.join(ROOT, "release", d, exe)).find(fs.existsSync);
if (!binary) {
  console.error("No packaged app in release/. Run: npm run package");
  process.exit(1);
}
const LOGS = { darwin: path.join(os.homedir(), "Library/Logs/HeyOpen"), win32: path.join(process.env.APPDATA ?? "", "HeyOpen/logs"), linux: path.join(process.env.XDG_CONFIG_HOME ?? path.join(os.homedir(), ".config"), "HeyOpen/logs") };
const logFile = path.join(LOGS[process.platform], "main.log");
const from = fs.existsSync(logFile) ? fs.statSync(logFile).size : 0;
const child = spawn(binary, [], { stdio: "ignore" });
const deadline = Date.now() + 30_000;
let seen = "";
while (Date.now() < deadline && !/window loaded/.test(seen)) {
  await new Promise((r) => setTimeout(r, 250));
  if (fs.existsSync(logFile)) seen = fs.readFileSync(logFile, "utf8").slice(from);
}
child.kill();
const ok = /info started/.test(seen) && /window loaded/.test(seen) && !/ error /.test(seen);
console.log(ok ? `Packaged app started: ${binary}` : `Packaged app did not start cleanly.\n${seen}`);
process.exit(ok ? 0 : 1);
