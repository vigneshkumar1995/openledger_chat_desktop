import {
  ACCOUNT_DELETE_GRACE_DAYS,
  requestAccountDeletion,
} from "./account-delete";

/* Exported so the handoff boot script clears the same key this module
   owns, instead of repeating the string. */
export const STORAGE_KEY = "heyopen:pending_account_delete";

function norm(value) {
  return String(value || "")
    .trim()
    .toLowerCase();
}

function readPending() {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;
    return {
      address: norm(parsed.address),
      userId: parsed.userId != null ? String(parsed.userId) : "",
      requestedAt: Number(parsed.requestedAt) || 0,
    };
  } catch {
    return null;
  }
}

function writePending(entry) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(entry));
  } catch {
    // private mode / quota
  }
}

export function clearPendingAccountDelete() {
  if (typeof window === "undefined") return;
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // ignore
  }
}

export function markPendingAccountDelete(identity = {}) {
  const address = norm(identity.address);
  const userId = identity.userId != null ? String(identity.userId) : "";
  if (!address && !userId) return;
  writePending({
    address,
    userId,
    requestedAt: Date.now(),
  });
}

function matchesPending(pending, identity = {}) {
  if (!pending) return false;
  const address = norm(identity.address);
  const userId = identity.userId != null ? String(identity.userId) : "";
  if (pending.address && address && pending.address === address) return true;
  if (pending.userId && userId && pending.userId === userId) return true;
  return false;
}

function isWithinGrace(requestedAt) {
  if (!requestedAt) return false;
  const ms = ACCOUNT_DELETE_GRACE_DAYS * 24 * 60 * 60 * 1000;
  return Date.now() - requestedAt < ms;
}

export { requestAccountDeletion };

export function clearPendingAccountDeleteOnResume() {
  const pending = readPending();
  if (!pending) return false;
  clearPendingAccountDelete();
  return isWithinGrace(pending.requestedAt);
}

/**
 * @param {{
 *   address?: string,
 *   userId?: string|number,
 *   token?: string,
 *   resumeSession?: boolean,
 * }} opts
 * @returns {Promise<{ recovered: boolean }>}
 */
export async function recoverAccountDeleteIfPending(opts = {}) {
  const pending = readPending();
  if (!pending) return { recovered: false };

  if (!isWithinGrace(pending.requestedAt)) {
    clearPendingAccountDelete();
    return { recovered: false };
  }

  if (opts.resumeSession || matchesPending(pending, opts)) {
    clearPendingAccountDelete();
    return { recovered: true };
  }

  return { recovered: false };
}
