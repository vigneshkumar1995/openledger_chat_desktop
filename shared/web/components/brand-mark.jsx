"use client";

import {
  APP_LOGO_DARK,
  APP_LOGO_LIGHT,
  APP_ICON_DARK,
  APP_ICON_LIGHT,
  APP_LOGO_SRC,
  APP_ICON_SRC,
  APP_NAME,
} from "@/lib/brand";

/**
 * BrandLogo — full wordmark logo for both dark and white/light themes.
 * - Dark theme: heyopen_wordmark_white.svg
 * - Light theme: Heyopen_wordmark_black.svg
 *
 * ⚠️ Give it a real width (e.g. "h-6 w-24"), not w-auto: the SVGs have a
 * viewBox only, and iOS Safari doesn't size the w-full <img> from it — the
 * box grew to the full row and pushed the campaign header's buttons off
 * screen. width/height below give WebKit the 4:1 ratio as a safety net.
 */
export function BrandLogo({ className, title = APP_NAME }) {
  return (
    <span
      className={`inline-flex items-center shrink-0 ${className || "h-8 w-auto"}`}
      title={title}
    >
      {/* Light / White Theme Wordmark */}
      <img
        src={APP_LOGO_LIGHT}
        alt={title}
        width={400}
        height={100}
        className="block dark:hidden h-full w-full object-contain object-left select-none pointer-events-none"
        loading="eager"
      />
      {/* Dark Theme Wordmark */}
      <img
        src={APP_LOGO_DARK}
        alt={title}
        width={400}
        height={100}
        className="hidden dark:block h-full w-full object-contain object-left select-none pointer-events-none"
        loading="eager"
      />
    </span>
  );
}

/**
 * BrandIcon — the icon mark.
 *
 * ⚠️ BOTH THEME SLOTS RESOLVE TO THE SAME FILE. The HeyOpen mark is
 * orange in the black and the white lockup alike — only the wordmark's
 * TEXT changes colour — so there is no per-theme icon to swap. The
 * two <img> elements below are kept rather than collapsed into one:
 * they cost nothing while the sources match, and they are what makes
 * re-introducing a per-theme mark a one-line change in lib/brand.js.
 */
export function BrandIcon({ className, title = APP_NAME }) {
  return (
    <span
      className={`inline-flex items-center justify-center shrink-0 ${className || "h-6 w-6"}`}
      title={title}
    >
      {/* Light Theme Icon */}
      <img
        src={APP_ICON_LIGHT}
        alt={title}
        className="block dark:hidden h-full w-full object-contain select-none pointer-events-none"
        loading="eager"
      />
      {/* Dark Theme Icon */}
      <img
        src={APP_ICON_DARK}
        alt={title}
        className="hidden dark:block h-full w-full object-contain select-none pointer-events-none"
        loading="eager"
      />
    </span>
  );
}

/**
 * BrandMark — universal brand mark router.
 * If passed the logo or icon, routes to the theme-specific SVG assets.
 * Otherwise falls back to CSS mask currentColor for custom icons.
 */
export function BrandMark({ src, className, title }) {
  const isLogo =
    src === APP_LOGO_SRC ||
    src === APP_LOGO_DARK ||
    src === APP_LOGO_LIGHT ||
    (typeof src === "string" && (src.includes("wordmark") || src.includes("full_logo")));

  if (isLogo) {
    return <BrandLogo className={className} title={title} />;
  }

  const isIcon =
    src === APP_ICON_SRC ||
    src === APP_ICON_DARK ||
    src === APP_ICON_LIGHT ||
    (typeof src === "string" && src.includes("icon_mark"));

  if (isIcon) {
    return <BrandIcon className={className} title={title} />;
  }

  // Fallback for dock/navigation SVGs (recolours via currentColor mask)
  return (
    <span
      aria-hidden
      title={title}
      className={`inline-block bg-current ${className || "h-[18px] w-[18px]"}`}
      style={{
        WebkitMaskImage: `url(${src})`,
        maskImage: `url(${src})`,
        WebkitMaskRepeat: "no-repeat",
        maskRepeat: "no-repeat",
        WebkitMaskPosition: "center",
        maskPosition: "center",
        WebkitMaskSize: "contain",
        maskSize: "contain",
      }}
    />
  );
}
