"use client";

/**
 * After a sign-in that left the site (Google and other social sign-ins
 * come back to /chat, not to the tool page), a prompt kept by a tool page
 * while signed out would wait unseen. Mounted in the app shell: once the
 * reader is signed in, a fresh signed-out hand-off sends them on to
 * /agentic-chat?preset=<slug>, which puts it in the message box (it is
 * not sent until they press Send). A stale hand-off is deleted when it is
 * looked at, and a sign-out in this tab deletes any waiting one (text and
 * file), so the next person on a shared browser never gets it. Reads one
 * localStorage key; renders nothing.
 */

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { useSelector } from "react-redux";
import { clearToolHandoff, peekToolHandoff, presetChatHref } from "@/lib/agentic-v2/tool-handoff";

const RESUMED_KEY = "agentic-tools:resumed";
export const resumeNav = { go: (href) => window.location.assign(href) };

export function ToolHandoffResume() {
  const signedIn = Boolean(useSelector((s) => s.auth?.authToken));
  const pathname = usePathname() || "";
  const wasSignedIn = useRef(signedIn);
  // Sign-out: whatever was waiting belonged to the person who just left.
  useEffect(() => {
    if (wasSignedIn.current && !signedIn) clearToolHandoff().catch(() => {});
    wasSignedIn.current = signedIn;
  }, [signedIn]);
  useEffect(() => {
    // Looking deletes a stale one (and its file), signed in or not.
    const h = peekToolHandoff();
    if (!signedIn) return;
    if (pathname.startsWith("/agentic-chat") || pathname.startsWith("/ai-tools")) return;
    if (!h?.signedOut) return;
    // Once per hand-off: if the chat can't take it (switched off, say), the
    // reader must not be bounced back to it on every page for 10 minutes.
    const mark = `${h.slug}@${h.at}`;
    try {
      if (sessionStorage.getItem(RESUMED_KEY) === mark) return;
      sessionStorage.setItem(RESUMED_KEY, mark);
    } catch {
      return;
    }
    resumeNav.go(presetChatHref(h.slug));
  }, [signedIn, pathname]);
  return null;
}
