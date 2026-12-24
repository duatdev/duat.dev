// The window is a slab of white calcite with a lamp behind it, and between the two stands the real machine. Dots the machine has written
// are blue paste set into the stone. When it goes wrong they fall out, the stone cracks, and the gates show through.
// Everything outside this folder speaks in dots of the machine's page, y down from its top left corner.
import { Bin, context, cover, pause, prepare, programs } from './gl.js';
import { LEDGE } from './glsl.js';
import { SOURCES as CUT, quarry } from './quarry.js';
import { Machine, SOURCES as GATES } from './machine.js';
import { SOURCES as WALL, shade } from './wall.js';
import { SOURCES as FALLING, Rubble } from './rubble.js';
import { SOURCES as PAGE, Page } from './page.js';
import { SOURCES as LIGHTS, Lights } from './lights.js';
import { SOURCES as FINISH, finish } from './finish.js';
import { Motion } from './motion.js';
import { layout } from './layout.js';

const SCALES = [1, .82, .68, .55, .45];                  // how much of full sharpness to try, when frames come slowly

export async function createStone(canvas, { chip, view, reduced = false, seed = 1 }) {
  const began = performance.now(), gl = context(canvas), stats = { setupMs: 0, pieces: 0, frameMs: 0, scale: 1 };
  const SHADERS = { ...CUT, ...GATES, ...WALL, ...FALLING, ...PAGE, ...LIGHTS, ...FINISH };
  let P = programs(gl, SHADERS), S = null, motion = null, t = 0, epoch = 0, gone = false, cutting = 0, level = 0, alive = true, still = false, late = [], cut = null;
  const places = new Map(), kept = { gates: null, lamps: [], points: [], quiet: false, inside: null };
  P.catch(() => {});

  // ---- Cutting a slab: everything that depends on the size of the window, measured in dots
  async function slab(v) {
    const bin = new Bin(gl), W = v.W, H = v.H, GW = Math.ceil(W - .001), GH = Math.ceil(H - .001), far = Math.max(W, H) * 1.45, foot = H - v.sill;
    const floor = H / 2 + (foot - H / 2) * (far - LEDGE) / far, aspect = W / foot, key = aspect.toFixed(3);      // the ledge's height, so that its front edge is seen just at `foot`
    if (!places.has(key)) places.set(key, layout(chip, aspect));
    const [progs, at] = await Promise.all([P, places.get(key)]), q = await quarry(gl, progs, bin, GW, GH, seed);
    const machine = new Machine(bin, chip, at, W, foot); await pause();
    const rubble = new Rubble(bin, W, floor, v.w * v.h, q.count, q.random, reduced), s = { bin, v, W, H, GW, GH, far, foot, floor, q, machine, rubble };
    s.page = new Page(gl, progs, bin, q, { GW, GH, w: v.w, h: v.h, ox: v.ox, oy: v.oy, floor }, rubble, reduced); s.lights = new Lights(bin); await pause();
    const long = Math.max(GW, GH), k = 1024 / long; s.sides = { ...q.noise, uDim: [W, H], uGrid: [GW, GH], uFar: far, uSill: floor, uFine: q.fine };
    s.shade = machine.shadows(gl, progs, bin, { ...s.sides, uEye: [W / 2, H / 2, -far], uWin: [0, 0], uLamp: [0, 0, 100], uPower: 1 }, Math.round(GW * k), Math.round(GH * k)); await pause();
    s.cast = bin.target(bin.texture(GW * 2, GH * 2)); s.cast.begin(); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    s.stone = { sCast: s.cast.tex, sBody: q.body, sFace: q.face, sShapes: q.shapes, sShade: s.shade, sMask: s.page.mask.tex };
    return s;
  }
  // ---- The surfaces frames are drawn on, which depend on its size in pixels
  function screen(s, v, scale) {
    s.glass?.empty(); const bin = s.glass = new Bin(gl), dpr = Math.min(v.dpr, 2), cw = Math.max(1, Math.round(v.cssW * dpr)), ch = Math.max(1, Math.round(v.cssH * dpr)), w = Math.round(cw * scale), h = Math.round(ch * scale);
    if (canvas.width !== cw || canvas.height !== ch) { canvas.width = cw; canvas.height = ch; }
    const half = { format: 'RGBA16F' }, main = bin.texture(w, h, half), behind = dpr * scale > 1.3 ? .62 : 1;
    Object.assign(s, { v, scale, px: w / s.W, size: [w, h], canvas: [cw, ch], main: bin.target(main), rough: null, back: bin.target(bin.texture(Math.round(w * behind), Math.round(h * behind), half), { depth: true, samples: 4 }), old: null });
    s.blur = [0, 1].map(() => bin.target(bin.texture(Math.max(1, w >> 2), Math.max(1, h >> 2), half))); stats.scale = scale; still = false;
  }

  const boot = async v => { S = await slab(v); screen(S, v, SCALES[level]); motion ||= new Motion(S.W, S.H, S.foot, S.far, reduced); if (kept.gates) S.machine.set(kept.gates); S.lights.set('list', kept.lamps); S.lights.set('gates', kept.points); };
  try { await boot(view); } catch (e) { gl.getExtension('WEBGL_lose_context')?.loseContext(); throw e; }

  // A phone may take the graphics chip away at any time. The page's own account of the damage survives in memory.
  const lost = e => { e.preventDefault(); gone = true; };
  const found = async () => { prepare(gl); P = programs(gl, SHADERS); const old = S.page; await boot(S.v); S.page.adopt(old, t); ready = await P; gone = false; still = false; canvas.dispatchEvent(new Event('stoneback')); };
  canvas.addEventListener('webglcontextlost', lost); canvas.addEventListener('webglcontextrestored', found);

  // ---- One frame
  function draw(progs) {
    const { v, page, machine, rubble, lights, sides, stone } = S, m = motion, inside = m.eye[2] > -LEDGE, falling = t < rubble.busy || rubble.count > 0, open = page.wounded || m.eye[2] > -S.far * .97 && m.at.free > 0;
    const view = { ...sides, ...stone, ...shade, uEye: m.eye, uWin: m.win, uLamp: m.lamp, uPower: m.power, uDay: m.light_, uCold: m.cold, uVeil: m.veil, uMist: m.mist, sDots: page.dots, uPx: S.px * S.far / Math.max(1, -m.eye[2]), uTime: t };
    const surface = [S.size[0], S.size[1]];
    gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST);
    if (open) { const b = S.back; b.begin(); progs.air.use(view); cover(gl); machine.draw(gl, progs, { ...view, uRes: [b.tex.w, b.tex.h] }); b.settle(); }
    let to = S.main; if (falling && !inside) to = S.rough ||= S.glass.target(S.main.tex, { depth: true, samples: 4 });
    if (falling && !inside) { gl.clearColor(0, 0, 0, 0); rubble.shade(gl, progs, view, S.cast); }
    to.begin(); progs.wall.use(view, { sBack: S.back.tex }); cover(gl);
    lights.draw(gl, progs, view);
    if (falling && !inside) { gl.enable(gl.DEPTH_TEST); rubble.draw(progs, view); gl.disable(gl.DEPTH_TEST); }
    to.settle(); finish(gl, progs, S, view, { open, canvas: S.canvas, surface, fade: cut ? Math.max(0, 1 - (t - cut) / .25) : 0 });
  }
  // Frames that keep coming late mean the picture is too large for this device, unless our own script is the slow part.
  function pace(ms, busy) {
    if (busy && pace.was) late.push(ms - pace.last); pace.last = ms; pace.was = busy;
    if (late.length < 45) return; late.sort((a, b) => a - b); const middle = late[22]; late = [];
    if (middle > 21.5 && stats.frameMs < 9 && level < SCALES.length - 1) screen(S, S.v, SCALES[++level]);
  }

  const X = x => x + S.v.ox, Y = y => y + S.v.oy, stand = cell => { const p = S.machine.place; return { x: p[cell * 4], y: p[cell * 4 + 1], z: p[cell * 4 + 2] }; },
    out = p => ({ x: S.W / 2 + (p.x - S.W / 2) * (S.far + p.z) / S.far, y: S.H / 2 + (p.y - S.H / 2) * (S.far + p.z) / S.far, z: p.z });      // where it really stands: see spread() in machine.js
  const stone = {
    stats,
    page(now, ref) { S.page.page(now, ref, t); },
    quiet(on) { kept.quiet = !!on; S.page.setQuiet(!!on, t); },
    mend() { S.page.mend(t); },
    clear() { S.page.clear(); still = false; },
    lamps(list) { kept.lamps = list; S.lights.set('list', list); },
    points(list) { kept.points = list; S.lights.set('gates', list); },
    gates(values) { kept.gates = values; S.machine.set(values); },
    place(cell) { const p = stand(cell); return { x: p.x - S.v.ox, y: p.y - S.v.oy }; },
    strike(x, y, power = 1) { S.page.hurt(); motion.strike(power, t); },
    light(x, y) { motion.light(X(x), Y(y), t); },
    dead(on) { motion.dead = !!on; },
    night(k) { motion.night = Math.max(-1, Math.min(1, k)); },
    through(cell) { if (reduced) freeze(); kept.inside = cell; const p = cell === null ? null : stand(cell); return motion.go(p && out(p), !p || S.page.closedAt(p.x, p.y), t); },
    async resize(v) {
      const mine = ++cutting, o = S.v;
      if (['W', 'H', 'w', 'h', 'ox', 'oy', 'sill'].every(k => o[k] === v[k])) { late = []; screen(S, v, SCALES[level]); return; }
      const next = await slab(v); if (mine !== cutting || !alive) { next.bin.empty(); return; }
      const old = S; screen(next, v, SCALES[level]); if (old.v.w === v.w && old.v.h === v.h) next.page.adopt(old.page, t); else next.page.quiet = kept.quiet;
      S = next; if (kept.gates) S.machine.set(kept.gates); S.lights.set('list', kept.lamps); S.lights.set('gates', kept.points); motion.size(S.W, S.H, S.foot, S.far); old.glass.empty(); old.bin.empty(); still = false;
    },
    frame(ms) {
      if (gone || !alive || !ready) return false;
      const start = performance.now(); if (!epoch) epoch = ms - 1000;
      const was = t; t = Math.max(t, (ms - epoch) / 1000); const dt = Math.min(.1, t - was);
      const moves = motion.step(t, dt), changes = S.page.step(t, dt), flies = t < S.rubble.busy; S.rubble.tidy(t); S.machine.step(dt); const lights = S.lights.step(dt, S.v.ox, S.v.oy, cell => stone.place(cell));
      const busy = moves || changes || flies || lights || !!cut || S.machine.moving && S.page.wounded;
      if (cut && t - cut > .25) cut = null;
      if (busy || !reduced || !still) draw(ready); still = !busy;    // with no drifting lamp there may be nothing new to draw at all
      pace(ms, busy); stats.pieces = S.rubble.count; stats.frameMs += (performance.now() - start - stats.frameMs) * .1;
      return busy;
    },
    destroy() { alive = false; cutting++; canvas.removeEventListener('webglcontextlost', lost); canvas.removeEventListener('webglcontextrestored', found); S.glass.empty(); S.bin.empty(); for (const p of Object.values(ready)) p.remove(); gl.getExtension('WEBGL_lose_context')?.loseContext(); },
  };
  // For a cut instead of a movement: keep the picture of this moment and let it fade out over the next.
  function freeze() { S.old ||= S.glass.target(S.glass.texture(...S.size, { format: 'RGBA16F' })); S.main.copyTo(S.old); cut = t; }
  let ready = await P; stats.setupMs = Math.round(performance.now() - began);
  return stone;
}
