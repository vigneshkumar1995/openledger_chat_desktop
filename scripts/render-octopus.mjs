/**
 * Makes src/renderer/assets/octopus.webp, the small octopus beside the
 * greeting, from the website's own 3D octopus: its model and its movement code
 * (components/landing/octo-3d.js), at rest, without the seasonal hat.
 *
 * Only needed when the octopus changes on the website. Needs the web app with
 * its packages installed, and Pillow for Python (it writes the WebP).
 *   npx electron scripts/render-octopus.mjs [--web ../openledger_chat]
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { app, BrowserWindow } from "electron";
import { build } from "esbuild";

const FRAMES = 90;
const SECONDS = 6;
const SCALE = 2; // for high-density screens
const at = process.argv.indexOf("--web");
const web = resolve(at > 0 ? process.argv[at + 1] : "../openledger_chat");
const out = resolve("src/renderer/assets/octopus.webp");

/* The website's idle never repeats. A strip must, so its three slow rhythms are
   rounded to whole turns per loop, and the random fidgets and blinks are fixed. */
const turn = (n) => ((Math.PI * 2 * n) / SECONDS).toFixed(6);
const EDITS = [
  ["Math.sin(t * 1.3 + arm.seed)", `Math.sin(t * ${turn(1)} + arm.seed)`],
  ["Math.sin(t * 0.8 + arm.seed)", `Math.sin(t * ${turn(1)} + arm.seed)`],
  ["Math.sin(t * 1.7) * 0.03", `Math.sin(t * ${turn(2)}) * 0.05`],
  [/const idle = [^\n]+/, "const idle = false;"],
  [/if \(t > blinkAt\) \{[^\n]+/, `{ const b = t % ${SECONDS}; blinkTill = (b > 2 && b < 2.14) || (b > 4.6 && b < 4.74) ? t + 1 : 0; }`],
  ["await loadModel()", "await new GLTFLoader().parseAsync(window.__model, '')"],
  ["antialias: true }", "antialias: true, preserveDrawingBuffer: true }"],
  [/renderer\.setPixelRatio\([^\n]+/, "renderer.setPixelRatio(4);"],
];
let source = readFileSync(join(web, "components/landing/octo-3d.js"), "utf8");
for (const [from, to] of EDITS) {
  const next = source.replace(from, to);
  if (next === source) throw new Error(`octo-3d.js has changed: ${from} was not found.`);
  source = next;
}

async function render() {
  const { outputFiles } = await build({ stdin: { contents: source, resolveDir: web, loader: "js" }, bundle: true, write: false, format: "iife", globalName: "Octo" });
  const model = readFileSync(join(web, "public/landing-v2/octo.glb")).toString("base64");
  const win = new BrowserWindow({ show: false, webPreferences: { offscreen: true } });
  await win.loadURL("data:text/html,<div id=octo><svg></svg></div>");
  await win.webContents.executeJavaScript(`window.__model = Uint8Array.from(atob("${model}"), (c) => c.charCodeAt(0)).buffer; 0`);
  await win.webContents.executeJavaScript(`${outputFiles[0].text}; window.Octo = Octo; 0`);
  const frames = await win.webContents.executeJavaScript(`(async () => {
    const stage = document.getElementById("octo");
    Octo.startOcto3d(stage, { alive: true, onDispose() {}, MutationObserver });
    for (let i = 0; !stage.draw3d; i += 1) { if (i > 300) throw new Error("The octopus did not load."); await new Promise((r) => setTimeout(r, 100)); }
    const canvas = stage.querySelector("canvas");
    const rest = { walk: 0, clock: 0, dir: 1, tilt: 0, bob: 0, hop: -1, gesture: "", g: 0, sink: 0 };
    const step = ${SECONDS / FRAMES};
    const shots = [];
    /* Two loops for the springs to settle, then the one that is kept. */
    for (let i = 0; i < ${FRAMES * 3}; i += 1) {
      stage.draw3d({ ...rest, now: 1000 * step * i + 1 });
      if (i >= ${FRAMES * 2}) shots.push(canvas.toDataURL("image/png"));
    }
    return shots;
  })()`);
  const dir = mkdtempSync(join(tmpdir(), "octopus-"));
  frames.forEach((f, i) => writeFileSync(join(dir, `${String(i).padStart(3, "0")}.png`), Buffer.from(f.split(",")[1], "base64")));
  /* One crop for all frames, so nothing jumps; then a single row. */
  const size = execFileSync("python3", ["-c", `
import sys, glob
from PIL import Image
frames = [Image.open(p).convert("RGBA") for p in sorted(glob.glob(sys.argv[1] + "/*.png"))]
boxes = [f.getbbox() for f in frames]
box = (min(b[0] for b in boxes), min(b[1] for b in boxes), max(b[2] for b in boxes), max(b[3] for b in boxes))
h = 56 * ${SCALE}
w = round((box[2] - box[0]) * h / (box[3] - box[1]) / ${SCALE}) * ${SCALE}
strip = Image.new("RGBA", (w * len(frames), h))
for i, f in enumerate(frames):
    strip.paste(f.crop(box).resize((w, h), Image.LANCZOS), (i * w, 0))
strip.save(sys.argv[2], "WEBP", quality=82, method=6)
print(w // ${SCALE}, h // ${SCALE}, strip.size)
`, dir, out]).toString();
  console.log(`Saved ${out}. One frame (CSS px), strip:`, size.trim());
}
app.commandLine.appendSwitch("enable-unsafe-swiftshader");
app.whenReady().then(render).then(() => app.exit(0), (err) => {
  console.error(err);
  app.exit(1);
});
