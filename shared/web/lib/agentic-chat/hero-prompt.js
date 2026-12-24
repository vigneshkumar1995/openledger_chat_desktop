/**
 * The message typed in the home page hero, carried to Agentic Chat.
 * ------------------------------------------------------------------
 * Send (or Enter) in the hero (components/landing/landing-root.jsx)
 * leaves the message here and goes to /agentic-chat, through the login
 * popup first when signed out. Agentic Chat (v2: agentic-v2-screen.jsx,
 * v1: agentic-chat-screen.jsx) takes it on arrival and sends it, so
 * nobody types the same message twice (user, 2026-12-13).
 *
 * The trip is a FULL page load, and for Google / X / Apple a round trip
 * through Clerk too, so nothing in memory survives it. This note does.
 *
 * ⚠️ sessionStorage, NOT localStorage — same reasoning as
 * lib/referral/invite-intent.js and lib/billing/pending-upgrade.js. The
 * message belongs to one journey in one tab. Unlike the AI Tools
 * hand-off (lib/agentic-v2/tool-handoff.js, localStorage, never sent
 * for a signed-out start), this one IS sent after a sign-in, because the
 * brief asks for exactly that; staying in the tab that typed it, for a
 * few minutes, used once, is what keeps it from reaching someone else
 * on a shared browser.
 *
 * ⚠️ USED ONCE. takeHeroPrompt() deletes the note as it reads it, so a
 * refresh or a later new chat does not send the message again.
 *
 * Every access is wrapped: storage throws in private mode and in
 * embedded webviews, and a failure here must never break a sign-in.
 */

export const HERO_PROMPT_KEY = "openledger:hero-prompt";

/**
 * How long the note stays good.
 *
 * A sign-in takes minutes. Someone who presses Send, closes the login
 * and carries on browsing should not have the message sent when they
 * happen to open Agentic Chat much later.
 */
export const HERO_PROMPT_MAX_AGE_MS = 10 * 60 * 1000;

/**
 * Remember the message for Agentic Chat. Never throws.
 *
 * @param {string} text
 * @returns {boolean} false for an empty message or unavailable storage
 */
export function rememberHeroPrompt(text) {
  if (typeof window === "undefined") return false;
  const message = typeof text === "string" ? text.trim() : "";
  if (!message) return false;
  try {
    window.sessionStorage.setItem(HERO_PROMPT_KEY, JSON.stringify({ text: message, at: Date.now() }));
    return true;
  } catch {
    return false; // storage unavailable — they land on an empty Agentic Chat
  }
}

/**
 * Read the note and delete it.
 *
 * @returns {string|null} the message, only while younger than HERO_PROMPT_MAX_AGE_MS
 */
export function takeHeroPrompt() {
  if (typeof window === "undefined") return null;
  let raw = null;
  try {
    raw = window.sessionStorage.getItem(HERO_PROMPT_KEY);
    if (raw != null) window.sessionStorage.removeItem(HERO_PROMPT_KEY);
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    const { text, at } = JSON.parse(raw) || {};
    if (typeof text !== "string" || !text.trim()) return null;
    if (!Number.isFinite(at) || Date.now() - at > HERO_PROMPT_MAX_AGE_MS || at > Date.now()) return null;
    return text.trim();
  } catch {
    return null;
  }
}
