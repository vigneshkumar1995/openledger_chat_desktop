/**
 * Brand marks for the sign-in providers, and for the account menu's
 * community links.
 * ------------------------------------------------------------------
 * Inline SVG rather than files in /public: four small paths cost less
 * than four network requests on the one screen a signed-out visitor is
 * guaranteed to see, and inlining lets the monochrome marks inherit
 * `currentColor` so they read in both themes without a second asset.
 *
 * ⚠️ BRAND COLOURS ARE HARDCODED, AND THAT IS CORRECT HERE. The app is
 * otherwise strictly token-driven, but these are other companies'
 * marks: Discord is #5865F2 and WalletConnect is #3B99FC wherever they
 * appear, and recolouring them to our palette would make them harder to
 * recognise at 20px — which is the entire job of a provider icon.
 * Apple's is the exception: its mark is monochrome by design, so it
 * takes currentColor and follows the theme.
 */

"use client";

export function AppleMark({ className = "h-5 w-5" }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden>
      <path d="M17.05 12.54c-.02-2.3 1.88-3.4 1.96-3.46-1.07-1.56-2.73-1.78-3.32-1.8-1.41-.14-2.76.83-3.48.83-.72 0-1.83-.81-3.01-.79-1.55.02-2.98.9-3.78 2.29-1.61 2.8-.41 6.93 1.15 9.2.77 1.11 1.68 2.36 2.87 2.31 1.15-.05 1.59-.74 2.98-.74s1.78.74 3 .72c1.24-.02 2.02-1.13 2.78-2.25.88-1.29 1.24-2.54 1.26-2.6-.03-.01-2.42-.93-2.44-3.69zM14.8 5.37c.64-.77 1.07-1.85.95-2.92-.92.04-2.03.61-2.69 1.38-.59.68-1.11 1.78-.97 2.83 1.02.08 2.07-.52 2.71-1.29z" />
    </svg>
  );
}

export function DiscordMark({ className = "h-5 w-5" }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="#5865F2" aria-hidden>
      <path d="M20.32 4.68A19.8 19.8 0 0 0 15.44 3.2a.07.07 0 0 0-.08.04c-.21.37-.44.86-.6 1.25a18.3 18.3 0 0 0-5.5 0c-.17-.4-.4-.88-.62-1.25a.08.08 0 0 0-.08-.04c-1.7.3-3.34.8-4.88 1.48a.07.07 0 0 0-.03.03C.6 9.37-.36 13.9.11 18.39c0 .02.02.04.04.06a19.9 19.9 0 0 0 5.993 3.03.08.08 0 0 0 .085-.03c.46-.63.87-1.3 1.23-2a.08.08 0 0 0-.043-.11 13.1 13.1 0 0 1-1.872-.9.08.08 0 0 1-.008-.13c.126-.094.252-.192.372-.291a.07.07 0 0 1 .078-.01c3.927 1.8 8.18 1.8 12.061 0a.07.07 0 0 1 .079.009c.12.099.245.198.372.292a.08.08 0 0 1-.006.13c-.598.35-1.22.644-1.873.898a.08.08 0 0 0-.041.112c.36.698.772 1.362 1.225 1.993a.08.08 0 0 0 .084.03 19.9 19.9 0 0 0 6.002-3.03.08.08 0 0 0 .04-.058c.5-5.177-.838-9.674-3.549-13.667a.06.06 0 0 0-.031-.03zM8.02 15.65c-1.182 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.095 2.157 2.42 0 1.333-.956 2.418-2.157 2.418zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.095 2.157 2.42 0 1.333-.946 2.418-2.157 2.418z" />
    </svg>
  );
}

/** Telegram, in its brand blue. */
export function TelegramMark({ className = "h-5 w-5" }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden>
      <circle cx="12" cy="12" r="12" fill="#229ED9" />
      <path fill="#fff" d="M5.43 11.87c3.5-1.52 5.83-2.53 7-3.02 3.33-1.39 4.02-1.63 4.47-1.64.1 0 .32.02.47.14.12.1.15.23.17.33.01.1.03.31.02.48-.18 1.9-.96 6.5-1.36 8.63-.17.9-.5 1.2-.82 1.23-.7.06-1.23-.46-1.9-.9-1.06-.7-1.66-1.13-2.69-1.81-1.19-.78-.42-1.21.26-1.92.18-.18 3.25-2.98 3.31-3.23 0-.03.01-.15-.06-.21-.07-.06-.17-.04-.25-.02-.1.02-1.79 1.14-5.06 3.35-.48.33-.91.49-1.3.48-.43-.01-1.25-.24-1.87-.44-.75-.24-1.35-.37-1.3-.79.03-.22.33-.44.91-.66z" />
    </svg>
  );
}

/** Instagram, in its brand gradient. */
export function InstagramMark({ className = "h-5 w-5" }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden>
      <defs>
        <radialGradient id="ig-mark-grad" cx="30%" cy="107%" r="150%">
          <stop offset="0" stopColor="#FDF497" />
          <stop offset=".05" stopColor="#FDF497" />
          <stop offset=".45" stopColor="#FD5949" />
          <stop offset=".6" stopColor="#D6249F" />
          <stop offset=".9" stopColor="#285AEB" />
        </radialGradient>
      </defs>
      <rect x="1" y="1" width="22" height="22" rx="6" fill="url(#ig-mark-grad)" />
      <rect x="5.5" y="5.5" width="13" height="13" rx="4" fill="none" stroke="#fff" strokeWidth="1.8" />
      <circle cx="12" cy="12" r="3.1" fill="none" stroke="#fff" strokeWidth="1.8" />
      <circle cx="16.4" cy="7.6" r="1.05" fill="#fff" />
    </svg>
  );
}

export function WalletMark({ className = "h-5 w-5" }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden>
      {/*
        WalletConnect's mark, because that is what the tile opens: the
        AppKit wallet list, which IS WalletConnect. A generic outline
        wallet would have been our own glyph for someone else's product.

        ⚠️ IT CARRIES ITS OWN COLOURS — a filled disc, not currentColor.
        So its legibility does NOT follow the theme the way Apple's
        does, and both tiles have to be checked: #3B99FC reads against
        the light tile (#fff) and the dark one (#1c1c1f) alike, which is
        why the brand blue is kept rather than tinted.
      */}
      <circle cx="16" cy="16" r="16" fill="#3B99FC" />
      {/* The wave is drawn in WalletConnect's own 300x185 space and
          scaled into the disc, so the curves stay the official ones
          instead of a redrawn approximation. */}
      <g transform="translate(6 9.85) scale(0.0667)" fill="#fff">
        <path d="M61.44 36.26c48.91-47.89 128.21-47.89 177.12 0l5.89 5.76a6.04 6.04 0 0 1 0 8.67l-20.14 19.72a3.17 3.17 0 0 1-4.43 0l-8.1-7.93c-34.12-33.42-89.44-33.42-123.56 0l-8.68 8.5a3.17 3.17 0 0 1-4.43 0L54.98 51.25a6.04 6.04 0 0 1 0-8.67l6.46-6.32Zm218.77 40.77 17.92 17.55a6.04 6.04 0 0 1 0 8.67l-80.81 79.12a6.35 6.35 0 0 1-8.86 0l-57.35-56.15a1.59 1.59 0 0 0-2.21 0l-57.36 56.15a6.35 6.35 0 0 1-8.86 0L1.87 103.25a6.04 6.04 0 0 1 0-8.67l17.92-17.55a6.35 6.35 0 0 1 8.86 0l57.36 56.16a1.59 1.59 0 0 0 2.21 0l57.35-56.16a6.35 6.35 0 0 1 8.86 0l57.36 56.16a1.59 1.59 0 0 0 2.21 0l57.35-56.16a6.35 6.35 0 0 1 8.86 0Z" />
      </g>
    </svg>
  );
}

/**
 * Google's four-colour G.
 *
 * ⚠️ NOT /Models/Google.svg, WHICH IS INVISIBLE HERE. That asset is
 * drawn with fill="#333333" — fine on the model picker's light row,
 * near-black on this modal's dark tile, where it read as an empty
 * square while Apple and Discord were both plainly visible.
 * The official four-colour mark needs no dark: variant because it
 * carries its own contrast in both themes, and inlining it drops a
 * request on the one screen a signed-out visitor always sees.
 *
 * The asset is left alone: the model picker still uses it, on a
 * background where it works.
 */
export function GoogleMark({ className = "h-5 w-5" }) {
  return (
    <svg viewBox="0 0 48 48" className={className} aria-hidden>
      <path
        fill="#4285F4"
        d="M45.12 24.5c0-1.56-.14-3.06-.4-4.5H24v8.51h11.84c-.51 2.75-2.06 5.08-4.39 6.64v5.52h7.11c4.16-3.83 6.56-9.47 6.56-16.17z"
      />
      <path
        fill="#34A853"
        d="M24 46c5.94 0 10.92-1.97 14.56-5.33l-7.11-5.52c-1.97 1.32-4.49 2.1-7.45 2.1-5.73 0-10.58-3.87-12.31-9.07H4.34v5.7C7.96 41.07 15.4 46 24 46z"
      />
      <path
        fill="#FBBC05"
        d="M11.69 28.18C11.25 26.86 11 25.45 11 24s.25-2.86.69-4.18v-5.7H4.34C2.85 17.09 2 20.45 2 24s.85 6.91 2.34 9.88l7.35-5.7z"
      />
      <path
        fill="#EA4335"
        d="M24 10.75c3.23 0 6.13 1.11 8.41 3.29l6.31-6.31C34.91 4.18 29.93 2 24 2 15.4 2 7.96 6.93 4.34 14.12l7.35 5.7c1.73-5.2 6.58-9.07 12.31-9.07z"
      />
    </svg>
  );
}

/**
 * X's mark.
 *
 * ⚠️ NOT lucide's `X`, WHICH IS A CLOSE BUTTON. They share a name and
 * nothing else: lucide draws two crossing strokes for "dismiss", and
 * putting that next to "Follow us on X" reads as a way out of the menu
 * rather than a link to a profile.
 *
 * Monochrome by design, like Apple's, so it takes currentColor and
 * follows the theme.
 */
export function XMark({ className = "h-5 w-5" }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden>
      <path d="M13.72 10.47 20.94 2h-1.71l-6.27 7.35L7.95 2H2.17l7.57 11.12L2.17 22h1.71l6.62-7.76L15.79 22h5.78l-7.85-11.53Zm-2.34 2.75-.77-1.11L4.5 3.3h2.63l4.93 7.1.77 1.1 6.4 9.22h-2.63l-5.22-7.5Z" />
    </svg>
  );
}
