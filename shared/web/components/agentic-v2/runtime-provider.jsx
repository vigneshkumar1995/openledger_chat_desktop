"use client";

/**
 * assistant-ui over a v2 thread controller: a custom EXTERNAL-STORE
 * runtime fed by harness events (plan §2 decision).
 * ------------------------------------------------------------------
 * The controller (lib/agentic-v2/thread-controller.js) owns the turns and
 * folds harness events through the reducer; this hands assistant-ui a
 * flat message list (user, assistant, user, assistant…) and wires Send and
 * Stop to the controller. The assistant message's body is ONE data part
 * (`data-turn`) that TurnBody draws from the turn view, plus a plain text
 * part with the answer so assistant-ui's copy/speech see the real text.
 */

import { createContext, useContext, useMemo, useRef, useSyncExternalStore } from "react";
import { AssistantRuntimeProvider, useExternalStoreRuntime } from "@assistant-ui/react";
import { assistantView } from "@/lib/agentic-v2/thread-controller";

const TurnsContext = createContext({ views: new Map(), state: null, controller: null });
export const useAgenticTurns = () => useContext(TurnsContext);
/** Only the controller: unlike TurnsContext it does not change on every streamed event. */
const ControllerContext = createContext(null);
export const useThreadController = () => useContext(ControllerContext);

const EMPTY = Object.freeze({ mode: "synced", threadId: null, title: null, turns: [], runs: {}, runMeta: {}, connection: "idle", error: null, loading: true, decisions: {}, files: [] });
const noSubscribe = () => () => {};
const emptySnapshot = () => EMPTY;

/** The controller's state (an empty, loading one before it exists). */
export function useControllerState(controller) {
  return useSyncExternalStore(controller?.subscribe || noSubscribe, controller?.getSnapshot || emptySnapshot, controller?.getSnapshot || emptySnapshot);
}

/**
 * A slice of the controller's state: the component re-renders only when
 * `isEqual(previous, next)` says the slice changed, not on every streamed
 * event. `select(state)` must be pure.
 */
export function useControllerSelector(controller, select, isEqual = Object.is) {
  const memo = useRef(null); // {controller, state, value}
  const getSnapshot = () => {
    const state = (controller?.getSnapshot || emptySnapshot)();
    const m = memo.current;
    if (m && m.controller === controller && m.state === state) return m.value;
    const next = select(state);
    if (m && m.controller === controller && isEqual(m.value, next)) {
      memo.current = { ...m, state };
      return m.value;
    }
    memo.current = { controller, state, value: next };
    return next;
  };
  return useSyncExternalStore(controller?.subscribe || noSubscribe, getSnapshot, getSnapshot);
}

// Message wrappers are reused while their turn (and view) are the same
// objects: assistant-ui caches each converted message by the identity of its
// input, so an unchanged turn is not converted (or re-rendered) again.
const userMessages = new WeakMap(); // turn -> message
const assistantMessages = new WeakMap(); // view -> message

/** Thread state → [{kind, id, turn, view}] in display order. */
export function flattenTurns(state) {
  const out = [];
  for (const turn of state.turns) {
    let user = userMessages.get(turn);
    if (!user) {
      user = { kind: "user", id: `${turn.id}:u`, turn };
      userMessages.set(turn, user);
    }
    out.push(user);
    const view = assistantView(state, turn);
    if (!view) continue;
    let assistant = assistantMessages.get(view);
    if (!assistant || assistant.turn !== turn) {
      assistant = { kind: "assistant", id: `${turn.id}:a`, turn, view };
      assistantMessages.set(view, assistant);
    }
    out.push(assistant);
  }
  return out;
}

const sameItems = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
const lastMessages = new WeakMap(); // controller -> the last message list

/** The controller's previous message list while its items are the same objects. */
export function stableMessages(controller, list) {
  if (!controller) return list;
  const prev = lastMessages.get(controller);
  if (prev && sameItems(prev, list)) return prev;
  lastMessages.set(controller, list);
  return list;
}

function statusOf(view) {
  if (view.running) return { type: "running" };
  if (view.cancelled) return { type: "incomplete", reason: "cancelled" };
  if (view.error) return { type: "incomplete", reason: "error", error: view.error.message };
  return { type: "complete", reason: "stop" };
}

export function convertMessage(m) {
  if (m.kind === "user") {
    return {
      role: "user",
      id: m.id,
      createdAt: m.turn.createdAt ? new Date(m.turn.createdAt) : undefined,
      content: [{ type: "text", text: m.turn.user.text }],
    };
  }
  return {
    role: "assistant",
    id: m.id,
    status: statusOf(m.view),
    content: [
      { type: "data-turn", data: { turnId: m.turn.id } },
      { type: "text", text: m.view.text || "" },
    ],
  };
}

export function AgenticV2RuntimeProvider({ controller, children }) {
  const state = useControllerState(controller);
  const messages = useMemo(() => stableMessages(controller, flattenTurns(state)), [controller, state]);
  const views = useMemo(() => new Map(messages.filter((m) => m.kind === "assistant").map((m) => [m.turn.id, m.view])), [messages]);
  const isRunning = messages.some((m) => m.kind === "assistant" && m.view.running) || state.connection === "connecting";

  const runtime = useExternalStoreRuntime({
    messages,
    isRunning,
    convertMessage,
    onNew: async (message) => {
      const text = message.content
        .filter((p) => p.type === "text")
        .map((p) => p.text)
        .join("\n");
      await controller.send({ text });
    },
    onCancel: async () => controller.cancel(),
  });

  const ctx = useMemo(() => ({ views, state, controller }), [views, state, controller]);
  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <ControllerContext.Provider value={controller}>
        <TurnsContext.Provider value={ctx}>{children}</TurnsContext.Provider>
      </ControllerContext.Provider>
    </AssistantRuntimeProvider>
  );
}
