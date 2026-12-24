"use client";

/**
 * Open the Settings modal from anywhere, optionally at a tab ("memory",
 * "privacy", "usage", ...) and, for a tab with an Agentic Chat | Quick Chat
 * switch, on one of them (`{ chatType: "agentic" }`). The sidebar owns the
 * listener, so the modal opens once however many components ask.
 *
 * The sidebar hands the tab to SettingsModal as-is, so a tab with a chat
 * type travels as `{ id, chatType }`; read it with `settingsRequest`.
 */

import { useEffect, useRef } from "react";

export const OPEN_SETTINGS_EVENT = "app:open-settings";

export function openSettings(tab = null, { chatType = null } = {}) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(OPEN_SETTINGS_EVENT, { detail: { tab: tab && chatType ? { id: tab, chatType } : tab } }));
}

/** @returns {{tab: string|null, chatType: string|null}} */
export function settingsRequest(tab) {
  if (tab && typeof tab === "object") return { tab: tab.id ?? null, chatType: tab.chatType ?? null };
  return { tab: tab ?? null, chatType: null };
}

export function useOpenSettingsListener(onOpen) {
  const latest = useRef(onOpen);
  useEffect(() => {
    latest.current = onOpen;
  });
  useEffect(() => {
    const listener = (e) => latest.current(e.detail?.tab ?? null);
    window.addEventListener(OPEN_SETTINGS_EVENT, listener);
    return () => window.removeEventListener(OPEN_SETTINGS_EVENT, listener);
  }, []);
}
