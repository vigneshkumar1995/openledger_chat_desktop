/** A tool's typed inputs, kept for the tab while the person signs in or upgrades. Files are never kept. */

const key = (slug) => `tools-hub:inputs:${slug}`;
const keepable = (value) => typeof value === "string" || typeof value === "boolean" || (typeof value === "number" && Number.isFinite(value));

function storage() {
  try {
    return typeof window === "undefined" ? null : window.sessionStorage;
  } catch {
    return null;
  }
}

export function saveInputs(slug, values) {
  const kept = Object.fromEntries(Object.entries(values).filter(([, v]) => keepable(v)));
  try {
    storage()?.setItem(key(slug), JSON.stringify(kept));
  } catch {
    /* storage full or blocked: the inputs stay on screen */
  }
}

export function loadInputs(slug) {
  try {
    const raw = storage()?.getItem(key(slug));
    const parsed = raw ? JSON.parse(raw) : null;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    return Object.fromEntries(Object.entries(parsed).filter(([, v]) => keepable(v)));
  } catch {
    return null;
  }
}

export function clearInputs(slug) {
  try {
    storage()?.removeItem(key(slug));
  } catch {
    /* nothing to clear */
  }
}
