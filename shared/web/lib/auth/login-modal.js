/**
 * The app's sign-in entry point: openLoginModal() takes the reader to the
 * sign-in PAGE (/login, ./auth-page.js) and remembers where they were.
 * ------------------------------------------------------------------
 * Sign-in used to be a popup mounted once and opened from here. Since
 * 2026-12-21 it is a page (user request), but the name and the API stay:
 * about thirty callers — components, and lib/chat/send-gate.js, which is
 * not one — call openLoginModal(), and changing what it DOES rather than
 * every call site is what keeps their behaviour otherwise identical.
 *
 *   openLoginModal()                    → /login?from=<this page>
 *   openLoginModal({ notice })          → the same, with a sentence shown
 *                                         above the options (a cancelled
 *                                         provider sign-in, a One Tap error)
 *   openLoginModal({ returnTo: "/x" })  → come back to /x instead
 *   openLoginModal({ mode: "signup" })  → /signup?from=<this page>: the
 *                                         same page in sign-up wording,
 *                                         for "Sign up" buttons
 *
 * ⚠️ A SOFT NAVIGATION WHEN POSSIBLE. The root layout registers the App
 * Router's push (components/auth/login-navigator.jsx), so going to /login
 * keeps the Redux session, this module's notice and every in-memory
 * store alive. Without it (Reown unconfigured, a test) it is a full load.
 *
 * "Open" now means "the sign-in page is on screen": the page reports it
 * with setAuthPageMounted(), and useLoginModalOpen() still answers the
 * question its readers ask (Google One Tap must not prompt over it).
 */
"use client";

import { useSyncExternalStore } from "react";
import { authHref, isAuthPath, returnTarget } from "./auth-page";

/** The sign-in page is mounted. */
let open = false;
/* A sentence shown above the sign-in options — why the reader is here
   (a cancelled or failed provider sign-in; sso-return-handler.jsx).
   Kept in memory across the soft navigation; cleared when the page goes. */
let notice = null;
const listeners = new Set();

/** The App Router's push, registered by LoginNavigator; null = full loads. */
let navigate = null;

function emit() {
  for (const listener of listeners) listener();
}

/** Called by components/auth/login-navigator.jsx; returns the unregister. */
export function registerLoginNavigator(push) {
  navigate = typeof push === "function" ? push : null;
  return () => {
    if (navigate === push) navigate = null;
  };
}

/** The page the reader is on, hash included (a landing section, say). */
export function herePath() {
  if (typeof window === "undefined") return "/";
  const { pathname, search, hash } = window.location;
  return `${pathname}${search}${hash}`;
}

/**
 * Go to an in-app href: the registered App Router push (a soft
 * navigation) when there is one, else a full load. Shared with
 * lib/billing/subscription-nav.js so both pages use the one navigator.
 */
export function navigateInApp(href) {
  go(href);
}

function go(href) {
  if (navigate) {
    navigate(href);
    return;
  }
  if (typeof window !== "undefined") window.location.assign(href);
}

/**
 * Go to the sign-in page.
 *
 * ⚠️ THE ARGUMENT IS OPTIONAL AND OFTEN AN EVENT. Callers pass this
 * straight to onClick, so only real strings are taken from it.
 *
 * @param {{ notice?: string, returnTo?: string, mode?: "signup" }} [opts]
 */
export function openLoginModal(opts) {
  const next = typeof opts?.notice === "string" && opts.notice ? opts.notice : null;
  if (next !== notice) {
    notice = next;
    emit();
  }
  /* Already on the sign-in page: the notice (if any) is all there is to do. */
  if (typeof window !== "undefined" && isAuthPath(window.location.pathname)) return;
  const from = typeof opts?.returnTo === "string" ? opts.returnTo : herePath();
  go(authHref(returnTarget(from), { signup: opts?.mode === "signup" }));
}

/**
 * Kept for callers that closed the popup: there is nothing to close now,
 * so this only drops a pending notice.
 */
export function closeLoginModal() {
  if (notice == null) return;
  notice = null;
  emit();
}

/** The sign-in page reports itself (components/auth/auth-page.jsx). */
export function setAuthPageMounted(value) {
  const next = Boolean(value);
  if (next !== open) {
    open = next;
    emit();
  }
  /* Leaving the page: the notice was about that visit only.
     ⚠️ A TICK LATER, AND ONLY IF THE PAGE DID NOT COME STRAIGHT BACK.
     React's Strict Mode (development) mounts, unmounts and remounts the
     page at once; clearing on that unmount wiped the cancel sentence
     before anyone saw it (measured on the harness, 2026-12-21). */
  if (!next && notice != null) {
    setTimeout(() => {
      if (open || notice == null) return;
      notice = null;
      emit();
    }, 0);
  }
}

function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** True while the sign-in page is on screen. False on the server. */
export function useLoginModalOpen() {
  return useSyncExternalStore(
    subscribe,
    () => open,
    () => false,
  );
}

/** The notice the page was opened with, or null. */
export function useLoginModalNotice() {
  return useSyncExternalStore(
    subscribe,
    () => notice,
    () => null,
  );
}
