/** The native menu for one or more chats, and what each choice does. */
import { showNotice } from "../notice";
import { askText } from "../ask-text";
import { openRow } from "./history-provider";

const NEW_FOLDER = "folder:new";
const many = (n, one, other) => (n === 1 ? one : other.replace("#", n));

export async function deleteRows(history, rows) {
  if (!rows.length) return false;
  const yes = await window.heyopen.confirm({
    message: many(rows.length, `Delete “${rows[0].title || "Untitled"}”?`, "Delete # chats?"),
    detail: "This can’t be undone.",
    confirm: many(rows.length, "Delete chat", "Delete # chats"),
    danger: true,
  });
  if (!yes) return false;
  report(await history.remove(rows), "deleted");
  return true;
}
function report(failed, verb) {
  if (failed) showNotice(many(failed, `The chat couldn’t be ${verb}. Check your connection and try again.`, `# chats couldn’t be ${verb}. Check your connection and try again.`));
}

export async function chatMenu(history, rows, { rename } = {}) {
  if (!rows.length) return;
  const [first] = rows;
  const one = rows.length === 1;
  const pinned = rows.every((r) => r.pinned);
  const archived = rows.every((r) => r.archived);
  const choice = await window.heyopen.menu([
    ...(one ? [{ id: "open", label: "Open" }, { id: "window", label: "Open in new window" }, { type: "separator" }, { id: "rename", label: "Rename…" }] : []),
    { id: "pin", label: pinned ? "Unpin" : "Pin" },
    {
      label: "Move to folder",
      items: [
        { id: "folder:none", label: "No folder", checked: rows.every((r) => !r.folder) },
        ...history.folders.slice(0, 50).map((name, i) => ({ id: `folder:${i}`, label: name, checked: rows.every((r) => r.folder === name) })),
        { type: "separator" },
        { id: NEW_FOLDER, label: "New folder…" },
      ],
    },
    { id: "archive", label: archived ? "Move out of archive" : "Archive" },
    { type: "separator" },
    { id: "delete", label: one ? "Delete…" : `Delete ${rows.length} chats…` },
  ]);
  if (!choice) return;
  if (choice === "open") openRow(first);
  else if (choice === "window") openRow(first, { newWindow: true });
  else if (choice === "rename") rename?.(first);
  else if (choice === "pin") report(await history.setPinned(rows, !pinned), "pinned");
  else if (choice === "archive") report(await history.setArchived(rows, !archived), "archived");
  else if (choice === "delete") await deleteRows(history, rows);
  else if (choice === NEW_FOLDER) {
    const name = await askText({ title: "New folder", label: "Name", confirm: "Create folder" });
    if (name) report(await history.setFolder(rows, name), "moved");
  } else report(await history.setFolder(rows, choice === "folder:none" ? null : history.folders[Number(choice.slice(7))]), "moved");
}
