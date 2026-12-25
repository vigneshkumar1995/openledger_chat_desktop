/** All conversations in one list, with every action on them. The sidebar, the History screen and the palette share it. */
import { createContext, useContext, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useSelector } from "react-redux";
import { usePathname } from "next/navigation";
import { AGENTIC_CHAT_PATH } from "@/lib/agentic-chat/constants";
import { AGENTIC_NEW_CHAT_EVENT } from "@/lib/agentic-v2/default-chat";
import { cleanFolder } from "@/lib/agentic-v2/sidebar";
import { getAgentConversations } from "@/lib/chat/agent-conversations";
import { getAgenticChatConversations } from "@/lib/chat/agentic-chat-conversations";
import { agentStore } from "@/lib/chat/agent-store";
import { getCouncilConversations } from "@/lib/chat/council-conversations";
import { SOURCE_CLASSIC, SOURCE_DEVICE_AGENTIC, addFolder, clearHistoryMeta, createdFolders, forgetFolder, setHistoryMeta, useHistoryMeta } from "@/lib/chat/history-meta";
import { modelStore } from "@/lib/chat/model-store";
import { KIND_AGENTIC, KIND_COMPARE, KIND_QUICK, ROW_CLASSIC, ROW_SYNCED, agenticRows, classicRows, listFolderNames, mergeHistory } from "@/lib/chat/unified-history";
import { useSidebarHistory } from "@/lib/chat/use-sidebar-history";
import { whenLeaveAllowed } from "@/lib/generation/leave-guard";
import { navigate } from "@desktop/next/location-store";
import { useOnReconnect } from "../../app/connection";
import { screenHandlers, useScreenControls } from "../screen-controls";
import { chatIdIn } from "../views";
import { agenticHistory } from "./agentic-history";
import { isShownKind } from "./chat-kind";

const HistoryContext = createContext(null);
export const useHistoryList = () => useContext(HistoryContext);

const path = () => window.location.pathname;
const BASE = { [KIND_QUICK]: "/chat", [KIND_COMPARE]: "/compare", [KIND_AGENTIC]: AGENTIC_CHAT_PATH };
/** Quick Chat and Compare switch between their own chats without mounting again, so an answer on its way is not lost. */
const ON_SCREEN = { [KIND_QUICK]: /^\/(quick-)?chat(\/|$)/, [KIND_COMPARE]: /^\/compare(-mode)?(\/|$)/ };
const isOnScreen = (kind) => Boolean(ON_SCREEN[kind]?.test(path()));
export const hrefOf = (row) => `${BASE[row.kind]}/${encodeURIComponent(row.id)}`;
export const go = (to) => whenLeaveAllowed(() => navigate(to));

export function startNew(kind) {
  whenLeaveAllowed(() => {
    modelStore.reset();
    agentStore.reset();
    if (kind === KIND_AGENTIC) {
      if (path().startsWith(AGENTIC_CHAT_PATH)) window.dispatchEvent(new CustomEvent(AGENTIC_NEW_CHAT_EVENT));
      navigate(AGENTIC_CHAT_PATH);
    } else if (isOnScreen(kind) && screenHandlers().create) screenHandlers().create();
    else navigate(kind === KIND_COMPARE ? "/compare-mode" : "/chat");
  });
}

export function openRow(row, { newWindow = false } = {}) {
  if (newWindow) return void window.heyopen.openWindow(hrefOf(row));
  whenLeaveAllowed(() => {
    if (isOnScreen(row.kind) && screenHandlers().select) screenHandlers().select(row.id);
    else navigate(hrefOf(row));
  });
}

const flagSource = (row) => (row.source === ROW_CLASSIC ? SOURCE_CLASSIC : SOURCE_DEVICE_AGENTIC);

/**
 * Quick Chat keeps its own, newer list while it is open. When it closes, this
 * holds that list until ours has been read again, so a chat just finished
 * neither disappears nor flickers.
 */
function useHeldChats(published, refresh) {
  const [held, setHeld] = useState(null);
  useEffect(() => {
    if (published) {
      setHeld(published);
      return undefined;
    }
    let live = true;
    refresh().finally(() => live && setHeld(null));
    return () => {
      live = false;
    };
  }, [published, refresh]);
  return held;
}

export function HistoryProvider({ children }) {
  const authToken = useSelector((s) => s.auth.authToken);
  const controls = useScreenControls();
  const own = useSidebarHistory(authToken);
  const agentic = useSyncExternalStore(agenticHistory.subscribe, agenticHistory.get);
  const meta = useHistoryMeta();
  const pathname = usePathname();
  const held = useHeldChats(controls.chats, own.refresh);
  const threads = controls.chats ?? held ?? own.threads;

  useEffect(() => agenticHistory.setSignedIn(Boolean(authToken)), [authToken]);
  useOnReconnect(() => void agenticHistory.refresh());
  useEffect(() => {
    const onFocus = () => void agenticHistory.refresh();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, []);

  const value = useMemo(() => {
    const maps = { agents: getAgentConversations(), councils: getCouncilConversations(), agenticChats: getAgenticChatConversations() };
    const classic = classicRows(threads, maps, meta).filter((r) => isShownKind(r.kind));
    const rows = mergeHistory(classic, agenticRows(agentic.rows, meta));
    const created = createdFolders(meta);

    const mark = async (list, patch) => {
      const synced = list.filter((r) => r.source === ROW_SYNCED).map((r) => r.id);
      list.filter((r) => r.source !== ROW_SYNCED).forEach((r) => setHistoryMeta(flagSource(r), r.id, patch));
      return synced.length ? agenticHistory.update(synced, patch) : 0;
    };
    return {
      rows,
      created,
      folders: listFolderNames(rows, created),
      loaded: (controls.chats ? controls.chatsLoaded : own.loaded) && agentic.loaded,
      more: agentic.more,
      unreachable: agentic.error,
      showMore: agenticHistory.showMore,
      activeId: chatIdIn(pathname) ?? controls.activeChatId,
      /** @returns {Promise<number>} how many of `list` could not be changed */
      setPinned: (list, pinned) => mark(list, { pinned }),
      setArchived: (list, archived) => mark(list, { archived }),
      setFolder: (list, name) => {
        const folder = name ? cleanFolder(name) : null;
        if (folder) addFolder(folder);
        return mark(list, { folder });
      },
      addFolder: (name) => addFolder(cleanFolder(name)),
      async removeFolder(name) {
        const failed = await mark(rows.filter((r) => r.folder === name), { folder: null });
        if (!failed) forgetFolder(name);
        return failed;
      },
      async rename(row, title) {
        const next = String(title ?? "").trim().slice(0, 120);
        if (!next || next === row.title) return 0;
        if (row.source === ROW_CLASSIC) await (screenHandlers().rename ?? own.rename)(row.id, next);
        else if (row.device) await agenticHistory.renameLocal(row.id, next);
        else return agenticHistory.update([row.id], { title: next });
        return 0;
      },
      async remove(list) {
        const open = list.find((r) => chatIdIn(path()) === r.id);
        let failed = 0;
        for (const row of list.filter((r) => r.source === ROW_CLASSIC)) {
          await (screenHandlers().remove ?? own.remove)(row.id);
          clearHistoryMeta(SOURCE_CLASSIC, row.id);
        }
        for (const row of list.filter((r) => r.device && r.source !== ROW_CLASSIC)) {
          await agenticHistory.removeLocal(row.id).then(() => clearHistoryMeta(SOURCE_DEVICE_AGENTIC, row.id), () => (failed += 1));
        }
        const synced = list.filter((r) => r.source === ROW_SYNCED).map((r) => r.id);
        if (synced.length) failed += await agenticHistory.remove(synced);
        if (open && !failed && chatIdIn(path()) === open.id) startNew(open.kind);
        return failed;
      },
    };
  }, [threads, agentic, meta, controls, own, pathname]);

  return <HistoryContext.Provider value={value}>{children}</HistoryContext.Provider>;
}
