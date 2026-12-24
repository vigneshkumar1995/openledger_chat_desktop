"use client";

/**
 * A slide as Studio rendered it: when the document carries `previews`
 * (one PNG per rendered slide, drawn from the same layout as the PPTX and
 * PDF), the slide shows that image, so the chat, the editor and present
 * mode show exactly what the download contains. Without a preview (an
 * unsaved edit, an older document) the slide is drawn in the browser from
 * its spec (R2 O4, plan §3.4): 16:9
 * by default, or the spec's `aspect` (1:1, 4:5 — T1 C9, slide-model.js),
 * the same boxes, sizes and three themes as Studio's PPTX
 * (agenticDocumentRender.js renderPptx), with the deck's own `colors`
 * over the theme's when it sets any, so the preview looks like the
 * download. Positions are percentages of the 13.333 × 7.5 in slide and
 * type sizes are container units, so it scales from a strip thumbnail to
 * full screen. Text is plain (as in the PPTX); no HTML from the spec.
 * Used by the Slides editor, present mode and the chat card thumbnails.
 */

import { assetSrc } from "@/lib/agentic-v2/library";
import { plainInline } from "./doc-model";
import { aspectOf, themeOf } from "./slide-model";

/* The layout is written in inches of the 13.333 × 7.5 in (16:9) slide and
   drawn in percentages, so another shape keeps the same layout: x and
   widths follow the slide's width, y and heights its height. */
const W = 13.333;
const H = 7.5;
/** Inches between a Title/Section slide's divider bar and its body text. */
const SECTION_GAP = 0.2;
/** pt → cqw: type sizes follow the slide's width, whatever its shape. */
const pt = (n) => `${((n / 72 / W) * 100).toFixed(3)}cqw`;
const box = (x, y, w, h) => ({ position: "absolute", left: `${(x / W) * 100}%`, top: `${(y / H) * 100}%`, width: `${(w / W) * 100}%`, height: `${(h / H) * 100}%` });

function Text({ x, y, w, h, size, color, bold, italic, align = "left", valign = "top", children, testId }) {
  return (
    <div
      style={{
        ...box(x, y, w, h),
        fontSize: pt(size),
        color,
        fontWeight: bold ? 700 : 400,
        fontStyle: italic ? "italic" : "normal",
        textAlign: align,
        display: "flex",
        flexDirection: "column",
        justifyContent: valign === "middle" ? "center" : "flex-start",
        overflow: "hidden",
        lineHeight: 1.2,
        overflowWrap: "anywhere",
      }}
      data-testid={testId}
    >
      {children}
    </div>
  );
}

function Bullets({ items }) {
  return (
    <ul style={{ listStyle: "disc", paddingLeft: "1.1em", margin: 0 }}>
      {items.map((t, i) => (
        <li key={i} style={{ marginBottom: "0.35em" }}>
          {plainInline(t)}
        </li>
      ))}
    </ul>
  );
}

function Picture({ id, x, y, w, h, alt = "" }) {
  return (
    <div style={{ ...box(x, y, w, h), display: "flex", alignItems: "flex-start", justifyContent: "center" }}>
      {/* eslint-disable-next-line @next/next/no-img-element -- signed redirect */}
      <img src={assetSrc(id)} alt={alt} style={{ maxWidth: "100%", maxHeight: "100%", objectFit: "contain" }} loading="lazy" decoding="async" />
    </div>
  );
}

function Body({ s, t }) {
  const items = (k) => (s[k] || []).filter((x) => String(x).trim());
  switch (s.layout) {
    case "title":
    case "section": {
      const isTitle = s.layout === "title";
      // The body starts under the divider bar and runs to the bottom margin,
      // so up to 4 lines never sit under the bar (a Section's bar is at 4.4 in).
      const rule = isTitle ? 3.9 : 4.4;
      const bodyY = rule + SECTION_GAP;
      return (
        <>
          <Text x={0.8} y={isTitle ? 2.4 : 2.9} w={W - 1.6} h={1.4} size={isTitle ? 44 : 36} color={t.title} bold align="center" valign="middle" testId="slide-title">
            {s.title}
          </Text>
          <div style={{ ...box(W / 2 - 1, rule, 2, 0.06), background: t.accent }} data-testid="slide-rule" />
          {items("bullets").length ? (
            <Text x={1} y={bodyY} w={W - 2} h={H - bodyY - 0.4} size={20} color={t.text} align="center" testId="slide-body">
              {items("bullets").map((b, i) => (
                <span key={i}>{plainInline(b)}</span>
              ))}
            </Text>
          ) : null}
        </>
      );
    }
    case "quote": {
      const words = items("bullets").length ? items("bullets") : [s.title];
      return (
        <>
          <Text x={1.2} y={1.6} w={W - 2.4} h={3.2} size={30} color={t.title} italic align="center" valign="middle" testId="slide-quote">
            {`“${plainInline(words.join(" "))}”`}
          </Text>
          {items("bullets").length && s.title ? (
            <Text x={1.2} y={5} w={W - 2.4} h={0.6} size={18} color={t.text} align="center">
              {`— ${s.title}`}
            </Text>
          ) : null}
        </>
      );
    }
    case "two_column":
      return (
        <>
          <Text x={0.6} y={0.4} w={W - 1.2} h={1} size={32} color={t.title} bold testId="slide-title">
            {s.title}
          </Text>
          <Text x={0.6} y={1.6} w={W / 2 - 0.9} h={5.2} size={18} color={t.text}>
            <Bullets items={items("left")} />
          </Text>
          <Text x={W / 2 + 0.3} y={1.6} w={W / 2 - 0.9} h={5.2} size={18} color={t.text}>
            <Bullets items={items("right")} />
          </Text>
        </>
      );
    case "image": {
      const top = s.title ? 1.3 : 0.4;
      return (
        <>
          {s.title ? (
            <Text x={0.6} y={0.3} w={W - 1.2} h={0.9} size={28} color={t.title} bold testId="slide-title">
              {s.title}
            </Text>
          ) : null}
          {s.image_asset_id ? <Picture id={s.image_asset_id} alt={s.title || ""} x={0.6} y={top} w={W - 1.2} h={H - top - 0.4} /> : null}
        </>
      );
    }
    default: {
      const img = s.image_asset_id;
      return (
        <>
          <Text x={0.6} y={0.4} w={W - 1.2} h={1} size={32} color={t.title} bold testId="slide-title">
            {s.title}
          </Text>
          <Text x={0.6} y={1.6} w={img ? W / 2 - 0.6 : W - 1.2} h={5.2} size={20} color={t.text}>
            <Bullets items={items("bullets")} />
          </Text>
          {img ? <Picture id={img} alt={s.title || ""} x={W / 2 + 0.3} y={1.6} w={W / 2 - 0.6} h={5.2} /> : null}
        </>
      );
    }
  }
}

/**
 * Studio's preview for the spec slide at `index` (0-based): the first
 * rendered slide made from it (a long slide continues on more), or null.
 */
export function previewFor(previews, index) {
  if (!Array.isArray(previews)) return null;
  return previews.find((p) => p && (p.spec_slide ?? p.slide) === index + 1 && (p.asset_id || p.url)) || null;
}

const previewSrc = (p) => (p.asset_id ? assetSrc(p.asset_id) : p.url);

export function SlidePreview({ slide, theme = "light", aspect = "16:9", colors, image, className = "", label, ...rest }) {
  const t = themeOf(theme, colors);
  const a = aspectOf(aspect);
  if (image && (image.asset_id || image.url)) {
    return (
      <div
        className={`relative w-full overflow-hidden ${className}`}
        style={{ aspectRatio: `${a.w} / ${a.h}`, background: t.bg }}
        data-aspect={a.id}
        aria-label={label}
        role="img"
        data-testid="slide-preview"
        data-source="studio"
        data-layout={slide?.layout}
        data-theme={theme}
        {...rest}
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- signed redirect */}
        <img src={previewSrc(image)} alt={label || slide?.title || ""} className="absolute inset-0 h-full w-full object-contain" loading="lazy" decoding="async" draggable={false} />
      </div>
    );
  }
  return (
    <div
      className={`relative w-full overflow-hidden ${className}`}
      style={{ containerType: "inline-size", aspectRatio: `${a.w} / ${a.h}`, background: t.bg, fontFamily: "Arial, Helvetica, sans-serif" }}
      data-aspect={a.id}
      aria-label={label}
      data-testid="slide-preview"
      data-source="spec"
      data-layout={slide?.layout}
      data-theme={theme}
      {...rest}
    >
      {slide ? <Body s={slide} t={t} /> : null}
    </div>
  );
}
