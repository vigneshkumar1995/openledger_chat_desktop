/**
 * Downloads go straight to the Downloads folder, as in other desktop apps, and
 * the window says where the file is. "Save as…" still asks for a place.
 */
import fs from "node:fs";
import path from "node:path";

const KEEP = 100;

/** "plan.pdf", then "plan (2).pdf"… */
export function freePath(folder, name, taken = fs.existsSync) {
  /* The name comes from a server: it may not choose another folder, or hide the file. */
  const { name: stem, ext } = path.parse(path.basename(String(name || "").replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_")).replace(/^\.+/, "").slice(-180) || "download");
  for (let n = 1; ; n += 1) {
    const file = path.join(folder, n === 1 ? stem + ext : `${stem} (${n})${ext}`);
    if (!taken(file)) return file;
  }
}

/** @param {{ session, folder: () => string, tell: (contents, message) => void, log }} p */
export function createDownloads({ session, folder, tell, log }) {
  const done = new Map(); // id → file, so the window can only name files this app saved
  const pending = new Set(); // paths being written now
  const asking = new Set(); // addresses the user chose "Save as…" for
  let id = 0;

  session.on("will-download", (_event, item, contents) => {
    if (!asking.delete(item.getURL())) {
      const file = freePath(folder(), item.getFilename(), (f) => pending.has(f) || fs.existsSync(f));
      pending.add(file);
      item.setSavePath(file);
    }
    item.once("done", (_e, state) => {
      const file = item.getSavePath();
      pending.delete(file);
      if (state === "cancelled") return;
      const ok = state === "completed";
      if (!ok) log.warn("download failed", state);
      id += 1;
      if (ok) done.set(id, file);
      if (done.size > KEEP) done.delete(done.keys().next().value);
      if (contents && !contents.isDestroyed()) tell(contents, { ok, id, name: path.basename(file || item.getFilename()) });
    });
  });
  return {
    saveAs(contents, url) {
      asking.add(url);
      contents.downloadURL(url);
    },
    fileOf: (key) => done.get(key) ?? null,
  };
}
