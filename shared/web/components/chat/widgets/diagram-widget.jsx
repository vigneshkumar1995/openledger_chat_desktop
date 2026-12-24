/**
 * Diagram widget — ```diagram
 *
 *   { "title": "…", "code": "flowchart TD\n  A[Start] --> B[Finish]" }
 *
 * Mermaid, and mermaid is BIG — 102 MB installed, and the largest thing
 * in this app by a wide margin. So it is imported dynamically, inside
 * the effect, and only when a diagram actually appears in an answer. An
 * answer with no diagram never downloads a byte of it.
 *
 * Mermaid is also the one widget whose payload is not JSON-shaped data
 * but a small language of its own, which the model gets wrong more often
 * than it gets JSON wrong. A failed parse falls back to the source text
 * rather than an error card — a reader can still see what was meant.
 */

"use client";

import { useEffect, useId, useState } from "react";
import { text } from "@/lib/chat/widgets/parse";
import { WidgetFrame } from "./widget-frame";
import { useTranslation } from "react-i18next";
import { DEFAULT_PALETTE, MAX_SERIES } from "@/lib/chat/widgets/echarts-theme";
import { renderMermaid } from "@/lib/chat/widgets/mermaid-render";

/**
 * Mermaid reads its colours once, at init, from a theme object — it
 * cannot follow CSS variables. So the palette is resolved from the live
 * computed styles and mermaid is re-initialised whenever the theme
 * changes, which is what keeps a diagram from staying light on a dark
 * page after a toggle.
 */
/** Mermaid's colour scale is this long; shorter and sections repeat raw. */
const SCALE_LENGTH = 12;

/** Relative luminance, for deciding whether a label reads black or white. */
function luminance(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex).trim());
  if (!m) return 0;
  const n = parseInt(m[1], 16);
  const channel = (c) => {
    const x = c / 255;
    return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  };
  return (
    0.2126 * channel((n >> 16) & 255) +
    0.7152 * channel((n >> 8) & 255) +
    0.0722 * channel(n & 255)
  );
}

/** WCAG contrast ratio between two hex colours. */
function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/**
 * ⚠️ THE COLOUR SCALE IS A SEPARATE THING FROM primaryColor, AND NOT
 * SETTING IT IS WHY DIAGRAMS WERE INVISIBLE.
 *
 * Mindmap nodes (and pie slices, journey rows, timeline blocks) are
 * filled from cScale0…N, which mermaid's base theme defaults to
 * `this.cScale0 = this.cScale0 || this.primaryColor`. primaryColor here
 * is a SURFACE token, so every node came out the colour of the page it
 * sat on: #1c1c1f on #09090b in dark, #ffffff on #f1f1f1 in light.
 *
 * The app's own chart palette is used instead — the same `--series-N`
 * the charts read, already defined per theme, so a diagram and a chart
 * agree and the toggle is handled for free.
 */
function colourScale(v) {
  const fills = Array.from({ length: SCALE_LENGTH }, (_, i) =>
    v(`--series-${(i % MAX_SERIES) + 1}`, DEFAULT_PALETTE[i % MAX_SERIES]),
  );
  const out = {};
  fills.forEach((fill, i) => {
    out[`cScale${i}`] = fill;
    /*
     * ⚠️ THE MINDMAP ROOT IS NOT PART OF cScale. Mermaid styles
     * `.section-root` from the GIT graph palette — `fill: git0`, with
     * `gitBranchLabel0` for its text — so fixing only cScale left the
     * centre node the one still invisible: measured #000000 on #09090b.
     * Setting both here also makes an actual git graph legible, which
     * had the same defect for the same reason.
     */
    if (i < 8) {
      out[`git${i}`] = fill;
      out[`gitBranchLabel${i}`] = contrast(fill, "#ffffff") >= contrast(fill, "#111111")
        ? "#ffffff"
        : "#111111";
    }
    /*
     * ⚠️ WHICHEVER CONTRASTS MORE, NOT A LUMINANCE CUTOFF. A `> 0.5`
     * rule kept white on the mid-tone swatches, where it measured 2.75
     * against the fill — under the 3.0 that large text needs. Comparing
     * both candidates fixes exactly the cases a threshold gets wrong.
     */
    out[`cScaleLabel${i}`] = contrast(fill, "#ffffff") >= contrast(fill, "#111111")
      ? "#ffffff"
      : "#111111";
    out[`cScalePeer${i}`] = fill;
  });
  return out;
}

function themeVariables() {
  if (typeof window === "undefined") return {};
  const cs = getComputedStyle(document.documentElement);
  const v = (name, fallback) => cs.getPropertyValue(name).trim() || fallback;
  return {
    background: v("--bg-surface-sunken", "#ffffff"),
    primaryColor: v("--bg-surface-raised", "#f1f1f1"),
    primaryTextColor: v("--text-primary", "#262626"),
    primaryBorderColor: v("--border-strong", "#c2c0bb"),
    lineColor: v("--border-strong", "#c2c0bb"),
    secondaryColor: v("--bg-selected", "#e9e8e4"),
    tertiaryColor: v("--bg-surface", "#ffffff"),
    fontFamily: "var(--font-geist), ui-sans-serif, system-ui, sans-serif",
    fontSize: "14px",
    ...colourScale(v),
  };
}

export function DiagramWidget({ data }) {
  const { t } = useTranslation("chat");
  const source = text(data.code || data.chart || data.diagram, 20000);
  const id = useId().replace(/[^a-zA-Z0-9]/g, "");
  const [svg, setSvg] = useState(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!source) return undefined;
    let cancelled = false;

    (async () => {
      try {
        // Dynamic import inside renderMermaid: mermaid stays out of the main
        // bundle. securityLevel "strict" (its default there) means no click
        // handlers or inline HTML from model output.
        const { svg: rendered } = await renderMermaid(`d${id}`, source, {
          theme: "base",
          themeVariables: themeVariables(),
        });
        if (!cancelled) {
          setSvg(rendered);
          setFailed(false);
        }
      } catch {
        // Mermaid throws on any syntax it does not know; the source is
        // still the most useful thing to show.
        if (!cancelled) setFailed(true);
      }
    })();

    return () => {
      cancelled = true;
    };
    // Re-renders on a theme change: mermaid bakes colours in at render.
  }, [source, id]);

  return (
    <WidgetFrame
      title={data.title ? text(data.title, 120) : t("chat:widgets.titles.diagram", "Diagram")}
      copyText={source}
    >
      {failed || !svg ? (
        <pre className="overflow-x-auto px-4 py-3 font-[family-name:var(--font-roboto-mono),ui-monospace,monospace] text-[13px] leading-[1.5] text-ink">
          {source}
        </pre>
      ) : (
        <div
          className="overflow-x-auto px-4 py-4 [&_svg]:mx-auto [&_svg]:h-auto [&_svg]:max-w-full"
          /**
           * Mermaid's own output, and the only innerHTML in the widget
           * layer. It is safe HERE because securityLevel "strict" makes
           * mermaid sanitise the diagram it produces — the model's text
           * never reaches the DOM unparsed.
           */
          dangerouslySetInnerHTML={{ __html: svg }}
        />
      )}
    </WidgetFrame>
  );
}
