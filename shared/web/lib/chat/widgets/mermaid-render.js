/**
 * mermaid.render, without the error graphic it leaves on the page.
 *
 * ⚠️ WITHOUT suppressErrorRendering, A FAILED PARSE LEAKS INTO <body>.
 * mermaid 11 renders into a temporary `<div id="d{id}">` appended to
 * document.body. On a parse error it draws its "Syntax error in text /
 * mermaid version x" bomb into that div and THROWS BEFORE its own
 * cleanup, so the div stays at the bottom of the page until reload —
 * while our catch already shows the diagram's source in the card.
 * Measured in node_modules/mermaid/dist/mermaid.core.mjs (render()).
 *
 * With the flag set, mermaid removes the div and just throws. The sweep
 * in `finally` is the backstop for any path that still leaves one: it
 * only touches mermaid's own temporaries (`d{id}`, `i{id}`) sitting
 * directly in <body>, never the SVG a widget is displaying.
 *
 * Mermaid is a module singleton, so EVERY caller must pass the flag —
 * that is why both renderers go through here.
 */
export async function renderMermaid(id, code, config = {}) {
  const mermaid = (await import("mermaid")).default;
  mermaid.initialize({ startOnLoad: false, securityLevel: "strict", ...config, suppressErrorRendering: true });
  try {
    return await mermaid.render(id, code);
  } finally {
    removeMermaidLeftovers(id);
  }
}

/** Mermaid's temporary render containers for `id`, if any are still in <body>. */
export function removeMermaidLeftovers(id) {
  if (typeof document === "undefined") return;
  for (const tmp of [`d${id}`, `i${id}`]) {
    const node = document.getElementById(tmp);
    if (node && node.parentNode === document.body) node.remove();
  }
}
