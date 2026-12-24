// Draws the chip. All 2,782 cells and every wire between them are real; only their positions are chosen here.
import { place } from './place.js';
import { evaluate, readersOf } from '../trace/nets.js';
import * as glsl from './shaders.js';

const SIDE = 64, FADE = 250, RAMP = [0.0784, 0.1373, 0.4157];
const clamp = (x, a, b) => Math.min(b, Math.max(a, x)), ease = t => t < 0.5 ? 4 * t * t * t : 1 - (2 - 2 * t) ** 3 / 2;

export class DieView {
  constructor(canvas, cpu, { labels = null } = {}) {
    Object.assign(this, { canvas, cpu, labels });
    this.onTap = null; this.onHover = null;
    const n = cpu.nets, m = cpu.cells.length;
    this.values = null; this.lit = new Float32Array(n); this.habit = new Float32Array(n);
    this.netBytes = new Uint8Array(SIDE * SIDE * 4); this.cellBytes = new Uint8Array(SIDE * SIDE * 4);
    this.wave = new Float32Array(SIDE * SIDE * 4); this.hits = new Float32Array(SIDE * SIDE * 4);
    this.broken = []; this.selected = -1; this.hovered = -1; this.mistake = null; this.harmOn = 0; this.harmGoal = 0;
    this.shake = null; this.born = new Map(); this.dim = 1; this.drawn = 0;
    this.cam = { s: 1, x: 0, y: 0 }; this.fly = null; this.last = 0; this.dirty = true; this.layerDirty = true;
    this.quietMotion = globalThis.matchMedia ? matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
    this.pointerSetup(); this.labelSetup();
    this.start();
    canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); this.lost = true; });
    canvas.addEventListener('webglcontextrestored', () => { this.lost = false; this.start(); this.upload(); this.wake(); });
    this.resize();
    document.fonts?.ready.then(() => this.resize());
  }

  // ---- Setting up ----

  start() {
    const gl = this.gl = this.canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'default' });
    if (!gl) throw new Error('This browser cannot draw the chip: WebGL2 is not available.');
    const program = (v, f) => {
      const p = gl.createProgram();
      for (const [type, src] of [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]]) { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(p, s); p[type] = s; }
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error('The chip could not be drawn: ' + (gl.getShaderInfoLog(p[gl.VERTEX_SHADER]) || gl.getShaderInfoLog(p[gl.FRAGMENT_SHADER]) || gl.getProgramInfoLog(p)));
      const at = {}; for (let i = 0, k = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i < k; i++) { const u = gl.getActiveUniform(p, i); at[u.name] = gl.getUniformLocation(p, u.name); }
      return { p, at };
    };
    this.prog = {
      wire: program(glsl.wireVert, glsl.wireFrag), cell: program(glsl.cellVert, glsl.cellFrag), mark: program(glsl.markVert, glsl.markFrag),
      flat: program(glsl.flatVert, glsl.flatFrag), layer: program(glsl.layerVert, glsl.layerFrag),
    };
    const units = { u_nets: 0, u_wave: 1, u_cells: 2, u_hits: 3, u_layer: 4 };
    for (const { p, at } of Object.values(this.prog)) { gl.useProgram(p); for (const u in units) if (at[u]) gl.uniform1i(at[u], units[u]); }
    const texture = (unit, inner, type) => { const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); gl.texStorage2D(gl.TEXTURE_2D, 1, inner, SIDE, SIDE); this.sharp(); return { t, unit, type }; };
    this.tex = { nets: texture(0, gl.RGBA8, gl.UNSIGNED_BYTE), wave: texture(1, gl.RGBA32F, gl.FLOAT), cells: texture(2, gl.RGBA8, gl.UNSIGNED_BYTE), hits: texture(3, gl.RGBA32F, gl.FLOAT) };
    const batch = (sizes, usage) => {                 // one vertex per corner, one instance per thing
      const vao = gl.createVertexArray(), buf = gl.createBuffer(), stride = sizes.reduce((s, v) => s + v, 0); gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      let o = 0; sizes.forEach((k, i) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, k, gl.FLOAT, false, stride * 4, o * 4); gl.vertexAttribDivisor(i, 1); o += k; });
      return { vao, buf, stride, usage, count: 0 };
    };
    this.batch = { wires: batch([4, 4], gl.STATIC_DRAW), cells: batch([4, 4, 2], gl.STATIC_DRAW), flats: batch([4, 4], gl.STATIC_DRAW), path: batch([4, 4], gl.DYNAMIC_DRAW), marks: batch([4, 4], gl.DYNAMIC_DRAW), none: { vao: gl.createVertexArray() } };
    this.layer = { fbo: gl.createFramebuffer(), t: null, w: 0, h: 0 };
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.disable(gl.DEPTH_TEST);
    this.layerDirty = true;
  }
  sharp() { const { gl } = this; for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v); }
  fill(b, data) { const { gl } = this; gl.bindBuffer(gl.ARRAY_BUFFER, b.buf); gl.bufferData(gl.ARRAY_BUFFER, data, b.usage); b.count = data.length / b.stride; }
  put(tex, data) { const { gl } = this; gl.activeTexture(gl.TEXTURE0 + tex.unit); gl.bindTexture(gl.TEXTURE_2D, tex.t); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, SIDE, SIDE, gl.RGBA, tex.type, data); }

  resize() {
    const { canvas } = this, w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    const dpr = Math.min(2.5, globalThis.devicePixelRatio || 1), W = Math.round(w * dpr), H = Math.round(h * dpr);
    const room = this.measure(w, h), gutter = room.gutter;
    if (this.plan && this.cssW === w && this.cssH === h && this.dpr === dpr && this.gutter === gutter) return;
    if (canvas.width !== W) canvas.width = W; if (canvas.height !== H) canvas.height = H;
    const old = this.cam.s > 1.001 && this.plan ? this.nearest(...this.worldAt(this.cssW / 2, this.cssH / 2)) : -1;
    const fresh = !this.plan || this.cssW / this.cssH !== w / h || this.gutter !== gutter;
    Object.assign(this, { cssW: w, cssH: h, dpr, gutter });
    if (fresh) { this.plan = place(this.cpu, w / h, { gutter: gutter / w, side: room.side / w, head: room.head / h, caption: [room.two / h, room.one / h] }); this.index(); }
    this.base = w / this.plan.w;
    const wide = this.plan.cells[0].w * this.base;       // a gate's width in CSS px with the whole chip in view
    this.maxScale = clamp(130 / wide, 4, 40); this.closeScale = clamp(54 / wide, 2, this.maxScale);
    this.fly = null; this.setCam(this.cam.s, this.cam.x, this.cam.y);
    if (old >= 0) { const c = this.plan.cells[old]; this.centreOn(c.x, c.y, this.cam.s); }
    this.upload(); this.wake();
  }

  // Send the geometry and all state to the graphics card.
  upload() {
    if (this.lost || !this.plan) return;
    const { plan, cpu } = this, w = plan.wires, seg = new Float32Array(w.seg.length + w.dots.length * 2);
    for (let i = 0; i < w.seg.length; i += 8) { const L = w.length[w.seg[i + 4]] || 1; for (let j = 0; j < 8; j++) seg[i + j] = w.seg[i + j]; seg[i + 5] /= L; seg[i + 6] /= L; }
    for (let i = 0, o = w.seg.length; i < w.dots.length; i += 4, o += 8) { const [x, y, n, d] = w.dots.subarray(i, i + 4), t = d / (w.length[n] || 1); seg.set([x, y, x, y, n, t, t, 3], o); }
    this.fill(this.batch.wires, seg);
    const cells = new Float32Array(cpu.cells.length * 10);
    cpu.cells.forEach((c, i) => { const p = plan.cells[i]; cells.set([p.x, p.y, p.w, p.h, i, c.type === 'ff' ? 2 : c.a === c.b ? 1 : 0, ...this.pinNets(c), c.o, 0], i * 10); });
    this.fill(this.batch.cells, cells);
    this.fill(this.batch.flats, this.rules());
    this.buildPath(); this.netsDirty = this.cellsDirty = this.waveDirty = true; this.layerDirty = true;
  }
  pinNets(c) { const x = this.plan.wires.pinX; return c.b < 0 || x[c.id * 2] <= x[c.id * 2 + 1] ? [c.a, c.b] : [c.b, c.a]; }

  // Ruled lines between the bands, a tint for every other band, and the marks where memory connects.
  rules() {
    const thin = this.dpr > 1.4 ? -0.6 : -1;
    const { plan } = this, out = [], P = [0.80, 0.84, 0.95], inset = 8 / this.base;
    const main = plan.bands.filter(b => b.block !== 'decode' && b.block !== 'branch'), side = plan.bands.filter(b => !main.includes(b)), right = plan.spine[0];
    main.forEach((b, i) => { if (i & 1) out.push(0, b.y, right, b.h, 1, 1, 1, 0.022); });
    main.forEach((b, i) => { if (i) out.push(inset, b.y, right - inset, thin, ...P, 0.45); });
    out.push(plan.spine[1], 0, thin, plan.h, ...P, 0.45);
    for (const b of side) if (b.block === 'decode') out.push(plan.spine[1], b.y, plan.w - plan.spine[1] - inset, thin, ...P, 0.45);
    for (const p of plan.pads) { const s = plan.pitch * 0.2; out.push(p.x - s, p.y - s * (p.out ? 0 : 1), s * 2, s, ...P, 0.75); }
    return new Float32Array(out);
  }

  // ---- What to show ----

  activity(values) { this.take(values, true); }
  settle(values) { this.take(values, false); }
  take(values, light) {
    const old = this.values; let changed = !old;
    if (old) for (let i = 0; i < values.length; i++) {
      const h = this.habit[i];
      if (values[i] === old[i]) { if (light) this.habit[i] = h * 0.94; continue; }
      old[i] = values[i]; changed = true;
      // A wire that changes all the time only hums. One that rarely changes flashes, so a stored word stands out from the churn.
      if (light) { this.lit[i] = Math.max(this.lit[i], 1 - 0.68 * Math.min(1, h * 2.4)); this.habit[i] = h * 0.94 + 0.06; }
    }
    if (!old) this.values = Uint8Array.from(values);
    if (!light) this.lit.fill(0);
    this.netsDirty = true; this.dirty = true; if (changed && this.detail() > 0) this.layerDirty = true;
  }
  setBroken(list) { this.broken = list.map(b => ({ ...b })); this.dirty = true; }
  setSelected(cell) { this.selected = cell ?? -1; this.dirty = true; }
  setMistake(m) {
    const was = this.mistake; this.mistake = m && { cells: [...m.cells], nets: Uint8Array.from(m.nets) };
    if (m) { this.drawn = this.calm() ? 1 : 0; } else if (was) this.drawn = 0;
    this.netsDirty = this.cellsDirty = true; this.buildPath(); this.dirty = true;
  }
  setHarm(harm) { if (harm) { this.harm = Float32Array.from(harm); this.cellsDirty = true; } this.harmGoal = harm ? 1 : 0; this.dirty = true; }
  calm() { return this.quietMotion.matches; }

  // The wires that lead from each cell of the path to the next, as one run so it can be drawn from start to end.
  buildPath() {
    if (!this.plan || this.lost) return;
    const list = this.mistake?.cells || [], { cells } = this.cpu, runs = [], out = []; let total = 0;
    for (let i = 0; i + 1 < list.length; i++) {
      const n = cells[list[i]].o, next = cells[list[i + 1]]; if (next.a !== n && next.b !== n) continue;
      const p = this.plan.wires.path(n, list[i + 1]);
      for (let j = 0; j + 3 < p.length; j += 2) { const d = Math.abs(p[j + 2] - p[j]) + Math.abs(p[j + 3] - p[j + 1]); if (d > 0) { runs.push([p[j], p[j + 1], p[j + 2], p[j + 3], n, total, total + d]); total += d; } }
    }
    for (const r of runs) out.push(r[0], r[1], r[2], r[3], r[4], r[5] / total, r[6] / total, 1);
    this.fill(this.batch.path, new Float32Array(out));
  }

  // The blow. Two waves leave the broken gate together and stop at flip-flops and at the chip's outputs. The strong one
  // takes only wires whose value turns over at this very moment if this gate's output does. The faint one takes every
  // wire the gate can reach at all.
  shock(cell, { onReach } = {}) {
    this.finishShake();
    const T = this.spread(cell, 1), now = null;
    this.shake = { cell, start: now, T: this.calm() ? 0 : T, heal: 0, onReach, end: (this.calm() ? 0 : T) + 1200 };
    this.born.set(cell, null); this.wake();
  }
  heal(cell) {
    this.finishShake(); this.spread(cell, 0);
    this.shake = { cell, start: null, T: 260, heal: 1, end: 760 }; this.born.delete(cell); this.wake();
  }
  finishShake() { const s = this.shake; if (s?.onReach) { const f = s.onReach; s.onReach = null; f(); } }

  spread(origin, all) {
    const { cpu, plan } = this, { cells, G } = cpu, readers = readersOf(cpu), { length, reach } = plan.wires, speed = plan.pitch * 11, wave = this.wave.fill(0), hits = this.hits.fill(0);
    let turned = null;
    if (this.values) {
      const v = this.values, state = Uint8Array.from({ length: cpu.F }, (_, i) => v[cells[G + i].o]); let md = 0; cpu.inputs.forEach((m, i) => { md |= v[m.n] << i; });
      const stuck = new Map(this.broken.filter(b => b.cell !== origin).map(b => [b.cell, b.value]));
      const a = evaluate(cpu, state, md, stuck), b = evaluate(cpu, state, md, stuck, cells[origin].o);
      turned = a.map((x, i) => x ^ b[i]);
    }
    const run = (allowed, power, depth) => {          // earliest arrival at every gate, nearest first
      const at = new Map([[origin, 0]]), queue = [[0, origin, 0]], nets = []; let last = 0;
      while (queue.length) {
        let bi = 0; for (let i = 1; i < queue.length; i++) if (queue[i][0] < queue[bi][0]) bi = i;
        const [t, id, hop] = queue[bi]; queue[bi] = queue[queue.length - 1]; queue.pop();
        if (t > at.get(id) || id >= G && id !== origin || hop > depth) continue;
        const n = cells[id].o; if (!allowed(n)) continue;
        const go = t + (id === origin ? 0 : 0.55); nets.push([n, go, length[n] / speed, power * (all ? Math.max(0.35, 1 - hop * 0.03) : 1)]); last = Math.max(last, go + length[n] / speed);
        for (const q of readers[n]) { const e = go + reach[q * 2 + (cells[q].a === n ? 0 : 1)] / speed; if (e < (at.get(q) ?? Infinity)) { at.set(q, e); queue.push([e, q, hop + 1]); } }
      }
      return { at, nets, last };
    };
    const strong = turned && run(n => turned[n], 1, 99), weak = all || !strong ? run(() => true, all ? 0.42 : 0.6, all ? 99 : 0) : null;
    const last = Math.max(strong?.last || 0, weak?.last || 0), T = all ? clamp(330 + 26 * last, 380, 700) : 260, f = t => T / 1000 * (t / (last || 1)) ** 0.9;
    for (const r of [weak, strong]) if (r) {
      const p = r === strong ? (all ? 1 : 0.8) : 0.42;
      for (const [n, go, d, power] of r.nets) wave.set([this.calm() ? 0 : f(go), this.calm() ? 0 : f(go + d) - f(go), r === strong ? p : power, 0], n * 4);
      for (const [id, t] of r.at) if (r !== strong || id === origin || turned[cells[id].o] || id >= G) hits.set([this.calm() ? 0 : f(t), p, 0, 0], id * 4);
    }
    this.waveDirty = true;
    return T;
  }

  // ---- Finding things and moving about ----

  index() {                                           // cells by square, for quick lookup
    const { plan } = this, q = this.square = plan.pitch * 2.5, m = this.buckets = new Map();
    plan.cells.forEach((c, i) => { const k = (c.x / q | 0) + ',' + (c.y / q | 0); if (!m.has(k)) m.set(k, []); m.get(k).push(i); });
  }
  nearest(x, y, reach = Infinity) {                   // world units
    const { square: q, plan } = this, R = Math.min(60, Math.ceil(Math.min(reach, 1e6) / q) + 1); let best = -1, bd = reach, bc = Infinity;
    for (let j = (y / q | 0) - R; j <= (y / q | 0) + R; j++) for (let i = (x / q | 0) - R; i <= (x / q | 0) + R; i++) for (const id of this.buckets.get(i + ',' + j) || []) {
      const c = plan.cells[id], dx = Math.abs(x - c.x), dy = Math.abs(y - c.y), d = Math.hypot(Math.max(0, dx - c.w / 2), Math.max(0, dy - c.h / 2)), e = Math.hypot(dx, dy);
      if (d < bd || d === bd && e < bc) { bd = d; bc = e; best = id; }
    }
    return best;
  }
  worldAt(cx, cy) { const z = this.base * this.cam.s; return [(cx - this.cam.x) / z, (cy - this.cam.y) / z]; }
  cellAt(clientX, clientY, reach = 12) {
    const r = this.canvas.getBoundingClientRect(), x = clientX - r.left, y = clientY - r.top;
    if (x < 0 || y < 0 || x > r.width || y > r.height) return -1;
    return this.nearest(...this.worldAt(x, y), reach / (this.base * this.cam.s));
  }
  pointOf(cell) { const c = this.plan.cells[cell], z = this.base * this.cam.s; return { x: c.x * z + this.cam.x, y: c.y * z + this.cam.y }; }

  setCam(s, x, y) {
    s = clamp(s, 1, this.maxScale || 40);
    this.cam = { s, x: clamp(x, this.cssW * (1 - s), 0), y: clamp(y, this.cssH * (1 - s), 0) };
    this.canvas.style.touchAction = s > 1.001 ? 'none' : 'pan-y';
    this.layerDirty = this.dirty = true; this.placeLabels();
  }
  centreOn(x, y, s) { const z = this.base * s; this.setCam(s, this.cssW / 2 - x * z, this.cssH / 2 - y * z); }
  zoomAround(f, cx, cy) { const s = clamp(this.cam.s * f, 1, this.maxScale), r = s / this.cam.s; this.fly = null; this.setCam(s, cx - (cx - this.cam.x) * r, cy - (cy - this.cam.y) * r); }

  zoomTo(cell, { scale } = {}) {
    const c = cell === null || cell === undefined || cell < 0 ? null : this.plan.cells[cell], s = c ? clamp(scale || this.closeScale, 1, this.maxScale) : 1;
    const [x1, y1] = c ? [c.x, c.y] : [this.plan.w / 2, this.plan.h / 2];
    // End where the edges allow, so the last moments of the flight do not stick.
    const hw = this.cssW / 2 / (this.base * s), hh = this.cssH / 2 / (this.base * s), to = [clamp(x1, hw, this.plan.w - hw), clamp(y1, hh, this.plan.h - hh), this.plan.w / s];
    if (this.calm()) { this.fly = null; this.centreOn(to[0], to[1], s); return; }
    const [x0, y0] = this.worldAt(this.cssW / 2, this.cssH / 2), path = arc([x0, y0, this.plan.w / this.cam.s], to);
    this.fly = { path, start: null, time: clamp(path.length * 330, 260, 1100) }; this.wake();
  }

  pointerSetup() {
    const { canvas } = this, down = new Map(); let moved = 0, pinch = null, lastTap = { t: -1e9 }, waiting = 0;
    const at = e => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    const hover = id => { if (id !== this.hovered) { this.hovered = id; this.dirty = true; canvas.style.cursor = id >= 0 ? 'pointer' : this.cam.s > 1.001 ? 'grab' : ''; this.onHover?.(id); } };
    canvas.style.touchAction = 'pan-y';
    canvas.addEventListener('pointerdown', e => {
      if (e.button > 0) return;
      down.set(e.pointerId, at(e)); this.fly = null;
      if (down.size === 1) { moved = 0; if (e.pointerType !== 'mouse') hover(this.cellAt(e.clientX, e.clientY)); } else { moved = 99; hover(-1); }
      pinch = null; try { canvas.setPointerCapture(e.pointerId); } catch { /* the pointer has already gone */ }
    });
    canvas.addEventListener('pointermove', e => {
      const p = at(e), was = down.get(e.pointerId);
      if (!was) { if (e.pointerType === 'mouse') hover(this.cellAt(e.clientX, e.clientY)); return; }
      down.set(e.pointerId, p); moved += Math.hypot(p[0] - was[0], p[1] - was[1]);
      if (down.size === 1) { if (moved > 6 && this.cam.s > 1.001) { this.setCam(this.cam.s, this.cam.x + p[0] - was[0], this.cam.y + p[1] - was[1]); canvas.style.cursor = 'grabbing'; this.wake(); } if (moved > 6) hover(-1); return; }
      const [a, b] = [...down.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]), m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      if (pinch) { this.zoomAround(d / pinch.d, m[0], m[1]); this.setCam(this.cam.s, this.cam.x + m[0] - pinch.m[0], this.cam.y + m[1] - pinch.m[1]); this.wake(); }
      pinch = { d: Math.max(d, 1), m };
    });
    const up = e => {
      if (!down.delete(e.pointerId)) return;
      pinch = null; if (e.type === 'pointercancel') { hover(-1); return; }
      if (moved > 6 || down.size) { if (e.pointerType !== 'mouse') hover(-1); return; }
      const [x, y] = at(e), cell = this.cellAt(e.clientX, e.clientY), t = e.timeStamp, twice = t - lastTap.t < 300 && Math.hypot(x - lastTap.x, y - lastTap.y) < 26;
      if (twice) { clearTimeout(waiting); lastTap = { t: -1e9 }; this.doubleTap(x, y); return; }
      lastTap = { t, x, y };
      const tap = () => { if (e.pointerType !== 'mouse') hover(-1); if (cell >= 0) this.onTap?.(cell, e); };
      // On a touch screen with the whole chip in view, wait a moment: a double tap means zoom, and must not break anything.
      if (e.pointerType !== 'mouse' && this.cam.s < 1.5) waiting = setTimeout(tap, 240); else tap();
    };
    canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);
    canvas.addEventListener('pointerleave', () => { if (!down.size) hover(-1); });
    canvas.addEventListener('wheel', e => {
      if (e.deltaY > 0 && this.cam.s <= 1.001) return;     // nothing left to zoom out of: let the page scroll
      e.preventDefault(); const [x, y] = at(e), step = e.deltaMode === 1 ? e.deltaY * 18 : e.deltaY;
      this.zoomAround(Math.exp(-clamp(step, -120, 120) * (e.ctrlKey ? 0.01 : 0.0022)), x, y); this.wake();
    }, { passive: false });
  }
  doubleTap(x, y) {
    const [wx, wy] = this.worldAt(x, y);
    if (this.cam.s > this.closeScale * 0.7) this.zoomTo(null); else this.zoomTo(this.nearest(wx, wy), { scale: this.closeScale });
  }

  // ---- Names of the bands, as real text ----

  labelSetup() {
    if (!this.labels) return;
    if (!document.getElementById('die-style')) {
      const s = document.createElement('style'); s.id = 'die-style';
      s.textContent = `.die-label{position:absolute;left:0;top:0;pointer-events:none;color:#DDE3EF;font-size:12px;line-height:1.15;letter-spacing:.005em;will-change:transform;white-space:pre;transition:opacity .15s}
.die-flat .die-label{white-space:nowrap}
.die-tick{position:absolute;left:0;top:0;pointer-events:none;color:#8FA0D6;font-size:10px;line-height:10px;width:20px;margin-left:-10px;text-align:center;font-variant-numeric:lining-nums tabular-nums}
.die-reg{text-align:right;margin:-5px 0 0 -22px}
.die-label.die-close{background:#14236Ae6;padding:3px 7px 4px;margin:-3px 0 0 -7px}
.die-small .die-label{font-size:10px}`;
      document.head.append(s);
    }
    this.names = new Map();
  }
  // Room to keep free for text, in CSS px.
  measure(w, h) {
    if (!this.labels) return { gutter: Math.round(w * 0.02), side: 0, head: 0, one: 4, two: 4 };
    const small = w < 560, flat = w > h * 1.6, box = this.labels; this.small = small;
    box.classList.toggle('die-small', small); box.classList.toggle('die-flat', flat);
    if (!this.names.size) {
      const add = (cls, text) => { const el = document.createElement('div'); el.className = cls; el.textContent = text; box.append(el); return el; };
      for (const [k, text] of Object.entries(NAMES)) this.names.set(k, add('die-label', text));
      this.ticks = [...Array.from({ length: 16 }, (_, b) => add('die-tick', b)), ...Array.from({ length: 7 }, (_, i) => add('die-tick die-reg', 'r' + (i + 1)))];
      this.ticks.forEach(t => t.setAttribute('aria-hidden', 'true'));
    }
    let gutter = 0, side = 0;
    for (const [k, el] of this.names) { const x = el.offsetWidth - (el.classList.contains('die-close') ? 14 : 0); if (k === 'decode' || k === 'branch') side = Math.max(side, x); else gutter = Math.max(gutter, x); }
    const line = small ? 11.5 : 14;
    return { gutter: Math.round(gutter + (small ? 11 : flat ? 40 : 28)), side: side + (small ? 5 : 12), head: small ? 0 : 16, one: line + 7, two: line * 2 + 7 };
  }
  placeLabels() {
    if (!this.labels || !this.plan) return;
    const { plan, small } = this, z = this.base * this.cam.s, { x: ox, y: oy, s } = this.cam, close = s > 1.02, pad = small ? 6 : 12;
    const put = (el, x, y) => { el.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`; };
    for (const b of plan.bands) {
      const el = this.names.get(b.block), side = b.block === 'decode' || b.block === 'branch';
      let x = side ? plan.spine[1] * z + ox + 5 : pad, y = b.y * z + oy + (small ? 3 : 4), show = true;
      if (close) {                                      // names stay in view while any of their band is
        const x0 = b.x * z + ox, x1 = x0 + b.w * z, y0 = b.y * z + oy, y1 = y0 + b.h * z;
        x = side ? clamp(x, 12, this.cssW - 80) : pad; y = clamp(y, 8, Math.max(8, y1 - 24)); show = x1 > 40 && x0 < this.cssW - 40 && y1 > 30 && y0 < this.cssH - 26;
      }
      el.classList.toggle('die-close', close); el.style.opacity = show ? 1 : 0; put(el, x, y);
    }
    this.ticks.forEach((el, i) => {
      el.style.opacity = small || close && z * plan.pitch > 40 ? 0 : 1;
      if (i < 16) { const c = plan.columns[i]; put(el, (c.x + c.w / 2) * z + ox, plan.top * z + oy - 18); } else put(el, plan.gutter * z + ox - 6, plan.registers[i - 16].y * z + oy);
    });
  }

  // ---- Drawing ----

  detail() { return this.plan ? clamp((this.plan.pitch * this.base * this.cam.s - 17) / 20, 0, 1) : 0; }
  wake() { this.dirty = true; }

  frame(now) {
    if (this.lost || !this.plan) return false;
    const dt = this.last ? clamp(now - this.last, 0, 100) : 16; let busy = false;
    if (this.fly) {
      const f = this.fly; f.start ??= now; const t = clamp((now - f.start) / f.time, 0, 1), [x, y, w] = f.path(ease(t));
      this.centreOn(x, y, this.plan.w / w); if (t < 1) busy = true; else this.fly = null;
    }
    const goal = this.mistake ? 0.3 : 1, s = this.shake; let dim = goal;
    if (s) {
      if (s.start === null) { s.start = now; if (!s.heal) this.born.set(s.cell, now); }
      const t = now - s.start; busy = true;
      if (!s.heal) dim = Math.min(dim, 1 - 0.55 * clamp(t / 50, 0, 1) * (1 - clamp((t - s.T) / 450, 0, 1)));
      if (t >= s.T && s.onReach) { const f = s.onReach; s.onReach = null; f(); }
      if (t > s.end && this.shake === s) { this.shake = null; this.waveDirty = true; this.wave.fill(0); this.hits.fill(0); }
    }
    this.dim = s || this.calm() ? dim : this.dim + (dim - this.dim) * (1 - Math.exp(-dt / 90)); if (Math.abs(this.dim - dim) < 0.004) this.dim = dim; else busy = true;
    if (this.mistake && this.drawn < 1) { this.drawn = Math.min(1, this.drawn + dt / 620); busy = true; }
    if (this.harmOn !== this.harmGoal) { const d = dt / 260; this.harmOn = this.calm() ? this.harmGoal : this.harmOn < this.harmGoal ? Math.min(1, this.harmOn + d) : Math.max(0, this.harmOn - d); busy = true; }
    for (const [cell, t] of this.born) if (t !== null && now - t > 1500 && !this.broken.some(b => b.cell === cell)) this.born.delete(cell);
    if (!this.lost && (this.dirty || busy || this.glowing)) this.draw(now, dt);
    this.last = now; this.dirty = false;
    return busy || this.glowing || !!this.fly || !!this.shake;
  }

  draw(now, dt) {
    const { gl, prog, batch, plan, tex } = this, W = this.canvas.width, H = this.canvas.height;
    this.sendNets(dt); if (this.cellsDirty) this.sendCells(); if (this.waveDirty) { this.put(tex.wave, this.wave); this.put(tex.hits, this.hits); this.waveDirty = false; }
    const css = this.canvas.width / this.cssW, z = this.base * this.cam.s * css, detail = this.detail(), s = this.shake, age = s && s.start !== null ? (now - s.start) / 1000 : 0;
    const pitch = plan.pitch * this.base * this.cam.s, hot = clamp(pitch * 0.25, 1.4, 4) * css, line = clamp(pitch * 0.022, 1 / css, 1.5) * css;
    const kick = s && !s.heal && !this.calm() ? 3.2 * Math.exp(-age * 15) * Math.cos(age * 70) * css : 0;
    const use = (p, shift = kick) => {
      const { at } = prog[p]; gl.useProgram(prog[p].p);
      gl.uniform4f(at.u_cam, z, this.cam.x * css, this.cam.y * css + shift, css); gl.uniform2f(at.u_res, W, H);
      if (at.u_detail) gl.uniform1f(at.u_detail, detail); if (at.u_time) gl.uniform1f(at.u_time, age); if (at.u_mode) gl.uniform1f(at.u_mode, s?.heal || 0);
      if (at.u_dim) gl.uniform1f(at.u_dim, this.dim); if (at.u_draw) gl.uniform1f(at.u_draw, this.mistake ? ease(this.drawn) : 0); if (at.u_line) gl.uniform1f(at.u_line, line); if (at.u_hot) gl.uniform1f(at.u_hot, hot); if (at.u_harm) gl.uniform1f(at.u_harm, this.harmOn);
      return at;
    };
    const go = (b, n = b.count) => { if (n) { gl.bindVertexArray(b.vao); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n); this.calls++; } };
    const wires = (pass, b = batch.wires) => { gl.uniform1i(prog.wire.at.u_pass, pass); go(b); };
    this.calls = 0; gl.viewport(0, 0, W, H);

    // The ground, the ruled lines and the quiet wires only change when the view moves, so they are kept as a picture.
    if (this.layerDirty) {
      const l = this.layer;
      if (l.w !== W || l.h !== H) { if (l.t) gl.deleteTexture(l.t); l.t = gl.createTexture(); gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D, l.t); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, W, H); this.sharp(); gl.bindFramebuffer(gl.FRAMEBUFFER, l.fbo); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, l.t, 0); l.w = W; l.h = H; }
      gl.bindFramebuffer(gl.FRAMEBUFFER, l.fbo); gl.clearColor(...RAMP, 1); gl.clear(gl.COLOR_BUFFER_BIT);
      use('flat', 0); go(batch.flats); use('wire', 0); wires(0);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null); this.layerDirty = false;
    }
    gl.useProgram(prog.layer.p); gl.uniform1f(prog.layer.at.u_dim, this.dim * (1 - 0.5 * this.harmOn)); gl.uniform2f(prog.layer.at.u_shift, 0, kick / H);
    gl.bindVertexArray(batch.none.vao); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); this.calls++;

    const picks = [this.selected, this.hovered], out = i => i >= 0 ? this.cpu.cells[i].o : -1, sel = this.selected >= 0 ? this.cpu.cells[this.selected] : null;
    const at = use('wire');
    if (this.glowing && this.dim > 0.4) wires(1);
    if (this.mistake) wires(4);
    if (picks.some(p => p >= 0)) { gl.uniform4i(at.u_pick, sel ? sel.o : -1, sel ? sel.a : -1, sel ? sel.b : -1, out(this.hovered)); wires(3); }
    if (s) wires(2);
    if (this.mistake) { wires(5, batch.path); wires(6, batch.path); }
    use('cell'); go(batch.cells);

    const marks = [], mark = (cell, kind, value = 0, t = 9) => { const c = plan.cells[cell]; marks.push(c.x, c.y, c.w, c.h, kind, value, t, this.cpu.cells[cell].type === 'ff' ? 1 : 0); };
    if (this.hovered >= 0 && this.hovered !== this.selected) mark(this.hovered, 0);
        const shown = [...this.broken]; if (s && !shown.some(b => b.cell === s.cell)) shown.push({ cell: s.cell, value: this.values ? this.values[this.cpu.cells[s.cell].o] ^ 1 : 0 });
    for (const b of shown) { const t = this.born.get(b.cell); if (!(s?.heal && b.cell !== s.cell)) mark(b.cell, 2, b.value, s && b.cell === s.cell ? age : t ? (now - t) / 1000 : 9); }
    if (this.selected >= 0) mark(this.selected, 1, shown.some(b => b.cell === this.selected) ? 1 : 0);
    if (s && !this.calm()) mark(s.cell, 3, clamp(Math.min(this.cssW, this.cssH) * 0.11, 40, 84), age);
    if (marks.length) { this.fill(batch.marks, new Float32Array(marks)); use('mark'); go(batch.marks); }
  }

  sendNets(dt) {
    if (!this.netsDirty && !this.glowing) return;
    const { lit, values, netBytes: b, mistake } = this, k = dt / FADE; let glow = false;
    for (let i = 0; i < lit.length; i++) {
      const o = i * 4; b[o] = values ? values[i] * 255 : 0; b[o + 1] = lit[i] * 255; b[o + 2] = mistake && mistake.nets[i] ? 255 : 0; b[o + 3] = 255;
      if (lit[i] > 0) { lit[i] = Math.max(0, lit[i] - k); glow = true; }
    }
    this.glowing = glow; this.netsDirty = false; this.put(this.tex.nets, b);
  }
  sendCells() {
    const { cellBytes: b, harm, mistake } = this, on = new Set(mistake?.cells);
    for (let i = 0; i < this.cpu.cells.length; i++) { const h = harm ? harm[i] : NaN; b[i * 4] = Number.isNaN(h) ? 0 : 1 + Math.round(clamp(h, 0, 1) * 254); b[i * 4 + 1] = on.has(i) ? 255 : 0; b[i * 4 + 3] = 255; }
    this.put(this.tex.cells, b); this.cellsDirty = false;
  }
}

// Names broken over two lines, to stay narrow beside their bands.
const NAMES = {
  pc: 'instruction\ncounter', ir: 'instruction', regs: 'registers', read: 'register\nreader', operand: 'input\nselector', adder: 'adder', logic: 'logic',
  shift: 'shifter', result: 'result\nselector', address: 'address', decode: 'control', branch: 'branch\ndecider',
};

// The smoothest way to fly between two views: rise, cross, descend (van Wijk and Nuij, 2003).
function arc([x0, y0, w0], [x1, y1, w1]) {
  const q = 1.25, dx = x1 - x0, dy = y1 - y0, D = Math.hypot(dx, dy); let f, S;
  if (D < 1e-3 * w1) { S = Math.log(w1 / w0) / q; f = t => [x0 + t * dx, y0 + t * dy, w0 * Math.exp(q * t * S)]; }
  else {
    const b = (w, s) => (w1 * w1 - w0 * w0 + s * q ** 4 * D * D) / (2 * w * q * q * D), r = v => Math.log(Math.sqrt(v * v + 1) - v), r0 = r(b(w0, 1)), r1 = r(b(w1, -1));
    S = (r1 - r0) / q;
    f = t => { const s = t * S, u = w0 / (q * q * D) * (Math.cosh(r0) * Math.tanh(q * s + r0) - Math.sinh(r0)); return [x0 + u * dx, y0 + u * dy, w0 * Math.cosh(r0) / Math.cosh(q * s + r0)]; };
  }
  f.length_ = Math.abs(S); const path = t => f(t); Object.defineProperty(path, 'length', { value: Math.abs(S) });
  return path;
}
