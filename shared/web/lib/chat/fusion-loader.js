/**
 * The "fusion" image loader effect (2026-12-16), ported from
 * reff/heyopen-image-loader.tsx (its default variant: premium chromium).
 * ------------------------------------------------------------------
 * A canvas of drifting RGB/ink beads over a soft light field while the
 * picture is generated; when the picture arrives the beads take its
 * colours and two wipes dissolve them into the finished image.
 *
 * ⚠️ ANY SHAPE, NOT ONLY SQUARE. The reference draws an S×S square and
 * centre-crops the image to it. Our pictures are 16:9, 9:16, 4:3…, and
 * the reveal has to END exactly on the picture the card then shows, so
 * every x uses the width W and every y the height H, and the image is
 * drawn to cover W×H (the slot is the image's own shape by then, so
 * "cover" is the whole picture). Dot sizes scale with the long side so
 * a 768-wide frame looks like the reference.
 *
 * Only the fusion variant: the other seven were never going to ship.
 */

const { min, max, sin, PI } = Math;
const clamp = (v, a = 0, b = 1) => min(b, max(a, v));
export const smooth = (v) => {
  const x = clamp(v);
  return x * x * (3 - 2 * x);
};

/** Seconds from the start of the reveal until the frame is the picture. */
export const FUSION_REVEAL_S = 3.3;
/** The reference never reveals before this much loader time has passed. */
export const FUSION_MIN_LOADER_S = 0.8;
/** The long side of the drawing buffer, as in the reference. */
export const FUSION_LONG_SIDE = 768;

function waveAt(u, v, t) {
  const wu = u + 0.14 * sin(v * 4.3 + t * 0.55);
  const wv = v + 0.14 * sin(u * 3.7 - t * 0.45);
  const wave =
    sin(wu * 6.4 - t * 0.85 + sin(wv * 4.6 + t * 0.4) * 2.1) +
    sin(Math.hypot(wu - 0.3, wv - 0.7) * 9 - t * 1.25) +
    sin((wu - wv) * 5.1 + t * 0.6);
  return smooth((wave + 1.3) / 3.5);
}

/** Buffer size for a box of this shape: long side FUSION_LONG_SIDE. */
export function fusionSize(boxW, boxH) {
  const w = boxW > 0 ? boxW : 1;
  const h = boxH > 0 ? boxH : 1;
  if (w >= h) return { W: FUSION_LONG_SIDE, H: max(1, Math.round((FUSION_LONG_SIDE * h) / w)) };
  return { W: max(1, Math.round((FUSION_LONG_SIDE * w) / h)), H: FUSION_LONG_SIDE };
}

/** Draw `img` to cover a W×H context (centre crop of whatever does not fit). */
export function paintCover(c, img, W, H) {
  const iw = img.naturalWidth || img.width;
  const ih = img.naturalHeight || img.height;
  if (!iw || !ih) return;
  const scale = max(W / iw, H / ih);
  const sw = W / scale, sh = H / scale;
  c.imageSmoothingQuality = "high";
  c.drawImage(img, (iw - sw) / 2, (ih - sh) / 2, sw, sh, 0, 0, W, H);
}

/**
 * @param {number} W buffer width
 * @param {number} H buffer height
 * @param {(w: number, h: number) => HTMLCanvasElement} [makeCanvas]
 * @returns {(c: CanvasRenderingContext2D, reveal: number, img: HTMLImageElement|null, time: number, dark: boolean) => boolean}
 *   draws one frame; `reveal` < 0 while waiting, else seconds into the
 *   reveal. Returns true once the frame IS the picture.
 */
export function createFusion(W, H, makeCanvas) {
  const make =
    makeCanvas ||
    ((w, h) => {
      const c = document.createElement("canvas");
      c.width = w;
      c.height = h;
      return c;
    });
  const L = max(W, H);
  const k = L / FUSION_LONG_SIDE; // dot sizes were tuned for 768
  const F = 56;
  const FW = W >= H ? F : max(8, Math.round((F * W) / H));
  const FH = H >= W ? F : max(8, Math.round((F * H) / W));
  const haze = make(FW, FH), sharp = make(W, H), work = make(W, H), dots = make(W, H), mix = make(W, H);
  const hc = haze.getContext("2d"), fc = sharp.getContext("2d"), w = work.getContext("2d");
  const dc = dots.getContext("2d"), mc = mix.getContext("2d");
  const field = hc.createImageData(FW, FH);
  const tinted = [make(W, H), make(W, H), make(W, H)];
  const RGB = ["#ff3b30", "#34e04a", "#3048ff"];
  const INK = ["#2ad4f0", "#f050c0", "#f2d030"];
  let loaded = null;
  let loadedDark = true;
  let dark = true;

  const light = (u, v, t) => {
    const bu = u + 0.12 * sin(v * 3.4 + t * 0.5), bv = v + 0.12 * sin(u * 2.9 - t * 0.42);
    const fold = 0.5 + 0.34 * sin((bu * 0.75 + bv) * 4.6 - t * 0.8) + 0.26 * sin((bu - bv * 0.6) * 5.3 + t * 0.55);
    const rim = Math.exp(-(((u - 0.96 + 0.035 * sin(v * 4 + t * 0.7)) / 0.06) ** 2)) * (0.55 + 0.45 * sin(v * 3.2 - t * 0.9));
    const edge = smooth(u / 0.07) * smooth((1 - u) / 0.025) * smooth(v / 0.07) * smooth((1 - v) / 0.04);
    return clamp((smooth((fold - 0.12) / 0.78) + rim * 0.7) * edge);
  };

  const N = 48;
  const gap = L / N;
  const PASTEL_DARK = [[255, 176, 200], [255, 206, 168], [166, 232, 210], [170, 198, 255]];
  const PASTEL_LIGHT = [[226, 120, 160], [238, 156, 108], [86, 184, 156], [110, 144, 228]];
  const dotRadius = (wave) => (1.7 + wave * 2.7) * k;

  const paintBeads = (c, ch, t, tint, gain) => {
    const n = Math.ceil(N * 0.74), split = gap * 0.15;
    const rot = -0.34 + (ch - 1) * 0.004 + 0.025 * sin(t * 0.23);
    const cs = Math.cos(rot), sn = sin(rot);
    for (let j = -n; j <= n; j++)
      for (let i = -n; i <= n; i++) {
        let x = W / 2 + (i * cs - j * sn) * gap, y = H / 2 + (i * sn + j * cs) * gap;
        x += sin((y / H) * 4.2 + t * 0.5) * gap;
        y += sin((x / W) * 3.6 - t * 0.4) * gap;
        if (x < -gap || y < -gap || x > W + gap || y > H + gap) continue;
        const u = clamp(x / W), v = clamp(y / H), lit = light(u, v, t);
        const w8 = waveAt(u, v, t);
        const floor = dark ? 0.07 : 0.2;
        const alpha = min(1, (floor + (1 - floor) * smooth(lit * 1.25)) * gain);
        if (tint) {
          const q = clamp(u * 0.6 + v * 0.4 + 0.14 * sin(t * 0.3 + v * 3)) * 2.999;
          const P = dark ? PASTEL_DARK : PASTEL_LIGHT;
          const a = P[Math.floor(q)], b = P[Math.floor(q) + 1], f = q - Math.floor(q);
          const val = Math.round(a[ch] + (b[ch] - a[ch]) * f);
          const o = dark ? 0 : 255;
          c.fillStyle = `rgb(${ch === 0 ? val : o},${ch === 1 ? val : o},${ch === 2 ? val : o})`;
        }
        c.globalAlpha = alpha;
        c.beginPath();
        c.arc(x + (ch - 1) * split, y + (ch === 1 ? -1 : 0.6) * split, dotRadius(w8) * (0.9 + 0.3 * lit), 0, PI * 2);
        c.fill();
      }
    c.globalAlpha = 1;
  };

  const wipe = (p) => {
    const f = H * 0.55, edge = p * (H + f);
    const g = w.createLinearGradient(0, edge - f, 0, edge);
    g.addColorStop(0, "#000");
    g.addColorStop(0.5, "rgba(0,0,0,.6)");
    g.addColorStop(1, "transparent");
    return g;
  };

  return function draw(c, reveal, img, time, isDark) {
    dark = isDark;
    const blend = dark ? "lighter" : "multiply";
    for (let y = 0; y < FH; y++)
      for (let x = 0; x < FW; x++) {
        const lit = light(x / FW, y / FH, time), at = (y * FW + x) * 4;
        const g = dark ? 18 + lit * lit * 78 : 248 - lit * lit * 26;
        field.data[at] = g;
        field.data[at + 1] = g;
        field.data[at + 2] = g + 3;
        field.data[at + 3] = 255;
      }
    hc.putImageData(field, 0, 0);
    c.imageSmoothingQuality = "high";
    c.drawImage(haze, 0, 0, W, H);
    c.save();
    c.globalCompositeOperation = blend;
    (dark ? RGB : INK).forEach((color, ch) => {
      c.fillStyle = color;
      paintBeads(c, ch, time, true, 1);
    });
    c.restore();
    if (!img || reveal < 0) return false;

    if (loaded !== img || loadedDark !== dark) {
      loaded = img;
      loadedDark = dark;
      fc.clearRect(0, 0, W, H);
      paintCover(fc, img, W, H);
      tinted.forEach((cv, ch) => {
        const x = cv.getContext("2d");
        x.globalCompositeOperation = "source-over";
        x.clearRect(0, 0, W, H);
        x.drawImage(sharp, 0, 0);
        x.globalCompositeOperation = dark ? "multiply" : "screen";
        x.fillStyle = (dark ? ["#f00", "#0f0", "#00f"] : ["#0ff", "#f0f", "#ff0"])[ch];
        x.fillRect(0, 0, W, H);
        x.globalCompositeOperation = "source-over";
      });
    }
    const a = smooth(reveal / 1.8), b = smooth((reveal - 1.45) / (FUSION_REVEAL_S - 1.45));
    mc.globalCompositeOperation = "source-over";
    mc.fillStyle = dark ? "#111" : "#f8f8f8";
    mc.fillRect(0, 0, W, H);
    tinted.forEach((cv) => {
      const ch = tinted.indexOf(cv);
      dc.globalCompositeOperation = "source-over";
      dc.clearRect(0, 0, W, H);
      dc.fillStyle = "#fff";
      paintBeads(dc, ch, time, false, 2.3);
      dc.globalCompositeOperation = "source-in";
      dc.drawImage(cv, 0, 0);
      dc.globalCompositeOperation = "source-over";
      mc.globalCompositeOperation = blend;
      mc.drawImage(dots, 0, 0);
    });
    w.globalCompositeOperation = "source-over";
    w.clearRect(0, 0, W, H);
    w.fillStyle = wipe(a);
    w.fillRect(0, 0, W, H);
    w.globalCompositeOperation = "source-in";
    w.drawImage(mix, 0, 0);
    c.drawImage(work, 0, 0);
    if (b > 0) {
      w.globalCompositeOperation = "source-over";
      w.clearRect(0, 0, W, H);
      w.fillStyle = wipe(b);
      w.fillRect(0, 0, W, H);
      w.globalCompositeOperation = "source-in";
      w.drawImage(sharp, 0, 0);
      c.drawImage(work, 0, 0);
    }
    return reveal >= FUSION_REVEAL_S;
  };
}
