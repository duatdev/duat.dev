// Keeps account of the machine's page: which dots are right, wrong or missing, which pieces of stone that has loosened, and what falls when.
// The caller hands over whole pages as often as it likes; only the differences matter here.
import { QUAD, cover } from './gl.js';

const BARE = 0, RAW = 1, HOLE = 2, BLUE = 3;             // now | wanted << 1
const TEXEL = [[0, 0, 0, 0], [255, 0, 255, 0], [0, 255, 0, 0], [255, 0, 0, 0]];
const wrong = c => c === RAW || c === HOLE;

export const SOURCES = {
  // Every dot eases towards what it should show. Dots that keep flipping make this slower, so a frantic machine shimmers instead of flashing.
  dots: [QUAD, `out vec4 o; uniform sampler2D sWant, sLast; uniform float uEase, uCool, uHeat;
    void main(){ ivec2 c = ivec2(gl_FragCoord.xy); vec4 want = texelFetch(sWant, c, 0), last = texelFetch(sLast, c, 0); vec3 n = mix(last.rgb, want.rgb, uEase); if (want.r < .5) n.b = last.r > .02 ? last.b : 0.;
      n = mix(n, want.rgb, step(abs(n - want.rgb), vec3(.004))); o = vec4(n, max(last.a*uCool, uHeat*max(0., want.r - last.r))); }`],
  // The outlines of the fallen pieces, fine enough to stay smooth close up. r: how far from open, b: distance to the next piece, a: how cracked.
  mask: [QUAD, `out vec4 o; uniform sampler2D sShapes, sCells; void main(){ vec4 s = texelFetch(sShapes, ivec2(gl_FragCoord.xy), 0); int k = int(s.r*255. + .5) + int(s.g*255. + .5)*256;
      vec4 c = texelFetch(sCells, ivec2(k & 63, k >> 6), 0); float d = .03 + min(s.b*2., 1.9); o = vec4(.5 + (c.r > .5 ? d : -d)*.25, 0., s.b, c.g); }`],
};

export class Page {
  // q: from the quarry. GW x GH: the window in whole dots; the machine's page is w x h of them, from (ox, oy).
  constructor(gl, P, bin, q, { GW, GH, w, h, ox, oy, floor }, rubble, still) {
    Object.assign(this, { gl, P, q, GW, GH, w, h, ox, oy, floor, rubble, still });
    const n = w * h; this.code = new Uint8Array(n); this.shown = new Uint8Array(n); this.right = new Float32Array(n).fill(-9); this.last = new Float32Array(n).fill(-9); this.due = new Float32Array(n); this.texels = new Uint8Array(GW * GH * 4);
    this.cell = new Uint16Array(n); for (let i = 0; i < n; i++) { const x = i % w + ox, y = (i / w | 0) + oy; this.cell[i] = x >= 0 && y >= 0 && x < GW && y < GH ? q.cellOf[y * GW + x] : 65535; }
    this.want = bin.texture(GW, GH, { nearest: true, data: this.texels });
    this.pair = [0, 1].map(() => bin.target(bin.texture(GW, GH, { format: 'RGBA16F', levels: 6 }))); for (const t of this.pair) { t.begin(); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); t.tex.mips(); }
    const c = q.count, rows = Math.ceil(c / 64); this.bad = new Int32Array(c); this.open = new Uint8Array(c); this.falls = new Map(); this.returns = new Map(); this.crack = new Float32Array(c); this.cracked = new Float32Array(c);
    this.cellT = bin.texture(64, rows, { nearest: true }); this.cellTexels = new Uint8Array(64 * rows * 4); this.mask = bin.target(bin.texture(GW * q.fine, GH * q.fine));
    this.waiting = []; this.touched = new Set(); this.quiet = this.mending = false; this.lo = GH; this.hi = -1; this.cellsMoving = this.dotsMoving = true; this.flips = this.holes = this.opened = this.calm = 0; this.snap = true;
  }
  get dots() { return this.pair[0].tex; }
  get wounded() { return this.holes > 0 || this.falls.size > 0 || this.opened > 0; }

  // Is the stone whole in front of (x, y)?
  closedAt(x, y) {
    const gx = x | 0, gy = y | 0; if (gx < 0 || gy < 0 || gx >= this.GW || gy >= this.GH) return true;
    const px = gx - this.ox, py = gy - this.oy, on = px >= 0 && py >= 0 && px < this.w && py < this.h ? this.shown[py * this.w + px] : BARE;
    return on !== HOLE && !(on === BARE && this.open[this.q.cellOf[gy * this.GW + gx]]);
  }
  show(i, c) {
    if (this.shown[i] === c) return;
    this.holes += (c === HOLE) - (this.shown[i] === HOLE); this.shown[i] = c;
    const x = i % this.w + this.ox, y = (i / this.w | 0) + this.oy; if (x < 0 || y < 0 || x >= this.GW || y >= this.GH) return;
    this.texels.set(TEXEL[c], (y * this.GW + x) * 4); if (y < this.lo) this.lo = y; if (y > this.hi) this.hi = y; this.dotsMoving = true;
  }

  page(now, ref, t) {
    const { code, cell, bad } = this;
    for (let i = 0; i < code.length; i++) {
      const c = now[i] | ref[i] << 1; if (c === code[i]) continue;
      const was = code[i], k = cell[i], worse = wrong(c) - wrong(was); code[i] = c;
      if (k !== 65535 && worse) { bad[k] += worse; this.touched.add(k); }
      if (t - this.last[i] < .5) this.flips += 1; this.last[i] = t;
      this.change(i, was, c, t);
    }
    if (this.touched.size) this.weigh(t);
  }
  change(i, was, c, t) {
    this.due[i] = 0;
    const whole = was === BLUE && t - this.right[i] > 1; if (c === BLUE) this.right[i] = t;
    if (this.quiet) return this.show(i, c === HOLE && this.shown[i] !== HOLE ? BARE : c);
    if (this.mending && this.shown[i] === HOLE && !wrong(c)) return this.recall(i, t);
    if (c === HOLE && was === BLUE && !this.mending && (whole || !this.rubble.plugs.owns(i))) this.rubble.plug(i, i % this.w + this.ox + .5, (i / this.w | 0) + this.oy + .5, t);
    this.show(i, c);
  }
  // A dot has come right: its plug flies back, and the hole closes when it lands.
  recall(i, t) {
    const at = this.rubble.plugs.owns(i) ? this.rubble.plugHome(i, t) : t;
    if (at <= t) return this.show(i, this.code[i]);
    if (!this.due[i]) this.waiting.push(i); this.due[i] = at;
  }

  // Enough wrong dots in one piece of stone and it lets go; the blow cracks its neighbours, and theirs less.
  weigh(t) {
    const { q, bad, crack } = this;
    for (const k of this.touched) {
      if (this.mending || this.quiet) { if (this.mending && !bad[k]) this.closeCell(k, t); continue; }
      const share = bad[k] / Math.max(1, q.area[k]); if (bad[k] > 0 && !this.open[k]) crack[k] = Math.max(crack[k], Math.min(1, .18 + share * 2.4));
      const need = Math.max(4, q.area[k] * .19), middle = (q.box[k * 4 + 1] + q.box[k * 4 + 3]) / 2;
      if (bad[k] >= need && !this.open[k] && !this.falls.has(k) && middle < this.floor - 1) this.falls.set(k, this.still ? t : t + .10 + q.random() * .38);
    }
    this.touched.clear(); this.cellsMoving = true;
  }
  fall(k, t) {
    const { q, crack } = this; this.open[k] = 1; this.opened++; crack[k] = 1; this.returns.delete(k);
    this.rubble.slab(k, q.box.subarray(k * 4, k * 4 + 4), q.area[k], t);
    let ring = [[k, 1]]; for (let far = 0; far < 3; far++) { const next = []; for (const [c, p] of ring) for (const n of q.near[c]) { const z = (n * 73 + c * 31) % 100 / 100; if (far && z > .6) continue; const v = p * (.22 + z * .48); if (v > crack[n] + .02 && !this.open[n]) { crack[n] = v; next.push([n, v]); } } ring = next; }
  }
  closeCell(k, t) { this.falls.delete(k); if (this.open[k]) { if (!this.returns.has(k)) this.returns.set(k, this.rubble.slabHome(k, t)); } else this.crack[k] = 0; }

  setQuiet(on, t) {
    if (on === this.quiet) return; this.quiet = on; if (on) return;
    for (let i = 0; i < this.code.length; i++) if (this.shown[i] !== this.code[i] && !this.due[i]) this.change(i, this.shown[i], this.code[i], t);
    for (let k = 0; k < this.q.count; k++) if (this.bad[k]) this.touched.add(k);
    this.weigh(t);
  }
  // From here on, whatever comes right is put back. What already came right while the rubble lay there goes first.
  mend(t) {
    if (this.mending) return; this.mending = true; const r = this.q.random;
    for (let i = 0; i < this.code.length; i++) if (!wrong(this.code[i])) { if (this.shown[i] === HOLE) this.recall(i, t); else if (this.rubble.plugs.owns(i)) this.rubble.plugHome(i, t + r() * .3); }
    for (let k = 0; k < this.q.count; k++) if (!this.bad[k]) this.closeCell(k, t);
    this.cellsMoving = true;
  }
  hurt() { this.mending = false; }
  clear() {
    this.rubble.clear(); this.open.fill(0); this.opened = 0; this.crack.fill(0); this.cracked.fill(0); this.falls.clear(); this.returns.clear(); this.waiting = []; this.due.fill(0); this.mending = false; this.snap = this.cellsMoving = true;
    for (let i = 0; i < this.code.length; i++) this.show(i, this.code[i] === HOLE ? BARE : this.code[i]);
  }
  // The same damage on a slab that has just been cut to another size: nothing falls, it has fallen already.
  adopt(old, t) {
    this.page(old.code.map(c => c & 1), old.code.map(c => c >> 1), t); this.touched.clear(); const still = this.rubble.still; this.rubble.still = true;
    for (let i = 0; i < this.code.length; i++) if (old.shown[i] === HOLE) { this.show(i, HOLE); this.rubble.plug(i, i % this.w + this.ox + .5, (i / this.w | 0) + this.oy + .5, t); }
    if (old.opened) for (let k = 0; k < this.q.count; k++) if (this.bad[k] >= Math.max(4, this.q.area[k] * .19)) this.fall(k, t);
    this.rubble.still = still; this.quiet = old.quiet; this.mending = old.mending; this.snap = true;
  }

  // Moves everything on to time t and redraws the small pictures the stone is shaded from. -> true while anything is changing
  step(t, dt) {
    const { gl, P } = this;
    if (this.waiting.length) this.waiting = this.waiting.filter(i => { if (!this.due[i]) return false; if (this.due[i] > t) return true; this.due[i] = 0; this.show(i, this.code[i]); return false; });
    for (const [k, at] of this.falls) if (at <= t) { this.falls.delete(k); if (this.bad[k] >= 3 && !this.mending) this.fall(k, t); this.cellsMoving = true; }
    for (const [k, at] of this.returns) if (at <= t) { this.returns.delete(k); this.open[k] = 0; this.opened--; this.crack[k] = 0; this.cellsMoving = true; }
    if (this.mending && !this.wounded && !this.waiting.length) { this.mending = false; this.rubble.sweep(t); }

    const cells = this.cellsMoving, dots = this.dotsMoving;
    if (cells) {
      let left = 0; const k = this.snap || this.still ? 1 : 1 - Math.exp(-dt * 9);
      for (let c = 0; c < this.crack.length; c++) { const d = this.crack[c] - this.cracked[c]; this.cracked[c] += d * (d > 0 ? Math.min(1, k * 3) : k); left = Math.max(left, Math.abs(d)); this.cellTexels[c * 4] = this.open[c] * 255; this.cellTexels[c * 4 + 1] = this.cracked[c] * 255; }
      this.cellT.rows(this.cellTexels); this.mask.begin(); P.mask.use({ sShapes: this.q.shapes, sCells: this.cellT }); cover(gl); this.cellsMoving = left > .004;
    }
    this.flips *= Math.exp(-dt * 2); const storm = Math.max(0, this.flips / (this.GW * this.GH) - .03);
    if (dots) {
      if (this.hi >= this.lo) { this.want.rows(this.texels, this.lo, this.hi + 1); this.lo = this.GH; this.hi = -1; this.calm = 0; }
      const slow = (this.quiet ? .075 : this.still ? .06 : .028) + Math.min(1.2, storm * 9);
      const [a, b] = this.pair; b.begin(); P.dots.use({ sWant: this.want, sLast: a.tex, uEase: this.snap ? 1 : 1 - Math.exp(-dt / slow), uCool: Math.exp(-dt * 5), uHeat: this.quiet || this.snap || this.still ? 0 : 1 }); cover(gl);
      b.tex.mips(); this.pair = [b, a]; this.calm += dt; if (this.calm > slow * 6 + .9) this.dotsMoving = false;
    }
    this.snap = false; return cells || dots;
  }
}
