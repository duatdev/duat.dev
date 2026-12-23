// The page the machine writes on. It shows memory exactly as the machine left it at a given tick.
// Black: ink that belongs. Red: ink that should not be there. Small red points: ink that never came.
import { PAGE } from '../sim/engine.js';

const INK = '#15171c', WRONG = '#d23c1e', PENDING = '#d9ddd8', GOLD = '#c98a00', LIVE = [38, 176, 160];
const HOT = 650, FRESH = 170;

export class Sheet {
  constructor(canvas) {
    this.canvas = canvas; this.g = canvas.getContext('2d');
    this.words = 13; this.rows = 80; this.scale = 3; this.writes = []; this.next = 0; this.fresh = [];
    this.good = new Uint16Array(0); this.page = new Uint16Array(0); this.dot = null; this.hover = null; this.broken = false; this.done = true;
  }

  // Fit `words` 16-dot words into the space there is, on whole device pixels so dots stay square.
  layout(space, words, lines) {
    const dpr = Math.min(window.devicePixelRatio || 1, 4), px = Math.max(1, Math.min(Math.floor(space * dpr / (words * 16)), Math.round(3 * dpr)));
    Object.assign(this, { words, rows: lines * 16, px, scale: px / dpr });
    const w = words * 16 * px, h = this.rows * px, c = this.canvas;
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; c.style.width = `${w / dpr}px`; c.style.height = `${h / dpr}px`; }
  }

  // logs: [healthy, damaged?] lists of (tick, address << 16 | value)
  show(logs, broken) {
    const n = this.rows * this.words, read = log => { const o = []; for (let i = 0; i < log.length; i += 2) { const a = (log[i + 1] >>> 16) - PAGE; if (a >= 0 && a < n) o.push({ t: log[i], i: a, v: log[i + 1] & 0xffff }); } return o; };
    this.good = new Uint16Array(n); for (const w of read(logs[0])) this.good[w.i] = w.v;
    this.writes = read(logs[logs.length - 1]); this.broken = broken;
    this.final = new Uint16Array(n); for (const w of this.writes) this.final[w.i] = w.v;
    this.page = new Uint16Array(n); this.next = 0; this.fresh = []; this.done = false;
  }

  // Show memory as it was after this tick. Going forward, new ink is lit; going back is redrawn from the start.
  seek(tick, now, quiet = false) {
    if (this.next && this.writes[this.next - 1].t > tick) { this.page.fill(0); this.next = 0; quiet = true; this.fresh = []; }
    while (this.next < this.writes.length && this.writes[this.next].t <= tick) {
      const { i, v } = this.writes[this.next++], added = v & ~this.page[i];
      this.page[i] = v;
      if (!quiet && added) this.fresh.push({ i, bits: added, born: now });
    }
  }

  // The first ink that should not be there and was not there before this break. That is what the new break did.
  firstWrong(before) {
    const p = new Uint16Array(this.page.length);
    for (const { t, i, v } of this.writes) {
      const bad = v & ~p[i] & ~this.good[i] & ~(before ? before[i] : 0); p[i] = v;
      if (bad) { const b = 31 - Math.clz32(bad); return { t, x: i % this.words * 16 + 15 - b, y: i / this.words | 0 }; }
    }
    return null;
  }
  count() {
    let right = 0, extra = 0, missing = 0;
    for (let i = 0; i < this.good.length; i++) { right += ones(this.good[i] & this.final[i]); extra += ones(this.final[i] & ~this.good[i]); missing += ones(this.good[i] & ~this.final[i]); }
    return { right, extra, missing, all: right + missing };
  }
  kind(x, y) { const i = y * this.words + (x >> 4), b = 15 - (x & 15), g = this.good[i] >> b & 1, f = this.final[i] >> b & 1; return g === f ? g ? 'ink' : 'blank' : f ? 'extra' : 'missing'; }

  spans(word, y, i, inset = 0) { // runs of neighbouring dots drawn as one box
    const g = this.g, s = this.px; let x = i % this.words * 16;
    for (let b = 15; b >= 0; b--, x++) if (word >> b & 1) { let n = 1; while (!inset && b > 0 && word >> (b - 1) & 1) { b--; n++; } g.rect(x * s + inset, y * s + inset, n * s - 2 * inset, s - 2 * inset); x += n - 1; }
  }
  layer(colour, pick, inset = 0) {
    const g = this.g; g.beginPath(); g.fillStyle = colour;
    for (let i = 0; i < this.page.length; i++) { const w = pick(i); if (w) this.spans(w, i / this.words | 0, i, inset); }
    g.fill();
  }

  draw(now) {
    const g = this.g, s = this.px, { page, good } = this;
    g.clearRect(0, 0, this.canvas.width, this.canvas.height);
    this.fresh = this.fresh.filter(f => now - f.born < (f.bits & ~good[f.i] ? HOT : FRESH));
    if (this.broken) this.done ? this.layer(WRONG, i => good[i] & ~page[i], Math.round(s * .31)) : this.layer(PENDING, i => good[i] & ~page[i]);
    this.layer(INK, i => page[i] & good[i]);
    if (this.broken) this.layer(WRONG, i => page[i] & ~good[i]);
    // new ink: right ink arrives as a live signal and dries; wrong ink arrives large and hot, then cools
    for (const f of this.fresh) {
      const y = f.i / this.words | 0, bad = f.bits & ~good[f.i] & page[f.i], ok = f.bits & good[f.i] & page[f.i], a = (now - f.born) / FRESH, h = (now - f.born) / HOT;
      if (ok && a < 1) { g.beginPath(); g.fillStyle = `rgba(${LIVE},${1 - a * a})`; this.spans(ok, y, f.i); g.fill(); }
      if (bad && h < 1) {
        const k = 1 - h, grow = Math.round(s * .9 * k * k * k), x0 = f.i % this.words * 16;
        g.fillStyle = `rgb(${210 + 45 * Math.min(1, k * 1.6) | 0},${60 + 92 * k * k | 0},${30 * (1 - k) | 0})`; // on white paper, hot means orange
        for (let b = 15; b >= 0; b--) if (bad >> b & 1) g.fillRect((x0 + 15 - b) * s - grow, y * s - grow, s + 2 * grow, s + 2 * grow);
      }
    }
    const mark = (d, w, pad) => { g.strokeStyle = GOLD; g.lineWidth = w; g.strokeRect(d.x * s - pad, d.y * s - pad, s + 2 * pad, s + 2 * pad); };
    if (this.hover && !(this.dot && this.hover.x === this.dot.x && this.hover.y === this.dot.y)) mark(this.hover, Math.max(1, s * .25), s * .5);
    if (this.dot) {
      const { x, y } = this.dot, w = Math.max(2, Math.round(s * .6)), a = Math.round(s * .8), ring = (pad, c) => { g.fillStyle = c; for (const [X, Y, W, H] of [[-pad, -pad, s + 2 * pad, w], [-pad, s + pad - w, s + 2 * pad, w], [-pad, -pad, w, s + 2 * pad], [s + pad - w, -pad, w, s + 2 * pad]]) g.fillRect(x * s + X, y * s + Y, W, H); };
      ring(a, '#fff'); ring(a + w, '#0b1a6e'); ring(a + 2 * w, '#fff');
    }
    return this.fresh.length > 0;
  }

  // The dot a finger or pointer means: wrong ones first, then ink, within reach.
  dotAt(clientX, clientY, reach = 9) {
    const r = this.canvas.getBoundingClientRect(), px = (clientX - r.left) / this.scale, py = (clientY - r.top) / this.scale, n = Math.ceil(reach / this.scale);
    let best = null, score = Infinity;
    for (let y = Math.max(0, Math.floor(py) - n); y <= Math.min(this.rows - 1, Math.floor(py) + n); y++) for (let x = Math.max(0, Math.floor(px) - n); x <= Math.min(this.words * 16 - 1, Math.floor(px) + n); x++) {
      const k = this.kind(x, y); if (k === 'blank') continue;
      const d = Math.hypot(x + .5 - px, y + .5 - py) * this.scale; if (d > reach + this.scale) continue;
      const v = d - (k === 'ink' ? 0 : reach * .6); if (v < score) { score = v; best = { x, y }; }
    }
    return best;
  }
  // The empty row under a line of text, where a wire can run without crossing any letters.
  gapUnder({ y }) { const r = this.canvas.getBoundingClientRect(); return { y: r.top + ((y >> 4) * 16 + 15.6) * this.scale, right: r.left + this.words * 16 * this.scale }; }
  pointOf({ x, y }) { const r = this.canvas.getBoundingClientRect(); return { x: r.left + (x + .5) * this.scale, y: r.top + (y + .5) * this.scale }; }
}
const ones = w => { let n = 0; while (w) { w &= w - 1; n++; } return n; };
