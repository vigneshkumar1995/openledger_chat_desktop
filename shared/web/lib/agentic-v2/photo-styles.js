/**
 * Photo styles and photo-to-video motions (the gallery at
 * /agentic-chat/styles and the image card's Style… / Animate… menus).
 *
 * Each one is an ordinary tagged chat message the agent maps with no
 * follow-up questions:
 *   style:  `@img3 restyle: watercolor`
 *   motion: `@img3 animate: slow_zoom`
 * A video still goes through the usual proposal → approval card, so
 * nothing is charged without the user's approval.
 *
 * `icon` is a lucide-react icon name (components/agentic-v2/tool-icons.jsx);
 * `art` is a CSS gradient for the card, so the gallery needs no images.
 * Client + server safe.
 */

import { tx } from "@/lib/i18n/translate";
import { msg } from "@/lib/i18n/msg";
import { lazyText } from "./lazy-text";

const LABEL_RE = /^[a-z0-9_-]{1,24}$/;

export const PHOTO_STYLES = [
  lazyText({ id: "anime", title: msg("agents:lib.photoStyles.styles.anime.title", "Anime"), blurb: msg("agents:lib.photoStyles.styles.anime.blurb", "Bold lines, bright cel shading"), icon: "Sparkles", art: "linear-gradient(135deg, #ff9ac1 0%, #8f7bff 55%, #4cc9f0 100%)" }),
  lazyText({ id: "cartoon_3d", title: msg("agents:lib.photoStyles.styles.cartoon3d.title", "3D cartoon"), blurb: msg("agents:lib.photoStyles.styles.cartoon3d.blurb", "Soft, rounded animated-film look"), icon: "Smile", art: "linear-gradient(135deg, #ffd166 0%, #ff8c61 50%, #ef476f 100%)" }),
  lazyText({ id: "plush_toy", title: msg("agents:lib.photoStyles.styles.plushToy.title", "Plush toy"), blurb: msg("agents:lib.photoStyles.styles.plushToy.blurb", "The subject as a soft stuffed toy"), icon: "Heart", art: "radial-gradient(circle at 30% 30%, #ffe5ec 0%, #ffc2d1 45%, #c9a7eb 100%)" }),
  lazyText({ id: "caricature", title: msg("agents:lib.photoStyles.styles.caricature.title", "Caricature"), blurb: msg("agents:lib.photoStyles.styles.caricature.blurb", "Playful exaggerated features, kind not mocking"), icon: "Laugh", art: "linear-gradient(135deg, #f9c74f 0%, #f9844a 50%, #90be6d 100%)" }),
  lazyText({ id: "watercolor", title: msg("agents:lib.photoStyles.styles.watercolor.title", "Watercolour"), blurb: msg("agents:lib.photoStyles.styles.watercolor.blurb", "Loose washes on textured paper"), icon: "Droplets", art: "radial-gradient(circle at 25% 35%, #a8dadc 0%, transparent 55%), radial-gradient(circle at 75% 65%, #f4acb7 0%, transparent 55%), #fdf6ec" }),
  lazyText({ id: "oil_painting", title: msg("agents:lib.photoStyles.styles.oilPainting.title", "Oil painting"), blurb: msg("agents:lib.photoStyles.styles.oilPainting.blurb", "Rich brush strokes, classic portrait light"), icon: "Palette", art: "linear-gradient(135deg, #3d2c1e 0%, #8c5a2b 45%, #d4a259 100%)" }),
  lazyText({ id: "pencil_sketch", title: msg("agents:lib.photoStyles.styles.pencilSketch.title", "Pencil sketch"), blurb: msg("agents:lib.photoStyles.styles.pencilSketch.blurb", "Graphite lines and shading"), icon: "Pencil", art: "repeating-linear-gradient(135deg, #e9e9e9 0 6px, #cfcfcf 6px 8px), #e9e9e9" }),
  lazyText({ id: "comic_book", title: msg("agents:lib.photoStyles.styles.comicBook.title", "Comic book"), blurb: msg("agents:lib.photoStyles.styles.comicBook.blurb", "Inked lines, halftone dots, bold colour"), icon: "Zap", art: "radial-gradient(circle, #1d1d1d 1.5px, transparent 1.6px) 0 0 / 10px 10px, linear-gradient(135deg, #ffd60a 0%, #ff3c38 100%)" }),
  lazyText({ id: "pixel_art", title: msg("agents:lib.photoStyles.styles.pixelArt.title", "Pixel art"), blurb: msg("agents:lib.photoStyles.styles.pixelArt.blurb", "Retro 16-bit game sprite"), icon: "Gamepad2", art: "conic-gradient(#4361ee 25%, #3a0ca3 0 50%, #4361ee 0 75%, #3a0ca3 0) 0 0 / 16px 16px" }),
  lazyText({ id: "claymation", title: msg("agents:lib.photoStyles.styles.claymation.title", "Claymation"), blurb: msg("agents:lib.photoStyles.styles.claymation.blurb", "Hand-made clay figure, studio light"), icon: "Hand", art: "radial-gradient(circle at 35% 30%, #ffb38a 0%, #e76f51 55%, #9c4221 100%)" }),
  lazyText({ id: "storybook", title: msg("agents:lib.photoStyles.styles.storybook.title", "Storybook"), blurb: msg("agents:lib.photoStyles.styles.storybook.blurb", "Gentle hand-painted children's book illustration"), icon: "BookOpen", art: "linear-gradient(160deg, #b8e0d2 0%, #eac4d5 50%, #f6eac2 100%)" }),
  lazyText({ id: "vintage_film", title: msg("agents:lib.photoStyles.styles.vintageFilm.title", "Vintage film"), blurb: msg("agents:lib.photoStyles.styles.vintageFilm.blurb", "Warm 1970s film grain and fade"), icon: "Camera", art: "linear-gradient(135deg, #e9c46a 0%, #d08c60 50%, #7f5539 100%)" }),
  lazyText({ id: "neon_cyberpunk", title: msg("agents:lib.photoStyles.styles.neonCyberpunk.title", "Neon city"), blurb: msg("agents:lib.photoStyles.styles.neonCyberpunk.blurb", "Glowing neon night colours"), icon: "Building2", art: "linear-gradient(135deg, #0b0221 0%, #7209b7 50%, #f72585 80%, #4cc9f0 100%)" }),
  lazyText({ id: "studio_headshot", title: msg("agents:lib.photoStyles.styles.studioHeadshot.title", "Studio headshot"), blurb: msg("agents:lib.photoStyles.styles.studioHeadshot.blurb", "Clean professional portrait, soft backdrop"), icon: "UserRound", art: "radial-gradient(circle at 50% 40%, #f1f3f5 0%, #ced4da 60%, #868e96 100%)" }),
  lazyText({ id: "sticker", title: msg("agents:lib.photoStyles.styles.sticker.title", "Sticker"), blurb: msg("agents:lib.photoStyles.styles.sticker.blurb", "Die-cut sticker with a white outline"), icon: "Sticker", art: "radial-gradient(circle at 50% 50%, #80ed99 0 38%, #ffffff 38% 46%, #e9ecef 46%)" }),
];

export const PHOTO_MOTIONS = [
  lazyText({ id: "gentle_motion", title: msg("agents:lib.photoStyles.motions.gentleMotion.title", "Gentle motion"), blurb: msg("agents:lib.photoStyles.motions.gentleMotion.blurb", "Subtle natural movement, camera almost still"), icon: "Leaf", art: "linear-gradient(135deg, #d8f3dc 0%, #95d5b2 50%, #52b788 100%)" }),
  lazyText({ id: "slow_zoom", title: msg("agents:lib.photoStyles.motions.slowZoom.title", "Slow zoom"), blurb: msg("agents:lib.photoStyles.motions.slowZoom.blurb", "A slow push-in toward the subject"), icon: "ZoomIn", art: "repeating-radial-gradient(circle at 50% 50%, #caf0f8 0 8px, #90e0ef 8px 16px)" }),
  lazyText({ id: "wave_hello", title: msg("agents:lib.photoStyles.motions.waveHello.title", "Wave hello"), blurb: msg("agents:lib.photoStyles.motions.waveHello.blurb", "The person waves at the camera and smiles"), icon: "Hand", art: "linear-gradient(135deg, #ffe066 0%, #ffa94d 100%)" }),
  lazyText({ id: "smile_blink", title: msg("agents:lib.photoStyles.motions.smileBlink.title", "Smile and blink"), blurb: msg("agents:lib.photoStyles.motions.smileBlink.blurb", "A natural smile and blink"), icon: "Smile", art: "linear-gradient(135deg, #ffd6e0 0%, #ffafcc 50%, #cdb4db 100%)" }),
  lazyText({ id: "hair_wind", title: msg("agents:lib.photoStyles.motions.hairWind.title", "Breeze"), blurb: msg("agents:lib.photoStyles.motions.hairWind.blurb", "Hair and clothes move in a light wind"), icon: "Wind", art: "linear-gradient(110deg, #e0fbfc 0%, #98c1d9 50%, #3d5a80 100%)" }),
  lazyText({ id: "cinematic_pan", title: msg("agents:lib.photoStyles.motions.cinematicPan.title", "Cinematic pan"), blurb: msg("agents:lib.photoStyles.motions.cinematicPan.blurb", "A slow sideways camera move with depth"), icon: "MoveHorizontal", art: "linear-gradient(90deg, #14213d 0%, #fca311 50%, #14213d 100%)" }),
  lazyText({ id: "parallax_3d", title: msg("agents:lib.photoStyles.motions.parallax3d.title", "3D photo"), blurb: msg("agents:lib.photoStyles.motions.parallax3d.blurb", "Depth effect: the foreground lifts off the background"), icon: "Layers", art: "linear-gradient(135deg, #4361ee 0 33%, #7209b7 33% 66%, #f72585 66%)" }),
  lazyText({ id: "falling_snow", title: msg("agents:lib.photoStyles.motions.fallingSnow.title", "Falling snow"), blurb: msg("agents:lib.photoStyles.motions.fallingSnow.blurb", "Soft snow falls through the scene"), icon: "Snowflake", art: "radial-gradient(circle, #ffffff 1.5px, transparent 2px) 0 0 / 14px 14px, linear-gradient(180deg, #a9bcd0 0%, #e2eafc 100%)" }),
  lazyText({ id: "living_portrait", title: msg("agents:lib.photoStyles.motions.livingPortrait.title", "Living portrait"), blurb: msg("agents:lib.photoStyles.motions.livingPortrait.blurb", "Subtle breathing, eye movement, a gentle head turn"), icon: "ScanFace", art: "linear-gradient(135deg, #5f0f40 0%, #9a031e 50%, #fb8b24 100%)" }),
];

const STYLE_BY_ID = new Map(PHOTO_STYLES.map((s) => [s.id, s]));
const MOTION_BY_ID = new Map(PHOTO_MOTIONS.map((m) => [m.id, m]));

export const styleById = (id) => (typeof id === "string" && STYLE_BY_ID.get(id)) || null;
export const motionById = (id) => (typeof id === "string" && MOTION_BY_ID.get(id)) || null;

/** `@img3 restyle: anime`, or null for a bad label or an unknown style. */
export function styleMessage(label, id) {
  if (!LABEL_RE.test(String(label || "")) || !styleById(id)) return null;
  return `@${label} restyle: ${id}`;
}

/** `@img3 animate: slow_zoom`, or null for a bad label or an unknown motion. */
export function motionMessage(label, id) {
  if (!LABEL_RE.test(String(label || "")) || !motionById(id)) return null;
  return `@${label} animate: ${id}`;
}

/**
 * How a preset message reads in the user's bubble: "@img2 animate: slow_zoom"
 * → "Animate @img2 · Slow zoom". null for any other text (shown as typed).
 * Display only: the message sent and saved is unchanged.
 */
export function presetMessageLabel(text) {
  const m = /^@([a-z0-9_-]{1,24}) (restyle|animate): ([a-z0-9_]+)\s*$/.exec(String(text || ""));
  if (!m) return null;
  const item = m[2] === "restyle" ? styleById(m[3]) : motionById(m[3]);
  if (!item) return null;
  return m[2] === "restyle"
    ? tx("agents:lib.photoStyles.presetRestyle", "Restyle @{{label}} · {{title}}", { label: m[1], title: item.title })
    : tx("agents:lib.photoStyles.presetAnimate", "Animate @{{label}} · {{title}}", { label: m[1], title: item.title });
}

/** The gallery's two tabs; `?tab=video` opens the second. */
export const GALLERY_TABS = [
  lazyText({ id: "styles", name: msg("agents:lib.photoStyles.tabs.styles", "Photo styles"), items: PHOTO_STYLES, kind: "style" }),
  lazyText({ id: "video", name: msg("agents:lib.photoStyles.tabs.video", "Photo to video"), items: PHOTO_MOTIONS, kind: "motion" }),
];
