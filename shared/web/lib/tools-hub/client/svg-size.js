const MAX_SIDE = 4096;

/**
 * The SVG with explicit pixel width/height taken from its viewBox, so an <img> of it
 * (and a canvas drawn from that) has the diagram's real size instead of a 300x150 default.
 */
export function withPixelSize(svg) {
  const box = /viewBox\s*=\s*["']\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)\s*["']/i.exec(svg);
  if (!box) return { svg, width: null, height: null };
  const fit = Math.min(1, MAX_SIDE / Math.max(Number(box[1]), Number(box[2])));
  const width = Math.max(1, Math.round(Number(box[1]) * fit));
  const height = Math.max(1, Math.round(Number(box[2]) * fit));
  const sized = svg.replace(/<svg\b([^>]*)>/i, (_m, attrs) => {
    const rest = attrs.replace(/\s(width|height)\s*=\s*("[^"]*"|'[^']*')/gi, "").replace(/max-width\s*:[^;"']*;?/gi, "");
    return `<svg${rest} width="${width}" height="${height}">`;
  });
  return { svg: sized, width, height };
}
