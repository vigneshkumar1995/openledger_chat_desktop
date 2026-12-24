/**
 * A catalog entry's icon, looked up by its lucide name. Server components
 * only: the lookup imports every lucide icon, so a client component would
 * ship all of them. Client components get the rendered glyph as a prop.
 */

import { createElement } from "react";
import * as Lucide from "lucide-react";
import { familyStyle } from "./family-style";

const FALLBACK = Lucide.Sparkles;

export function resolveIcon(name) {
  const Icon = Lucide[name];
  return Icon && typeof Icon === "object" && "render" in Icon ? Icon : FALLBACK;
}

export function ToolIcon({ name }) {
  return createElement(resolveIcon(name), { "aria-hidden": "true" });
}

/** The family-tinted square. `size`: "lg" (58px), undefined (46px), "md" (40px), "sm" (36px). */
export function ToolGlyph({ icon, family, size }) {
  return (
    <span className={`th-glyph th-fam${size ? ` ${size}` : ""}`} style={familyStyle(family)}>
      <ToolIcon name={icon} />
    </span>
  );
}
