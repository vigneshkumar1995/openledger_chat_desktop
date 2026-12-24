"use client";

/**
 * One room's live state for the screen (plan §3.6, §3.7, R9).
 * ------------------------------------------------------------------
 * Order on open: the live stream first, then — on its `ready` — the
 * latest messages, the board and the members over REST. Events that
 * arrive while those requests are out are kept (room-state.js merges by
 * id and keeps live rows newer than the page), so nothing falls between
 * the two. `resync` (the resume point was trimmed) clears the working
 * lines and refetches everything on the `ready` that follows.
 *
 * While the stream is down for more than POLL_AFTER_MS, the latest page
 * is polled every POLL_MS so the room still moves.
 *
 * Sends are optimistic with an idem_key: a retry reuses it, so Studio
 * never posts a message twice.
 */

import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import { createRoomEvents } from "@/lib/agentic-v2/rooms/room-events";
import { actionsForEvent, initialRoomState, roomReducer } from "@/lib/agentic-v2/rooms/room-state";
import { MESSAGES_PAGE } from "@/lib/agentic-v2/rooms/shapes";
import { newIdemKey, roomsApi } from "@/lib/agentic-v2/rooms/rooms-api";
import { tx } from "@/lib/i18n/translate";

export const POLL_AFTER_MS = 20_000;
export const POLL_MS = 15_000;
const SWEEP_MS = 30_000;

/**
 * @param {string} roomId
 * @param {object} [opts]
 * @param {ReturnType<typeof roomsApi>} [opts.api]
 * @param {typeof createRoomEvents} [opts.createEvents]
 */
export function useRoom(roomId, { api: injected, createEvents = createRoomEvents } = {}) {
  const api = useMemo(() => injected || roomsApi(), [injected]);
  const [state, dispatch] = useReducer(roomReducer, roomId, initialRoomState);
  const [status, setStatus] = useState("connecting"); // connecting | live | reconnecting | gone | unauthenticated | closed
  const [error, setError] = useState(null);
  const [stopping, setStopping] = useState(false);
  const alive = useRef(true);
  const sendBodies = useRef(new Map()); // idem_key -> body, for Retry
  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  const loadLatest = useCallback(async () => {
    try {
      const { messages, next } = await api.listMessages(roomId, { limit: MESSAGES_PAGE });
      if (!alive.current) return;
      dispatch({ type: "page", messages, direction: "latest" });
      dispatch({ type: "page.meta", hasOlder: next !== null || messages.length >= MESSAGES_PAGE });
    } catch (err) {
      if (alive.current && err?.name !== "AbortError") setError(err?.message || tx("agents:rooms.errors.loadMessages", "Could not load the messages."));
    }
  }, [api, roomId]);

  const loadTasks = useCallback(async () => {
    try {
      const tasks = await api.listTasks(roomId);
      if (alive.current) dispatch({ type: "tasks", tasks });
    } catch {
      /* the board shows its own retry */
    }
  }, [api, roomId]);

  const loadMembers = useCallback(async () => {
    try {
      const members = await api.listMembers(roomId);
      if (alive.current) dispatch({ type: "members", members });
    } catch {
      /* keep the last list */
    }
  }, [api, roomId]);

  const loadRoom = useCallback(async () => {
    try {
      const room = await api.getRoom(roomId);
      if (alive.current) dispatch({ type: "room", room });
    } catch (err) {
      if (!alive.current) return;
      if (err?.status === 404) setStatus("gone");
      else setError(err?.message || tx("agents:rooms.errors.openRoom", "Could not open this team chat."));
    }
  }, [api, roomId]);

  // ------------------------------------------------------------ live stream
  useEffect(() => {
    alive.current = true;
    let memberTimer = null;
    const refreshMembers = () => {
      clearTimeout(memberTimer);
      memberTimer = setTimeout(loadMembers, 300);
    };
    // The first paint doesn't wait for the stream (it may be unavailable);
    // the first `ready` loads again to close any gap between the two. A
    // timer, not a direct call: a remount in development cancels it.
    const initial = setTimeout(() => {
      loadRoom();
      loadLatest();
      loadTasks();
    }, 0);
    let firstReady = true;
    let resyncing = false;
    const events = createEvents({
      url: api.eventsUrl(roomId),
      onStatus: (s) => alive.current && setStatus(s),
      onEvent: (ev) => {
        if (!alive.current) return;
        if (ev.type === "resync") {
          resyncing = true;
          dispatch({ type: "turns.reset" });
          return;
        }
        if (ev.type === "ready") {
          if (firstReady || resyncing) {
            firstReady = false;
            resyncing = false;
            loadLatest();
            loadTasks();
            loadMembers();
          }
          return;
        }
        const { actions, refetch } = actionsForEvent(ev);
        for (const a of actions) dispatch(a);
        if (refetch?.includes("members")) refreshMembers();
      },
    });
    const sweep = setInterval(() => dispatch({ type: "turns.sweep" }), SWEEP_MS);
    return () => {
      alive.current = false;
      clearTimeout(initial);
      clearTimeout(memberTimer);
      clearInterval(sweep);
      events.close();
    };
  }, [api, roomId, createEvents, loadLatest, loadTasks, loadMembers, loadRoom]);

  // ------------------------------------------------- polling while offline
  useEffect(() => {
    if (status !== "reconnecting" && status !== "connecting") return undefined;
    let interval = null;
    const start = setTimeout(() => {
      loadLatest();
      interval = setInterval(loadLatest, POLL_MS);
    }, POLL_AFTER_MS);
    return () => {
      clearTimeout(start);
      clearInterval(interval);
    };
  }, [status, loadLatest]);

  // ---------------------------------------------------------------- actions
  const deliver = useCallback(
    async (idem_key) => {
      const body = sendBodies.current.get(idem_key);
      if (!body) return false;
      try {
        const out = await api.sendMessage(roomId, body);
        sendBodies.current.delete(idem_key);
        if (alive.current) dispatch({ type: "send.ok", idem_key, message: out.message, turns: out.turns });
        return true;
      } catch (err) {
        if (alive.current) dispatch({ type: "send.failed", idem_key, error: err?.message || tx("agents:rooms.errors.send", "That didn't send.") });
        return false;
      }
    },
    [api, roomId],
  );

  const send = useCallback(
    (text, { parent_message_id = null, shared_request = false, attachments = [] } = {}) => {
      const idem_key = newIdemKey();
      const body = {
        text,
        idem_key,
        ...(parent_message_id ? { parent_message_id } : {}),
        ...(shared_request ? { shared_request: true } : {}),
        ...(attachments.length ? { attachments: attachments.map((a) => (a.asset_id ? { asset_id: a.asset_id } : { file_id: a.file_id })) } : {}),
      };
      sendBodies.current.set(idem_key, body);
      dispatch({ type: "send.start", idem_key, text, parent_message_id, shared_request, attachments });
      return deliver(idem_key);
    },
    [deliver],
  );

  const retry = useCallback(
    (idem_key) => {
      dispatch({ type: "send.retry", idem_key });
      return deliver(idem_key);
    },
    [deliver],
  );

  const discard = useCallback((idem_key) => {
    sendBodies.current.delete(idem_key);
    dispatch({ type: "send.discard", idem_key });
  }, []);

  const stop = useCallback(async () => {
    setStopping(true);
    try {
      await api.stop(roomId);
      if (alive.current) dispatch({ type: "turns.reset" });
      return true;
    } catch (err) {
      if (alive.current) setError(err?.message || tx("agents:rooms.errors.stop", "Could not stop the team."));
      return false;
    } finally {
      if (alive.current) setStopping(false);
    }
  }, [api, roomId]);

  const loadOlder = useCallback(async () => {
    const { top, byId } = stateRef.current;
    const first = top.find((id) => !id.startsWith("local:"));
    const seq = first ? byId[first]?.seq : null;
    if (!seq) return;
    try {
      const { messages, next } = await api.listMessages(roomId, { before_seq: seq, limit: MESSAGES_PAGE });
      if (!alive.current) return;
      dispatch({ type: "page", messages, direction: "older" });
      dispatch({ type: "page.meta", hasOlder: next !== null || messages.length >= MESSAGES_PAGE });
    } catch (err) {
      if (alive.current) setError(err?.message || tx("agents:rooms.errors.loadOlder", "Could not load earlier messages."));
    }
  }, [api, roomId]);

  const openThread = useCallback(
    async (parentId) => {
      // An empty list marks the thread open, so live replies are kept from now on.
      dispatch({ type: "thread", parentId, messages: [] });
      try {
        const { messages } = await api.listMessages(roomId, { parent: parentId, limit: MESSAGES_PAGE });
        if (alive.current) dispatch({ type: "thread", parentId, messages });
      } catch (err) {
        if (alive.current) setError(err?.message || tx("agents:rooms.errors.openThread", "Could not open the thread."));
      }
    },
    [api, roomId],
  );

  const closeThread = useCallback((parentId) => dispatch({ type: "thread.close", parentId }), []);

  const pin = useCallback(
    async (messageId, on) => {
      dispatch({ type: "pin", id: messageId, pinned: on });
      try {
        await api.pin(roomId, messageId, on);
      } catch (err) {
        if (!alive.current) return;
        dispatch({ type: "pin", id: messageId, pinned: !on });
        setError(err?.message || tx("agents:rooms.errors.pin", "Could not change the pin."));
      }
    },
    [api, roomId],
  );

  const removeMessage = useCallback(
    async (messageId) => {
      try {
        await api.deleteMessage(roomId, messageId);
        if (alive.current) dispatch({ type: "message.deleted", id: messageId });
      } catch (err) {
        if (alive.current) setError(err?.message || tx("agents:rooms.errors.deleteMessage", "Could not delete the message."));
      }
    },
    [api, roomId],
  );

  const editMessage = useCallback(
    async (messageId, text) => {
      try {
        const message = await api.editMessage(roomId, messageId, text);
        if (alive.current && message) dispatch({ type: "message", message, live: false });
        return true;
      } catch (err) {
        if (alive.current) setError(err?.message || tx("agents:rooms.errors.saveChange", "Could not save the change."));
        return false;
      }
    },
    [api, roomId],
  );

  const clearError = useCallback(() => setError(null), []);
  const actions = useMemo(
    () => ({ send, retry, discard, stop, loadOlder, loadLatest, openThread, closeThread, pin, removeMessage, editMessage, loadMembers, loadTasks, loadRoom }),
    [send, retry, discard, stop, loadOlder, loadLatest, openThread, closeThread, pin, removeMessage, editMessage, loadMembers, loadTasks, loadRoom],
  );

  // The hook belongs to one room: the page keys the screen by room id, so a new room is a new hook.
  return { state, dispatch, status, error, clearError, stopping, api, actions };
}
