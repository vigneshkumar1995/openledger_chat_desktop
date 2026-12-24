/** Agentic chats: the ones synced to the account and the ones kept on this computer. */
import { agenticApi } from "@/lib/agentic-v2/agentic-api";
import { DEVICE_THREADS_CHANGED_EVENT, sidebarRows } from "@/lib/agentic-v2/sidebar";
import { createDeviceRepository, createStudioRepository } from "@/lib/agentic-v2/thread-repository";

const PAGE = 50;

export function createAgenticHistory({ repo, device, api }) {
  let state = { rows: [], loaded: false, more: false, error: false };
  let signedIn = false;
  let pages = 1;
  let ticket = 0;
  const listeners = new Set();
  const set = (patch) => {
    state = { ...state, ...patch };
    listeners.forEach((l) => l());
  };

  async function synced(archived) {
    const threads = [];
    let cursor;
    for (let i = 0; i < pages; i += 1) {
      const page = await repo.listThreads({ limit: PAGE, ...(cursor ? { cursor } : {}), ...(archived ? { archived: "true" } : {}) });
      threads.push(...(page?.threads ?? []));
      cursor = page?.next_cursor || null;
      if (!cursor) break;
    }
    return { threads, more: Boolean(cursor) };
  }

  async function refresh() {
    const mine = ++ticket;
    const none = { threads: [], more: false };
    let error = false;
    const failed = () => {
      error = true;
      return null;
    };
    const [open, archived, local] = await Promise.all([signedIn ? synced(false).catch(failed) : none, signedIn ? synced(true).catch(failed) : none, device.listThreads().catch(() => none)]);
    if (mine !== ticket) return;
    /* When the account can't be reached, the rows already on screen stay. */
    const kept = (wanted) => state.rows.filter((r) => !r.device && r.archived === wanted);
    const rowsOf = (page, wanted) => (page ? sidebarRows(page.threads).map((r) => ({ ...r, archived: r.archived || wanted })) : kept(wanted));
    const byId = new Map([...rowsOf(open, false), ...rowsOf(archived, true), ...sidebarRows([], local?.threads ?? [])].map((r) => [`${r.device}:${r.id}`, r]));
    set({ rows: [...byId.values()], loaded: true, more: Boolean(open?.more || archived?.more), error });
  }

  /** Shows the change at once and takes it back if the account refuses it. */
  async function change(ids, apply, send) {
    const wanted = new Set(ids);
    const before = state.rows;
    set({ rows: before.flatMap((r) => (!r.device && wanted.has(r.id) ? apply(r) : [r])) });
    ticket += 1; // a load already under way would bring the old rows back
    const results = await Promise.allSettled(ids.map(send));
    const refused = new Set(ids.filter((_, i) => results[i].status === "rejected"));
    if (refused.size) set({ rows: [...state.rows.filter((r) => r.device || !refused.has(r.id)), ...before.filter((r) => !r.device && refused.has(r.id))] });
    void refresh();
    return refused.size;
  }

  return {
    get: () => state,
    subscribe(l) {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    refresh,
    setSignedIn(value) {
      if (value !== signedIn) {
        signedIn = value;
        pages = 1;
        set({ rows: [], loaded: false, more: false, error: false });
      }
      void refresh();
    },
    showMore() {
      pages += 1;
      return refresh();
    },
    update: (ids, patch) => change(ids, (r) => [{ ...r, ...patch }], (id) => api.updateThread(id, patch)),
    remove: (ids) => change(ids, () => [], (id) => api.deleteThread(id)),
    async renameLocal(id, title) {
      await device.renameThread(id, title);
      await refresh();
    },
    async removeLocal(id) {
      await device.deleteThread(id);
      await refresh();
    },
  };
}
export const agenticHistory = createAgenticHistory({ repo: createStudioRepository(), device: createDeviceRepository(), api: agenticApi() });
if (typeof window !== "undefined") window.addEventListener(DEVICE_THREADS_CHANGED_EVENT, () => void agenticHistory.refresh());
