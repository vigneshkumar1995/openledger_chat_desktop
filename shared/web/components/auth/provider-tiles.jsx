/**
 * The four sign-in tiles, in two variants.
 * ------------------------------------------------------------------
 * ⚠️ TWO COMPONENTS RATHER THAN ONE HOOK WITH A SWITCH INSIDE IT, AND
 * THAT IS A BUG FIX. Clerk's `useSignIn()` throws outside
 * <ClerkProvider>, so the hook cannot simply be called unconditionally;
 * the previous attempt chose between a live hook and a no-op AT MODULE
 * LOAD, and in the production bundle that picked the no-op on a
 * correctly configured build — the Google tile did nothing at all, with
 * no error anywhere. See the note in lib/auth/use-clerk-social.js.
 *
 * Choosing by RENDERING one component or the other obeys the rules of
 * hooks (each component's hook order is fixed) and has no module
 * initialisation order to get wrong: the branch is evaluated during
 * render, from the same constant the rest of the app already agrees on.
 */

"use client";

import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { tm } from "@/lib/i18n/msg";

import { CLERK_ENABLED } from "@/lib/auth/clerk-config";
import { authRouteFor } from "@/lib/auth/clerk";
import { useClerkSocial } from "@/lib/auth/use-clerk-social";

/**
 * @param {object} props
 * @param {Array} props.providers  the PROVIDERS table from the modal
 * @param {boolean} props.busy
 * @param {(provider: object) => void} props.onAppKit  the Reown path
 * @param {(error: string|null) => void} [props.onError]
 */
/* Shared by the featured button and the icon row: one look, one set of
   hover / focus / pressed states. */
const TILE_CLS =
  "h-12 rounded-xl border border-line bg-surface text-ink shadow-[0_1px_2px_rgba(0,0,0,0.04)] " +
  "transition duration-150 hover:-translate-y-px hover:border-line-strong hover:shadow-[0_6px_16px_-8px_rgba(0,0,0,0.18)] " +
  "active:translate-y-0 active:shadow-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F97316] focus-visible:ring-offset-2 " +
  "disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:translate-y-0";

function Tiles({ providers, busy, onClick, children }) {
  const { t } = useTranslation("app");
  const label = (provider) => t("login.continueWith", "Continue with {{provider}}", { provider: tm(t, provider.label) });
  /* The first provider (Google) is FEATURED: a full-width button with its
     name, the one most readers want (login page redesign, 2026-12-21).
     The rest stay icon buttons in a row below it. */
  const [featured, ...rest] = providers;
  return (
    <>
      <div className="space-y-2" data-testid="provider-tiles">
        {featured ? (
          <button
            type="button"
            onClick={() => onClick(featured)}
            disabled={busy}
            title={label(featured)}
            aria-label={label(featured)}
            data-provider={featured.id}
            className={`${TILE_CLS} flex w-full items-center justify-center gap-3 px-4 text-sm font-semibold`}
          >
            <featured.Mark className="h-5 w-5" />
            <span aria-hidden="true">{label(featured)}</span>
          </button>
        ) : null}
        {/* A grid rather than flex so the buttons stay equal at every
            width — on a phone they shrink together instead of wrapping
            one onto its own line. One column per provider, so hiding a
            provider never leaves an empty slot. */}
        {rest.length ? (
          <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${rest.length}, minmax(0, 1fr))` }}>
            {rest.map((provider) => (
              <button
                key={provider.id}
                type="button"
                onClick={() => onClick(provider)}
                disabled={busy}
                title={label(provider)}
                aria-label={label(provider)}
                data-provider={provider.id}
                className={`${TILE_CLS} grid place-items-center`}
              >
                <provider.Mark className="h-5 w-5" />
              </button>
            ))}
          </div>
        ) : null}
      </div>
      {children}
    </>
  );
}

/** Clerk is configured: this variant may hold Clerk's hook. */
function ClerkTiles({ providers, busy, onAppKit, onError }) {
  const { startClerk, clerkError, clerkStarting } = useClerkSocial();

  /**
   * ⚠️ IN AN EFFECT, NOT DURING RENDER, AND THAT IS A BUG FIX. This was
   * a bare `if (clerkError) onError(clerkError)` in the render body —
   * setting state on the PARENT while this component renders, which
   * React refuses. The whole tile row disappeared: the sign-in modal
   * opened with no provider buttons at all. Caught in the browser,
   * where `tiles: 0` is what it looks like from outside.
   */
  useEffect(() => {
    if (clerkError) onError?.(clerkError);
  }, [clerkError, onError]);

  return (
    <Tiles
      providers={providers}
      busy={busy || clerkStarting}
      onClick={(provider) => {
        const route = authRouteFor(provider, true);
        if (route === "clerk") return startClerk(provider.clerk);
        return onAppKit(provider);
      }}
    />
  );
}

/** Clerk is not configured: no Clerk hook may be called here at all. */
function AppKitTiles({ providers, busy, onAppKit }) {
  return (
    <Tiles
      providers={providers}
      busy={busy}
      onClick={(provider) => onAppKit(provider)}
    />
  );
}

export function ProviderTiles(props) {
  return CLERK_ENABLED ? <ClerkTiles {...props} /> : <AppKitTiles {...props} />;
}
