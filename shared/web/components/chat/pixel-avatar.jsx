/**
 * PixelAvatar — a deterministic pixel "blockie" avatar generated from a
 * seed string (guest id or wallet address), matching the reference's
 * pixel-art guest avatar. Same seed always yields the same avatar.
 */

"use client";

function makeRandom(seed) {
  const state = new Int32Array(4);
  for (let i = 0; i < seed.length; i++) {
    state[i % 4] = (state[i % 4] << 5) - state[i % 4] + seed.charCodeAt(i);
  }
  return function next() {
    const t = state[0] ^ (state[0] << 11);
    state[0] = state[1];
    state[1] = state[2];
    state[2] = state[3];
    state[3] = state[3] ^ (state[3] >> 19) ^ t ^ (t >> 8);
    return (state[3] >>> 0) / 4294967296;
  };
}

function createColor(rand) {
  const h = Math.floor(rand() * 360);
  const s = Math.floor(rand() * 60 + 40);
  const l = Math.floor((rand() + rand() + rand() + rand()) * 25);
  return `hsl(${h} ${s}% ${l}%)`;
}

function createGrid(rand, size) {
  const cells = [];
  const cols = Math.ceil(size / 2);
  const mirror = size - cols;
  for (let y = 0; y < size; y++) {
    const row = [];
    for (let x = 0; x < cols; x++) row[x] = Math.floor(rand() * 2.3);
    for (let x = 0; x < mirror; x++) row.push(row[mirror - 1 - x]);
    cells.push(...row);
  }
  return cells;
}

export function PixelAvatar({ seed = "ethos", size = 8, className = "" }) {
  const rand = makeRandom(seed || "ethos");
  const color = createColor(rand);
  const bgColor = createColor(rand);
  const spotColor = createColor(rand);
  const grid = createGrid(rand, size);

  return (
    <svg
      viewBox={`0 0 ${size} ${size}`}
      className={className}
      style={{ background: bgColor }}
      shapeRendering="crispEdges"
      aria-hidden="true"
    >
      {grid.map((v, i) =>
        v === 0 ? null : (
          <rect
            key={i}
            x={i % size}
            y={Math.floor(i / size)}
            width={1}
            height={1}
            fill={v === 1 ? color : spotColor}
          />
        ),
      )}
    </svg>
  );
}
