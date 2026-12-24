"use client";

/**
 * The sidebar's menu artwork (public/menu-icons/*.svg) as components, so a
 * mode shows the SAME mark wherever it appears: the composer chip, the
 * empty state, the History rows. Drop-in for the lucide icons they replace
 * (they take `className` the same way). BrandMark recolours the SVG to the
 * current text colour, so light and dark follow the theme.
 */

import { BrandMark } from "@/components/brand-mark";

function make(src) {
  const Icon = ({ className = "h-4 w-4" }) => <BrandMark src={src} className={`${className} shrink-0`} />;
  return Icon;
}

export const CompareIcon = make("/menu-icons/compare_models.svg");
export const AgenticChatIcon = make("/menu-icons/agentic_chat.svg");
export const QuickChatIcon = make("/menu-icons/quick_chat.svg");
