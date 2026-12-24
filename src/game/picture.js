// The gates themselves, worked out dot by dot. Each is a stone doorway with its guardian, a serpent standing on its tail.
// Shut, the serpent fills the doorway. Open, it lies coiled at the foot and the sun stands in the door.
const DOTS = (w, h) => { const g = Array.from({ length: h }, () => new Uint8Array(w)); return { w, h, g,
  on(x, y, v = 1) { x = Math.round(x); y = Math.round(y); if (x >= 0 && y >= 0 && x < w && y < h) g[y][x] = v; },
  rect(x, y, rw, rh, v = 1) { for (let j = 0; j < rh; j++) for (let i = 0; i < rw; i++) this.on(x + i, y + j, v); },
  flip(x, y, rw, rh) { for (let j = 0; j < rh; j++) for (let i = 0; i < rw; i++) if (g[y + j]?.[x + i] !== undefined) g[y + j][x + i] ^= 1; } }; };

// What tells one guardian from the next: how it sways, how thick it is, what is drawn on its back, and what is on its head.
export const SERPENTS = [
  { sway: 8.5, turns: 3.1, fat: 1, back: 'bands' }, { sway: 6, turns: 4.6, fat: .82, back: 'rings', hood: 1 }, { sway: 9.5, turns: 2.4, fat: 1.1, back: 'diamonds' },
  { sway: 7.5, turns: 5.2, fat: .75, back: 'bands', horns: 1 }, { sway: 10, turns: 2.1, fat: .9, back: 'dots' }, { sway: 3, turns: 1.4, fat: 1.35, back: 'bricks', hood: 1 },
  { sway: 9, turns: 3.8, fat: .85, back: 'rings', crown: 1 }, { sway: 7, turns: 3.1, fat: 1, back: 'scales' }, { sway: 6.5, turns: 3, fat: .72, back: 'bands', twin: 1 },
  { sway: 10.5, turns: 4.2, fat: .7, back: 'dots', tongue: 6 }, { sway: 7, turns: 2.6, fat: 1.05, back: 'eyes', hood: 1 }, { sway: 9, turns: 3.3, fat: 1, back: 'feathers', crown: 1 },
];

// A tube of changing thickness along a curve, seen from the side. Returns a test for one dot.
function serpent(D, x0, y0, wide, h, s, mirror = 1, spread = 0) {
  const cx = x0 + wide / 2 - 5 * mirror + spread, path = [], N = h * 4, m = mirror;
  for (let i = 0; i <= N; i++) { const t = i / N; path.push({ x: cx + m * Math.sin(t * Math.PI * s.turns + .5) * s.sway * (1 - t * .55), y: y0 + h - 5 - t * (h - 19), t, r: s.fat * (1.6 + 5.6 * Math.sin(Math.min(1, t * 1.15) * Math.PI * .56) ** .8 * (1 - .12 * t)) }); }
  const top = path.at(-1), hood = s.hood ? 4.2 : 0;
  if (hood) for (const p of path) if (p.t > .74) p.r += hood * Math.sin((p.t - .74) / .26 * Math.PI) ** 1.5;
  for (let i = 1; i <= 40; i++) { const a = i / 40; path.push({ x: top.x + m * Math.sin(a * 1.5) * 15, y: top.y - Math.sin(a * Math.PI * .62) * 8, r: Math.max(5, 6.1 * Math.min(1.1, s.fat)) + Math.sin(a * Math.PI) * 2.3 - a * 2.6, t: 1 + a * .12 }); }
  path.forEach((p, i) => { const a = path[Math.max(0, i - 3)], b = path[Math.min(path.length - 1, i + 3)], l = Math.hypot(b.x - a.x, b.y - a.y) || 1; p.nx = -(b.y - a.y) / l * m; p.ny = (b.x - a.x) / l * m; });
  const head = path.at(-1), len = h * 1.25, hx = head.x - 4 * m, hy = head.y - 1.6;
  const marks = { bands: (a, k) => Math.abs((a + k * 7) % 13.2 - 6.6) > 2.1, rings: a => a % 7 > 2, bricks: (a, k) => a % 6 > 1.3 && Math.abs((k * 6 + (a / 6 | 0) % 2 * 2 + 12) % 4 - 2) > .5,
    diamonds: (a, k) => Math.abs(a % 14 - 7) / 7 + Math.abs(k) * .9 > .62 || Math.abs(a % 14 - 7) / 7 + Math.abs(k) * .9 < .28, dots: (a, k) => Math.hypot(a % 9 - 4.5, k * 6) > 2.1, scales: (a, k) => (a + Math.abs(k * 5 % 4 - 2) * 1.6) % 5 > 1.3,
    eyes: (a, k) => { const d = Math.hypot(a % 17 - 8.5, k * 8); return d > 5 || (d < 3.2 && d > 0) && d < 2; }, feathers: (a, k) => (a + Math.abs(k) * 9) % 6 > 1.6 && Math.abs(k) > .1 }[s.back];
  for (let y = Math.floor(y0); y < y0 + h; y++) for (let x = x0; x < x0 + wide; x++) {
    let best = 1e9, q = null, side = 0; for (const p of path) { const dx = x - p.x, dy = y - p.y, d = Math.hypot(dx, dy) - p.r; if (d < best) { best = d; q = p; side = dx * p.nx + dy * p.ny; } }
    if (best >= 1.6) continue;
    let on = best < 0; if (best >= 0) { D.on(x, y, 0); continue; }                                 // a thin clear line keeps it apart from what is behind
    if (best < -1.2 && q.t < 1.06 && q.r > 2.4) { const along = q.t * len, k = side / q.r; on = k > .12 && s.back !== 'feathers' ? along % 4.4 >= 1.5 === false : k > -.62 ? marks(along, k) : true; }
    if ((x - hx) ** 2 + (y - hy) ** 2 < 2.4) on = Math.round(hx) === x && Math.round(hy) === y;
    if (Math.abs(y - (head.y + 1)) < .6 && (x - head.x) * m > 2 && (x - head.x) * m < 9) on = true;
    D.on(x, y, on ? 1 : 0);
  }
  const tl = 4 + (s.tongue || 0) / 2; for (let i = 4; i < 8; i++) D.on(head.x + i * m, head.y + 1); for (let i = 0; i < tl; i++) for (const v of [-1, 1]) D.on(head.x + (8 + i) * m, head.y + 1 + v * i * .8);
  if (s.horns) for (let i = 0; i < 9; i++) { D.on(hx - m * (2 - i * .45), hy - 4 - i); D.on(hx - m * (3 - i * .45), hy - 4 - i); D.on(hx - m * (7 + i * .25), hy - 3 - i); D.on(hx - m * (8 + i * .25), hy - 3 - i); }
  if (s.crown) { D.rect(hx - 6, hy - 7, 9, 2); for (let y = 0; y < 13; y++) { const w = 3.6 * Math.sin((13 - y) / 13 * Math.PI * .62) + .4; for (let x = -w; x <= w; x += .5) D.on(hx - 1.5 + x, hy - 8 - y); } }
}

export function gatePicture(n, w, h, open) { // n: which guardian. The result is one 0 or 1 per dot, w across and h down
  const D = DOTS(w, h), s = SERPENTS[n % SERPENTS.length], tall = h > 120, mid = v => w - v >> 1;
  let y = tall ? 5 : 1; const cw = w - 4;
  for (const [k, hh] of [[0, 3], [2, 1], [4, 1], [6, 2], [8, 3]]) { D.rect(mid(cw - k), y, cw - k, hh); y += hh; }          // a flared cornice
  for (let i = 5; i < cw - 11; i += 6) D.rect(mid(cw - 8) + i, y - 5, 2, 5, 0);                                              // its palm leaves
  y += 2; D.rect(mid(cw - 4), y, cw - 4, 3); y += 5; const top = y, H = h - top;
  const box = (inset, dy, v) => D.rect(mid(cw - inset), top + dy, cw - inset, H - dy, v);
  box(8, 0, 1); box(14, 3, 0); box(18, 6, 1); box(tall ? 30 : 28, 12, 0); box(34, tall ? 15 : 14, 1); box(36, tall ? 16 : 15, 0);   // jamb within jamb
  const dw = cw - 36, dx = mid(dw), dy = top + (tall ? 16 : 15), dh = h - dy;
  if (!open) {
    if (s.twin) { serpent(D, dx, dy + 3, dw, dh - 3, { ...s, sway: s.sway * .5 }, 1, -4); serpent(D, dx, dy + 14, dw, dh - 14, { ...s, sway: s.sway * .5 }, -1, 4); }
    else serpent(D, dx, dy + (tall ? 8 : 2), dw, dh - (tall ? 8 : 2), s);
  } else {
    D.rect(dx, dy, dw, dh); const cx = w / 2 - .5, r = dw * .36, cy = dy + dh * .52;                                         // night in the doorway, and the sun standing in it
    for (let j = dy; j < h; j++) for (let i = dx; i < dx + dw; i++) { const d = Math.hypot(i - cx, j - cy); if (d < r || (d > r + 1.6 && d < r + 2.7)) D.on(i, j, 0); if (d > r + 4.5 && j < cy + r) { const a = Math.atan2(j - cy, i - cx) / Math.PI * 14; if (Math.abs(a - Math.round(a)) < .16 && d < r + 11) D.on(i, j, 0); } }
    for (let k = 0; k < 4; k++) { const yy = h - 5 - k * 5; for (let i = dx + 1; i < dx + dw - 1; i++) if (yy > cy + r + 2) D.on(i, yy + Math.round(Math.sin(i * .8 + k) * 1.1), 0); }                                                   // the water it travels on
  }
  return D.g;
}
