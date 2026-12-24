/** Says where a finished download went. Several at once become one line. */
import { showNotice } from "../workbench/notice";

const TOGETHER_MS = 1500;
let recent = [];
let timer;

export function downloadDone({ ok, id, name }) {
  if (!ok) return showNotice(`“${name}” couldn’t be downloaded. Try again.`);
  recent.push({ id, name });
  clearTimeout(timer);
  timer = setTimeout(() => (recent = []), TOGETHER_MS);
  return showNotice(recent.length === 1 ? `Saved “${name}” to Downloads.` : `Saved ${recent.length} files to Downloads.`, 6000, { label: "Show", run: () => window.heyopen.downloads.show(id).catch((err) => showNotice(err.message)) });
}

/** Starts a download the way a link would. Same-origin addresses only: the main process adds the session. */
export function download(href, name) {
  const a = document.createElement("a");
  a.href = href;
  a.download = name ?? "";
  document.body.append(a);
  a.click();
  a.remove();
}
/** Several in a row: a browser engine drops all but one of the downloads started in the same moment. */
export async function downloadAll(list) {
  for (const [i, { href, name }] of list.entries()) {
    if (i) await new Promise((r) => setTimeout(r, 250));
    download(href, name);
  }
}
