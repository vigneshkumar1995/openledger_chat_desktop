/**
 * Edit masks painted over an uploaded photo.
 * Convention: an opaque PNG the same pixel size as the photo, WHITE where
 * the model should edit and BLACK where it must keep the photo (the usual
 * inpainting convention). OpenAI's edit endpoint wants the opposite form,
 * transparent pixels as the edit area, so a server leg that calls it turns
 * white into alpha 0 first.
 *
 * A stroke is {r, points: [[x, y], ...]} in the photo's own pixels.
 */

function distanceToSegmentSq(px, py, [ax, ay], [bx, by]) {
  const dx = bx - ax;
  const dy = by - ay;
  const lengthSq = dx * dx + dy * dy;
  const t = lengthSq ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lengthSq)) : 0;
  const cx = ax + t * dx - px;
  const cy = ay + t * dy - py;
  return cx * cx + cy * cy;
}

function coverSegment(covered, width, height, a, b, r) {
  const x0 = Math.max(0, Math.floor(Math.min(a[0], b[0]) - r));
  const x1 = Math.min(width - 1, Math.ceil(Math.max(a[0], b[0]) + r));
  const y0 = Math.max(0, Math.floor(Math.min(a[1], b[1]) - r));
  const y1 = Math.min(height - 1, Math.ceil(Math.max(a[1], b[1]) + r));
  const rSq = r * r;
  for (let y = y0; y <= y1; y += 1) {
    for (let x = x0; x <= x1; x += 1) {
      if (distanceToSegmentSq(x + 0.5, y + 0.5, a, b) <= rSq) covered[y * width + x] = 1;
    }
  }
}

/** RGBA pixels (width * height * 4) of the mask for these strokes. */
export function rasterizeMask(strokes, width, height) {
  const covered = new Uint8Array(width * height);
  strokes.forEach(({ r, points }) => {
    points.forEach((point, i) => coverSegment(covered, width, height, points[i - 1] ?? point, point, r));
  });
  const rgba = new Uint8ClampedArray(width * height * 4);
  covered.forEach((on, i) => {
    const v = on ? 255 : 0;
    rgba.set([v, v, v, 255], i * 4);
  });
  return rgba;
}

/** The mask as a PNG Blob (browser only). */
export function maskPngBlob(strokes, width, height) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return Promise.resolve(null);
  ctx.putImageData(new ImageData(rasterizeMask(strokes, width, height), width, height), 0, 0);
  return new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
}

/** `values` with every painted mask field replaced by its PNG File (unpainted masks dropped). */
export async function withMaskFiles(fields, values, toPng = maskPngBlob) {
  const masks = fields.filter((f) => f.type === "mask");
  const files = await Promise.all(
    masks.map(async (f) => {
      const mask = values[f.id];
      if (!mask?.strokes?.length) return [f.id, null];
      const blob = await toPng(mask.strokes, mask.width, mask.height);
      return [f.id, blob ? new File([blob], `${f.id}.png`, { type: "image/png" }) : null];
    }),
  );
  return { ...values, ...Object.fromEntries(files) };
}
