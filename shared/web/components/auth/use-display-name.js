/**
 * The signed-in user's name, in the one order every surface uses:
 * email -> X handle -> wallet address (lib/auth/display-name.js).
 *
 * Returns "" while the answer is not known yet (no payload email and
 * Clerk still loading), so callers render their loading placeholder
 * instead of flashing the address.
 */
"use client";

import { useClerkIdentity } from "@/components/auth/use-clerk-identity";
import { pickDisplayIdentity } from "@/lib/auth/display-name";

/**
 * @param {{ userInfo?: object|null, address?: string|null }} p
 *   userInfo — /users/me (redux auth.userInfo); address — the connected
 *   wallet, else userInfo.address.
 * @returns {{ name: string, copy: string, kind: string, decided: boolean }}
 *   copy/kind — what a Copy button beside `name` copies, and which
 *   identity that is (lib/auth/display-name.js displayIdentity). "" while
 *   `name` is.
 */
export function useDisplayIdentity({ userInfo, address } = {}) {
  const clerk = useClerkIdentity();
  const { name, copy, kind } = pickDisplayIdentity({
    payloadEmail: userInfo?.email,
    clerkEmail: clerk.email,
    xHandle: clerk.xHandle,
    address: address || userInfo?.address || "",
    clerkReady: clerk.ready,
  });
  // decided: the order has run — so "" now means "nothing to show", not "loading".
  return { name, copy, kind, decided: Boolean(name) || clerk.ready };
}

/** Just the name; "" while not decided (or when there is nothing at all). */
export function useDisplayName(p) {
  return useDisplayIdentity(p).name;
}
