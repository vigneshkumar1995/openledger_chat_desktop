/**
 * Downloading a rendered chart as a picture.
 * ------------------------------------------------------------------
 * ⚠️ THE ON-SCREEN CHART CANNOT PRODUCE THIS FILE. We render with
 * SVGRenderer on purpose (see echart.jsx), and ECharts' own export is
 * renderer-dependent:
 *
 *     painter.getType() === 'svg' ? getSvgDataURL() : renderToCanvas(opts)…
 *
 * Under the SVG painter `getDataURL` ignores BOTH `type` and
 * `backgroundColor` and always hands back an SVG — so asking the live
 * instance for a PNG silently returns the wrong format, on a
 * transparent ground. Rasterising that SVG ourselves is no better: an
 * SVG loaded through an <img> is a separate document with no access to
 * the page's fonts, so every label would fall back to a default face.
 *
 * So the export renders the SAME option through ECharts' CANVAS painter
 * in a detached instance. The screen keeps its crisp, find-in-page SVG;
 * the file gets real pixels with real fonts. This is still ECharts'
 * export path, not a screenshot.
 *
 * The canvas renderer is imported ONLY here and ONLY on the first
 * download (~12 KB gzipped), so a reader who never exports never pays
 * for it.
 */

/** Retina-sharp without being enormous. */
const SCALE = 2;
/**
 * ⚠️ NOT the on-screen width on a phone. A chart exported at ~340px is
 * too small to read once it leaves the device, so narrow viewports
 * render wider for the file. The trade is slightly denser labels than
 * the phone showed — worth it for a picture meant to be shared.
 */
const MIN_WIDTH = 720;
/** Room above the plot for the title the widget frame draws in HTML. */
const TITLE_BAND = 44;
/** Room below it for the axis caption, when the chart has one. */
const CAPTION_BAND = 26;

/**
 * The canvas painter, plus the series types.
 *
 * ⚠️ REGISTERING CanvasRenderer IS NOT OPTIONAL, AND FORGETTING IT FAILS
 * SILENTLY. `echarts/core` ships no renderer at all, and zrender does
 * not complain when the one you asked for is missing — it takes the
 * first painter that happens to be registered:
 *
 *     if (!painterCtors[rendererType]) rendererType = keys(painterCtors)[0];
 *
 * With only SVGRenderer registered (as the screen needs), `renderer:
 * "canvas"` therefore yields an SVG painter, `getDataURL` returns an SVG
 * data URL whatever `type` says, and the export quietly becomes the
 * rasterise-an-SVG path this file exists to avoid — losing the page's
 * fonts. It still produces a plausible-looking PNG, which is what makes
 * it dangerous.
 *
 * Loading `./echart` too registers the series types, which the table
 * view may never have mounted.
 */
async function canvasEcharts() {
  const [, echarts, renderers] = await Promise.all([
    import("@/components/chat/widgets/echart"),
    import("echarts/core"),
    import("echarts/renderers"),
  ]);
  echarts.use([renderers.CanvasRenderer]);
  return echarts;
}

/** "Monthly revenue" -> "monthly-revenue" */
function slug(s) {
  return (
    String(s || "chart")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "chart"
  );
}

const dataUrlToBlob = async (url) => (await fetch(url)).blob();

/**
 * Shorten `s` until it fits `max` pixels in the context's current font.
 *
 * ⚠️ CANVAS DOES NOT CLIP TEXT, IT OVERFLOWS IT. `fillText` happily
 * draws past the edge of the bitmap, so a title at the widget's own
 * 120-character limit ran off the side of the picture and was cut
 * mid-word — with nothing in the API to signal it had happened. The
 * width has to be measured and the string trimmed before it is drawn.
 */
function ellipsise(ctx, s, max) {
  if (ctx.measureText(s).width <= max) return s;
  let lo = 0;
  let hi = s.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (ctx.measureText(`${s.slice(0, mid)}…`).width <= max) lo = mid;
    else hi = mid - 1;
  }
  return `${s.slice(0, lo).trimEnd()}…`;
}

/**
 * Hand the file to the browser.
 *
 * ⚠️ `download` IS NOT UNIVERSAL. Older iOS Safari ignores it and
 * navigates instead, which would replace the conversation with a bare
 * image and lose the thread. Where the attribute is unsupported we open
 * a new tab deliberately, so the page the user was reading survives.
 */
function save(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  if ("download" in a) {
    a.href = url;
    a.download = filename;
    a.rel = "noopener";
    document.body.appendChild(a);
    a.click();
    a.remove();
  } else {
    window.open(url, "_blank", "noopener");
  }
  // Revoked on a later turn of the loop: Safari cancels an in-flight
  // download if the object URL dies in the same tick as the click.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/**
 * Render `build(theme)` to a PNG and download it.
 *
 * @param {object} p
 * @param {(theme: object) => object} p.build  the same option fragment the
 *   screen draws, so the file cannot drift from the chart.
 * @param {object} p.theme     resolved tokens (see echarts-theme.js)
 * @param {object} p.baseOption the shared chrome the screen also merges
 * @param {string} p.title     drawn into the picture — the widget frame
 *   renders it in HTML, so ECharts has never known about it
 * @param {number} p.width     on-screen width, widened for small screens
 * @param {number} p.height
 * @param {{x: string|null, y: string|null}} [p.axes] - what the axes
 *   measure. Drawn under the plot exactly as the widget draws it, so a
 *   downloaded chart does not quietly lose the one thing that says what
 *   its numbers are.
 */
export async function downloadChartImage({ build, theme, baseOption, title, width, height, axes }) {
  const echarts = await canvasEcharts();
  const w = Math.max(Math.round(width || 0), MIN_WIDTH);
  const h = Math.round(height || 280);

  const host = document.createElement("div");
  host.style.cssText = `position:fixed;left:-10000px;top:0;width:${w}px;height:${h}px;`;
  document.body.appendChild(host);

  let instance;
  try {
    instance = echarts.init(host, null, { renderer: "canvas", width: w, height: h });
    instance.setOption({
      ...baseOption,
      ...build(theme),
      // ⚠️ WITHOUT THIS THE FILE IS BLANK. getDataURL captures whatever
      // is on the canvas AT THAT MOMENT, and with animation on that is
      // frame zero — bars at height 0, lines undrawn.
      animation: false,
    });

    const chartUrl = instance.getDataURL({ type: "png", pixelRatio: SCALE });
    const img = await new Promise((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = rej;
      i.src = chartUrl;
    });

    /* Composite: the chart sits below a title band painted in the
       theme's own surface. Done here rather than through ECharts' own
       `title` because every family lays out differently — a pie centres
       on the whole canvas and would sit under the text. */
    const caption = [
      axes?.x ? `X-axis  ${axes.x}` : null,
      axes?.y ? `Y-axis  ${axes.y}` : null,
    ]
      .filter(Boolean)
      .join("      ");
    const captionBand = caption ? CAPTION_BAND : 0;

    const canvas = document.createElement("canvas");
    canvas.width = w * SCALE;
    canvas.height = (h + TITLE_BAND + captionBand) * SCALE;
    const ctx = canvas.getContext("2d");
    ctx.scale(SCALE, SCALE);
    ctx.fillStyle = theme.sunken || theme.surface;
    ctx.fillRect(0, 0, w, h + TITLE_BAND + captionBand);
    if (title) {
      // Whatever face the app is actually set in, so the picture and the
      // page agree.
      const family = getComputedStyle(document.body).fontFamily || "system-ui, sans-serif";
      ctx.fillStyle = theme.text;
      ctx.font = `600 15px ${family}`;
      ctx.textBaseline = "middle";
      // Measured against the drawable width, not the string length: the
      // same character count is a different number of pixels in every
      // font the app might be set in.
      ctx.fillText(ellipsise(ctx, title, w - 32), 16, TITLE_BAND / 2 + 1);
    }
    ctx.drawImage(img, 0, TITLE_BAND, w, h);

    if (caption) {
      const family = getComputedStyle(document.body).fontFamily || "system-ui, sans-serif";
      ctx.fillStyle = theme.muted;
      ctx.font = `500 12px ${family}`;
      ctx.textBaseline = "middle";
      // Ellipsised like the title: canvas overflows rather than clips, so
      // a long pair of labels would otherwise run off the picture.
      ctx.fillText(
        ellipsise(ctx, caption, w - 32),
        16,
        TITLE_BAND + h + CAPTION_BAND / 2,
      );
    }

    const blob = await new Promise((res) => canvas.toBlob(res, "image/png"));
    if (!blob) throw new Error("chart export produced no image");
    save(blob, `${slug(title)}-${new Date().toISOString().slice(0, 10)}.png`);
  } finally {
    // Disposed even when the export threw, or a failed download would
    // leave a live ECharts instance and its canvas attached forever.
    instance?.dispose();
    host.remove();
  }
}
