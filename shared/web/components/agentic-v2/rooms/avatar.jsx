"use client";

/**
 * A room author's avatar: Octo's mark, an agent's emoji on its colour, or
 * the person's initial. Colour is a tint (12% of the agent's colour), so
 * any colour an agent picks stays readable in both themes.
 */

import { memo } from "react";
import { Info } from "lucide-react";
import { OctoMark } from "./octo";

const SIZES = { sm: "h-6 w-6 text-xs", md: "h-8 w-8 text-base" };

/** `#rgb`/`#rrggbb` → the same colour at `alpha`, or null. */
export function tint(color, alpha = 0.14) {
  if (typeof color !== "string" || !/^#[0-9a-f]{3,8}$/i.test(color)) return null;
  let hex = color.slice(1);
  if (hex.length === 3 || hex.length === 4) hex = hex.slice(0, 3).replace(/./g, (c) => c + c);
  hex = hex.slice(0, 6);
  const n = Number.parseInt(hex, 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

export const Avatar = memo(function Avatar({ author, member, size = "md" }) {
  const cls = `grid shrink-0 place-items-center rounded-full ${SIZES[size] || SIZES.md}`;
  if (author?.kind === "system") {
    return (
      <span className={`${cls} bg-selected text-muted`} aria-hidden>
        <Info className="h-3.5 w-3.5" />
      </span>
    );
  }
  if (author?.kind === "user") {
    const initial = String(author.name || "Y").trim().charAt(0).toUpperCase() || "Y";
    return (
      <span className={`${cls} bg-selected font-medium text-ink`} aria-hidden>
        {initial}
      </span>
    );
  }
  const isOcto = member?.is_octo || author?.is_octo;
  if (isOcto) {
    return (
      <span className={`${cls} bg-[#ff5500]/10`} aria-hidden>
        <OctoMark size={size === "sm" ? 16 : 20} />
      </span>
    );
  }
  const color = member?.color || author?.color || null;
  return (
    <span className={`${cls} ${color ? "" : "bg-selected"}`} style={color ? { backgroundColor: tint(color), boxShadow: `inset 0 0 0 1px ${tint(color, 0.35)}` } : undefined} aria-hidden>
      {member?.emoji || author?.emoji || "🤖"}
    </span>
  );
});
