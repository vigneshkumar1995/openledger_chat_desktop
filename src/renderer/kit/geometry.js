/** Pure sums behind the kit: moving through a grid by sight, and fitting a picture into a window. */

/**
 * The box an arrow key goes to: the closest one on that side, counting a
 * sideways miss double. Works for grids, rows of uneven tiles and columns.
 * @param {{left,top,width,height}[]} boxes
 * @returns {number|null} null when nothing lies that way
 */
export function nextBox(boxes, from, key) {
  const across = key === "ArrowLeft" || key === "ArrowRight";
  const sign = key === "ArrowRight" || key === "ArrowDown" ? 1 : -1;
  const middle = (b) => (across ? [b.left + b.width / 2, b.top + b.height / 2] : [b.top + b.height / 2, b.left + b.width / 2]);
  const start = boxes[from];
  if (!start) return null;
  const [along, beside] = middle(start);
  const reach = (across ? start.width : start.height) / 4;
  let best = null;
  let cost = Infinity;
  boxes.forEach((box, i) => {
    const [a, b] = middle(box);
    const ahead = (a - along) * sign;
    if (i === from || ahead <= reach) return;
    const off = Math.abs(b - beside);
    /* Left and right stay on the same line of tiles; up and down may land anywhere below. */
    if (across && off > (start.height + box.height) / 2) return;
    const next = ahead + off * 2;
    if (next < cost) [best, cost] = [i, next];
  });
  return best;
}

/** How many columns of about `size` fit. */
export const columnsFor = (width, size, gap) => Math.max(1, Math.floor((width + gap) / (size + gap)));

export const ZOOM = Object.freeze({ min: 0.05, max: 8 });
export const clampZoom = (zoom) => Math.min(ZOOM.max, Math.max(ZOOM.min, zoom));
/** The zoom that shows all of a picture. Small pictures keep their size. */
export const fitZoom = (picture, stage) => (picture.width && picture.height && stage.width && stage.height ? Math.min(1, stage.width / picture.width, stage.height / picture.height) : 1);
/** The next step of the zoom buttons: round figures, as in every image viewer. */
const STOPS = [0.1, 0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4, 6, 8];
export const zoomStep = (zoom, by) => (by > 0 ? (STOPS.find((s) => s > zoom * 1.01) ?? ZOOM.max) : ([...STOPS].reverse().find((s) => s < zoom * 0.99) ?? ZOOM.min));
/** Zooms so that the point under the pointer stays under it. `at` is measured from the middle of the stage. */
export function zoomAt({ zoom, x, y }, next, at = { x: 0, y: 0 }) {
  const to = clampZoom(next);
  const k = to / zoom;
  return { zoom: to, x: at.x - (at.x - x) * k, y: at.y - (at.y - y) * k };
}
/** Keeps a panned picture from leaving the stage. */
export function keepInside({ zoom, x, y }, picture, stage) {
  const limit = (size, room) => Math.max(0, (size * zoom - room) / 2);
  const hold = (v, max) => Math.min(max, Math.max(-max, v));
  return { zoom, x: hold(x, limit(picture.width, stage.width)) || 0, y: hold(y, limit(picture.height, stage.height)) || 0 };
}

export function clock(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const s = Math.floor(seconds);
  const pad = (n) => String(n).padStart(2, "0");
  return s >= 3600 ? `${Math.floor(s / 3600)}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}` : `${Math.floor(s / 60)}:${pad(s % 60)}`;
}
