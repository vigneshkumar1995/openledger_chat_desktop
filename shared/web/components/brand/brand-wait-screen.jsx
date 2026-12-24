/**
 * The full-page brand wait — the heyOpen pixel-build loader with a title
 * and one line under it.
 * ------------------------------------------------------------------
 * First drawn for the waitlist sign-in hand-off (/waitlist-callback →
 * /waitlist-finish), now also the "Signing you in…" screen AuthGate shows
 * while a sign-in finishes. One component so every full-page sign-in
 * wait looks the same; the markup is exactly what the waitlist pages
 * rendered inline before it was shared.
 *
 * `children` render after the text — the waitlist pages mount their
 * invisible workers there (Clerk's callback, the exchange).
 */

"use client";

import { BrandLoader } from "@/components/brand/brand-loader";

export function BrandWaitScreen({ title, body, children }) {
  return (
    <main className="flex min-h-full flex-1 flex-col items-center justify-center gap-5 bg-canvas px-6 py-10 text-center">
      <BrandLoader />
      <div role="status" aria-live="polite" className="space-y-1">
        <p className="text-sm font-medium text-ink">{title}</p>
        <p className="text-[13px] text-muted">{body}</p>
      </div>
      {children}
    </main>
  );
}
