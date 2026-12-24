/**
 * Native context menus the window asks for. The window sends labels and ids;
 * the main process shows them and answers with the chosen id. Nothing the
 * window sends can name a role, an accelerator or a function.
 */
const MAX_ITEMS = 60;
const text = (v, max) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);

export function cleanMenuItems(items, choose, depth = 0) {
  if (!Array.isArray(items) || depth > 1) return [];
  return items.slice(0, MAX_ITEMS).flatMap((item) => {
    if (item?.type === "separator") return [{ type: "separator" }];
    const label = text(item?.label, 80);
    if (!label) return [];
    /* "&" marks a mnemonic on Windows and Linux; a chat folder called "R&D" must keep its name. */
    const base = { label: label.replace(/&/g, "&&"), enabled: item.enabled !== false };
    if (Array.isArray(item.items)) return [{ ...base, submenu: cleanMenuItems(item.items, choose, depth + 1) }];
    const id = text(item.id, 200);
    if (!id) return [];
    return [{ ...base, ...(typeof item.checked === "boolean" ? { type: "checkbox", checked: item.checked } : {}), click: () => choose(id) }];
  });
}

export function cleanConfirm({ message, detail, confirm, danger } = {}) {
  return { message: text(message, 200), detail: text(detail, 400), confirm: text(confirm, 40) || "OK", danger: danger === true };
}
