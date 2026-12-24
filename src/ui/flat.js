// The page drawn flat, on an ordinary canvas. It shows while the stone is being made ready, and stands in for it where there is no WebGL2.
// It answers to the same calls as the stone.
export function createFlat(canvas, { view, reduced }) {
  const g = canvas.getContext('2d'); let v = view, now = null, ref = null, old = null, since = null, lamps = [], points = [], dirty = true, isQuiet = true, isDead = false, chip = null, light = { x: 120, y: 80 };
  const size = () => { canvas.width = Math.round(v.cssW * v.dpr); canvas.height = Math.round(v.cssH * v.dpr); dirty = true; };
  size();
  const api = {
    resize(n) { v = n; now = ref = old = since = null; size(); }, page(n, r) { const t = performance.now(); if (!since || since.length !== n.length) since = new Float64Array(n.length).fill(-1e9); if (now) for (let i = 0; i < n.length; i++) if (n[i] !== now[i]) since[i] = t; old = now; now = n; ref = r; dirty = true; },
    quiet(q) { isQuiet = q; }, mend() {}, clear() { since?.fill(-1e9); dirty = true; }, lamps(l) { lamps = l; dirty = true; }, gates() {}, points(p) { points = p; dirty = true; }, strike() {}, light(x, y) { light = { x, y }; }, dead(d) { isDead = d; dirty = true; }, night() {}, through() { return Promise.resolve(); }, destroy() {}, stats: {},
    place(cell) { return chip ? chip(cell) : { x: 0, y: 0 }; }, layout(f) { chip = f; dirty = true; },
    frame() {
      if (!dirty || !now) return false; dirty = false; const k = v.dot * v.dpr, X = x => Math.round((v.ox + x) * k), Y = y => Math.round((v.oy + y) * k);
      g.fillStyle = isDead ? '#c3c4c6' : '#e4e5e4'; g.fillRect(0, 0, canvas.width, canvas.height); g.fillStyle = '#211f22'; g.fillRect(0, Math.round((v.H - v.sill) * k), canvas.width, canvas.height);
      const run = (test, fill, inset = 0) => { g.fillStyle = fill; for (let y = 0; y < v.h; y++) for (let x = 0; x < v.w;) { if (!test(y * v.w + x)) { x++; continue; } const a = x; while (x < v.w && test(y * v.w + x)) x++; g.fillRect(X(a) + inset, Y(y) + inset, X(x) - X(a) - 2 * inset, Y(y + 1) - Y(y) - 2 * inset); } };
      run(i => ref[i] && !now[i], '#fbfbf9'); run(i => now[i] && ref[i], '#1d3a8f'); run(i => now[i] && !ref[i], '#151316');
      for (const l of lamps) { const x = (v.ox + l.x) * k, y = (v.oy + l.y) * k, r = l.r * k; g.beginPath(); g.arc(x, y, r * (l.hot ? 1.2 : 1), 0, 7); g.fillStyle = l.lit ? '#fffdf2' : '#8f9196'; g.fill(); g.lineWidth = Math.max(1, k * (l.state === 'held' ? 1.1 : .5)); g.strokeStyle = l.lit ? '#1d1b1e' : '#6d6f75'; g.stroke(); if (l.lit) { g.beginPath(); g.arc(x, y, r * .45, 0, 7); g.fillStyle = '#1d1b1e'; g.fill(); } if (l.state === 'pinned') { g.beginPath(); g.moveTo(x - r, y - r); g.lineTo(x + r, y + r); g.lineWidth = k; g.strokeStyle = '#1d1b1e'; g.stroke(); } }
      for (const p of points) { const c = api.place(p.cell), x = (v.ox + c.x) * k, y = (v.oy + c.y) * k; g.beginPath(); g.arc(x, y, k * (p.hot || p.state === 'pinned' ? 2.6 : 1.3), 0, 7); g.fillStyle = p.state === 'pinned' ? '#151316' : '#fffdf2'; g.fill(); g.lineWidth = Math.max(1, k * .4); g.strokeStyle = '#151316'; g.stroke(); }
      return false;
    },
  };
  return api;
}
