/**
 * The signed-in Clerk user's email and linked X handle, live — for the
 * signed-in user's name everywhere (lib/auth/display-name.js).
 *
 * ⚠️ `ready` IS THE POINT (2026-11-27, header flicker). Clerk loads from
 * its CDN after hydration, a few hundred ms after everything else the
 * header reads. Before `ready`, "no email yet" is NOT "this user has no
 * email" — the header must not run its priority order on it, or it
 * paints the address fallback and then swaps to the email (measured in
 * reff/header-flicker.mov: ck_use…vqmw for ~0.15 s, then the email).
 *
 * `ready` turns true when ANY of:
 *   - Clerk has loaded and reported its user (or no user — a wallet
 *     session); getClerk() returns the instance only once loaded, so the
 *     first onClerkChange call is that moment;
 *   - Clerk is not configured in this build (CLERK_ENABLED false);
 *   - READY_BOUND_MS passed — a blocked/failed Clerk must not leave the
 *     header on a placeholder forever; it then falls back as before.
 *
 * Re-renders only when a value really changes.
 */
"use client";

import { useEffect, useState } from "react";
import { CLERK_ENABLED } from "@/lib/auth/clerk-config";
import { getClerk, onClerkChange } from "@/lib/auth/clerk-instance";
import { emailFromClerkUser, xHandleFromClerkUser } from "@/lib/auth/display-name";

export const READY_BOUND_MS = 5000;

/** What Clerk says right now, or null while it has not loaded. */
function read() {
  const clerk = getClerk();
  if (!clerk) return null;
  return { email: emailFromClerkUser(clerk.user), xHandle: xHandleFromClerkUser(clerk.user), ready: true };
}

const same = (a, b) => a.email === b.email && a.xHandle === b.xHandle && a.ready === b.ready;

export function useClerkIdentity() {
  /* Client-only component (the header renders it after hydration), so
     reading Clerk here is safe — and on a client-side navigation Clerk is
     already loaded, so the very first paint is right. */
  const [identity, setIdentity] = useState(
    () => read() || { email: "", xHandle: "", ready: !CLERK_ENABLED },
  );

  useEffect(() => {
    const unsubscribe = onClerkChange(() => {
      const next = read();
      if (next) setIdentity((prev) => (same(prev, next) ? prev : next));
    });
    const bound = setTimeout(() => {
      setIdentity((prev) => (prev.ready ? prev : { ...prev, ready: true }));
    }, READY_BOUND_MS);
    return () => {
      unsubscribe();
      clearTimeout(bound);
    };
  }, []);

  return identity;
}
