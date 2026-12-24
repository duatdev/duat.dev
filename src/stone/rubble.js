// What falls: a plug of blue for every dot that goes missing, slabs of blank stone, and crumbs. Where and when a piece lands is settled
// the moment it breaks loose, so that its whole flight is a formula and can be run backwards to mend the wall.
import { FALL, FLIGHT, LEDGE, VIEW, NOISE, DOTS, T } from './glsl.js';

const LIGHT = `
// The face of the sill is kept clear: whatever would hang in front of it, or below its top, has fallen down behind.
uniform float uSill;
bool past(vec3 w){ return w.y > uSill + .35 || uEye.y + (w.y - uEye.y)*(-LEDGE - uEye.z)/(w.z - uEye.z) > uSill; }
// Falling things hang between the daylight in front and the glowing wall behind them.
vec3 lit(vec3 alb, vec3 n, vec3 at, float thin){ float lamp = pool(at.xy); vec3 l = normalize(vec3(uLamp.xy - at.xy, 40.)), v = normalize(uEye - at);
  float day = max(dot(n, normalize(vec3(-.50, -.62, -.60))), 0.), up = .5 - .5*n.y, back = max(dot(n, l), 0.), edge = pow(1. - max(dot(n, v), 0.), 3.);
  return alb*(uDay*(vec3(.42,.50,.62)*(.10 + .90*up*up) + vec3(1.62,1.56,1.46)*day) + FLAME*lamp*(.06 + .60*back + thin)) + FLAME*lamp*.16*edge*alb; }
`;

export const SOURCES = {
  // What hangs in the air keeps the daylight off the wall behind it: one soft spot each, further off and fainter the further out it is.
  cast: [VIEW + FLIGHT + `
    layout(location=0) in vec3 aP; uniform float uTexel; flat out float vK; void main(){ vec3 at; float a; bool on = flight(at, a, 0.); float big = abs(aFrom.w), out_ = max(0., -at.z); vec2 p = at.xy + out_*vec2(.42, .50); if (big > 2.5) p += vec2(0., 1.);
      float size = big*(big > 2.5 ? 1.5 : 1.25) + .8 + out_*.22; vK = min(.8, big*big*1.5/(size*size)); gl_PointSize = size*uTexel; gl_Position = on && at.y < uDim.y ? vec4(p/uGrid*2. - 1., 0., 1.) : vec4(2., 2., 2., 1.); }`,
  `flat in float vK; out vec4 o; void main(){ vec2 d = gl_PointCoord*2. - 1.; o = vec4(vK*(1. - smoothstep(.1, 1., dot(d, d)))); }`],
  // Plugs and crumbs share a shape with cut corners; crumbs are squashed out of true by their random number.
  bits: [VIEW + FLIGHT + `
    layout(location=0) in vec3 aP; layout(location=1) in vec3 aN; uniform float uSill; out vec3 vN, vW, vP; flat out vec2 vKind;
    void main(){ vec3 at; float a; bool on = flight(at, a, 0.); float r = aTurn.w, crumb = step(aFrom.w, 0.), big = abs(aFrom.w); vP = aP;
      vec3 k = normalize(aTurn.xyz), size = crumb > .5 ? big*vec3(1., .45 + .4*fract(r*7.), .5 + .5*fract(r*13.)) : vec3(.96, .96, 1.5);
      vec3 p = aP; if (crumb > .5) p += .22*sin(aP.zxy*vec3(5.,7.,6.) + r*40.); p = turn(p*size, k, a); vN = turn(aN/size, k, a); if (crumb < .5) at.z += .75*exp(-max(0., uTime - aFrom.z)*8.);
      vW = at + p; vKind = vec2(crumb, r); gl_Position = on ? project(vW) : vec4(2., 2., 2., 1.); }`,
  VIEW + NOISE + LIGHT + `
    in vec3 vN, vW, vP; flat in vec2 vKind; out vec4 o;
    void main(){ if (past(vW)) discard; vec3 n = normalize(vN); float grit = vn(vP.xy*4. + vKind.y*50. + vP.z*3.);
      // One end of a plug is the face of the page; the rest was hidden in the stone and carries its dust.
      vec3 blue = mix(vec3(.012,.045,.27), vec3(.020,.085,.46), grit), dust = mix(blue, vec3(.30,.36,.48), .55*smoothstep(.45, .9, grit)*step(-.45, vP.z));
      vec3 white = mix(vec3(.72,.75,.80), vec3(.93,.94,.95), grit); vec3 c = lit(mix(dust, white, vKind.x), n, vW, vKind.x*.22);
      c *= .42 + .58*smoothstep(-.2, 5., uSill - vW.y); o = vec4(c, 0.); }`],

  // A slab of stone is a box in which each pixel feels its way to the surface of the real broken shape, so it has true thickness.
  slabs: [VIEW + FLIGHT + `
    layout(location=0) in vec3 aP; layout(location=9) in vec4 aBox; layout(location=10) in float aId; uniform float uSill; out vec3 vL; flat out vec3 vO, vAt, vK; flat out vec4 vBox; flat out vec3 vMid; flat out float vA, vId;
    void main(){ vec3 at; float a; float up = aTurn.w; bool on = flight(at, a, 1.18 + .5*up); vK = normalize(aTurn.xyz); vA = a; vId = aId; vBox = aBox; vMid = vec3((aBox.xy + aBox.zw)*.5, T*.5);
      vec3 half_ = vec3((aBox.zw - aBox.xy)*.5, T*.5); at.xy += vMid.xy - aFrom.xy; at.z += T*.5*exp(-max(0., a)*2.); vL = aP*half_; vec3 w = at + turn(vL, vK, a); vAt = at;
      vO = turn(uEye - at, vK, -a); gl_Position = on ? project(w) : vec4(2., 2., 2., 1.); }`,
  VIEW + NOISE + DOTS + LIGHT + `
    in vec3 vL; flat in vec3 vO, vAt, vK; flat in vec4 vBox; flat in vec3 vMid; flat in float vA, vId; uniform float uFine; uniform sampler2D sShapes, sFace; out vec4 o;
    vec3 turn(vec3 p, vec3 k, float a){ return p*cos(a) + cross(k, p)*sin(a) + k*dot(k, p)*(1. - cos(a)); }
    // How deep inside this piece is q? Its sides are rough and its back has been torn off unevenly.
    float inside(vec3 q){ vec2 p = q.xy + vMid.xy; if (p.x < 0. || p.y < 0. || p.x >= uGrid.x || p.y >= uGrid.y) return -1.; float k = q.z/T + .5; vec4 t = texelFetch(sShapes, ivec2(p*uFine), 0);
      float mine = abs(t.r*255. + t.g*65280. - vId) < .5 ? 1. : -1., e = mine*(t.b*2. + .03) - (vn(p*1.1 + vec2(q.z*.6, -q.z*.4) + 3.)*1.0 + vn(p*3.1 + q.z)*.35)*k;
      return min(e, min(q.z + T*.5, T*(.40 - .34*vn(p*.38 + 20.)) - q.z)); }
    void main(){ vec3 d = normalize(vL - vO), q = vL; float hit = 0.;
      for (int i = 0; i < 26; i++) { float e = inside(q); if (e > 0.) { hit = 1.; break; } q += d*clamp(-e*.6, .16, .5); if (any(greaterThan(abs(q), vec3((vBox.zw - vBox.xy)*.5, T*.5) + .01))) break; }
      if (hit < .5) discard; { float b = .25, s_ = .125; for (int j = 0; j < 5; j++) { b += inside(q - d*b) > 0. ? s_ : -s_; s_ *= .5; } q -= d*b; }
      vec2 h = vec2(.42, 0.); vec3 n = -vec3(inside(q + h.xyy) - inside(q - h.xyy), inside(q + h.yxy) - inside(q - h.yxy), inside(q + h.yyx) - inside(q - h.yyx)); bool front = q.z < -T*.5 + .10;
      n = front ? vec3(0., 0., -1.) : normalize(n + (vec3(vn(q.xy*3.1), vn(q.yz*3.1 + 9.), vn(q.zx*3.1 + 5.)) - .5)*.55 + vec3(0., 0., (vn(vec2(q.z*2.2, dot(q.xy, vec2(.7)))) - .5)*.5));
      vec3 w = vAt + turn(q, vK, vA); if (past(w)) discard; vec4 f = textureLod(sFace, (q.xy + vMid.xy)/uGrid, front ? 0. : 1.);
      vec3 alb = front ? mix(vec3(.80,.83,.87), vec3(.94,.95,.96), f.r)*(1. - .35*f.g) : mix(vec3(.50,.54,.60), vec3(.95,.95,.94), vn(q.xy*1.1 + q.z)*.6 + vn(q.xy*3.7 + q.z*3.)*.4)*(.84 + .2*f.b);
      float rim = texelFetch(sShapes, ivec2((q.xy + vMid.xy)*uFine), 0).b*2., thin = .10 + .30*(1. - f.r) + .34*exp(-rim*2.2);                   // light comes through it, most where it is thin
      if (front) n = normalize(n + vec3((f.a - .5)*.5, (f.b - .5)*.10, 0.)); vec3 c = lit(alb, turn(n, vK, vA), w, thin*(1. - .6*f.g)); c *= 1. - .22*(front ? 1. - smoothstep(0., 1.6, rim) : 0.); c *= .45 + .55*smoothstep(-.4, 6., uSill - w.y); o = vec4(c, 0.); }`],
};

const chunk = () => {                                    // a cube with its corners cut, each facet lit on its own
  const P = [], N = [], b = .16, h = .5;
  const face = pts => { const [a, c, d] = pts, u = c.map((v, i) => v - a[i]), w = d.map((v, i) => v - a[i]); let n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]]; const l = Math.hypot(...n), out = n[0] * a[0] + n[1] * a[1] + n[2] * a[2] < 0 ? -1 : 1; n = n.map(v => v / l * out); for (let i = 1; i < pts.length - 1; i++) for (const p of [pts[0], pts[i], pts[i + 1]]) { P.push(...p); N.push(...n); } };
  const s = [-1, 1], at = (axis, a, u, v) => { const p = []; p[axis] = a; p[(axis + 1) % 3] = u; p[(axis + 2) % 3] = v; return p; };
  for (let x = 0; x < 3; x++) for (const a of s) face([[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => at(x, a * h, u * (h - b), v * (h - b))));
  for (let x = 0; x < 3; x++) for (const a of s) for (const c of s) face([[a * h, c * (h - b), -1], [a * (h - b), c * h, -1], [a * (h - b), c * h, 1], [a * h, c * (h - b), 1]].map(([u, v, w]) => at((x + 1) % 3, u, v, w * (h - b))));
  for (const a of s) for (const c of s) for (const d of s) face([[a * h, c * (h - b), d * (h - b)], [a * (h - b), c * h, d * (h - b)], [a * (h - b), c * (h - b), d * h]]);
  return { P: new Float32Array(P), N: new Float32Array(N), I: Uint16Array.from({ length: P.length / 3 }, (_, i) => i) };
};
const box = () => { const P = [], I = []; for (let i = 0; i < 8; i++) P.push(i & 1 ? 1 : -1, i & 2 ? 1 : -1, i & 4 ? 1 : -1); for (const [a, b, c, d] of [[0, 2, 3, 1], [4, 5, 7, 6], [0, 1, 5, 4], [2, 6, 7, 3], [0, 4, 6, 2], [1, 3, 7, 5]]) I.push(a, b, c, a, c, d); return { P: new Float32Array(P), I: new Uint16Array(I) }; };

const LANES = { 4: 4, 5: 4, 6: 4, 7: 4, 8: 1 }, NEVER = -1e6;
// A ring of pieces: the newest takes the place of the oldest. Only what changed is sent to the graphics chip.
class Ring {
  // owners: how many things (dots, or pieces of stone) can own something here. Each owner's pieces form a chain, newest first.
  constructor(bin, size, owners, shape, extra = {}) {
    this.size = size; this.lanes = { ...LANES, ...extra }; this.data = {}; this.next = this.live = this.owned = 0; this.lo = size; this.hi = -1;
    this.of = new Int32Array(size).fill(-1); this.older = new Int32Array(size).fill(-1); this.newest = new Int32Array(owners).fill(-1); this.until = new Float32Array(size); this.pile = Array(size).fill(null);
    const attrs = { 0: [shape.P, 3] }; if (shape.N) attrs[1] = [shape.N, 3];
    for (const k in this.lanes) { this.data[k] = new Float32Array(size * this.lanes[k]); attrs[k] = [this.data[k].byteLength, this.lanes[k], 1]; }
    this.mesh = bin.mesh(attrs, shape.I);
  }
  add(owner, values) {
    const i = this.next; this.next = (i + 1) % this.size; this.live = Math.max(this.live, i + 1);
    for (const k in this.lanes) this.data[k].set([].concat(values[k] ?? 0), i * this.lanes[k]);
    if (this.of[i] < 0) this.owned++; this.of[i] = owner; this.older[i] = this.newest[owner]; this.newest[owner] = i; this.pile[i] = values.pile; this.touch(i);
  }
  touch(i) { if (i < this.lo) this.lo = i; if (i > this.hi) this.hi = i; }
  // Call home everything that belonged to this owner. -> when the last of it arrives
  home(owner, t, heap, still) {
    let last = t, i = this.newest[owner]; this.newest[owner] = -1;
    for (let k = 0; i >= 0 && this.of[i] === owner && k < 99; k++, i = this.older[i]) {
      const born = this.data[4][i * 4 + 2], age = Math.min(t - born, this.data[6][i * 4 + 3] + .5), p = this.pile[i]; this.of[i] = -1; this.owned--; this.data[8][i] = t; this.touch(i);
      if (p) for (let c = p[0]; c <= p[1]; c++) heap[c] = Math.max(0, heap[c] - p[2]);
      if (still) this.data[4][i * 4 + 2] = this.until[i] = t; else last = Math.max(last, this.until[i] = t + Math.max(0, age) / 2.5);
    }
    return last;
  }
  owns(owner) { const i = this.newest[owner]; return i >= 0 && this.of[i] === owner; }
  send() {
    if (this.hi < this.lo) return;
    for (const k in this.lanes) this.mesh.put(k, this.data[k], this.lo * this.lanes[k], (this.hi - this.lo + 1) * this.lanes[k]);
    this.lo = this.size; this.hi = -1;
  }
  empty() { this.data[4].fill(NEVER); this.data[8].fill(1e-3); this.of.fill(-1); this.newest.fill(-1); this.next = this.live = this.owned = 0; this.lo = this.size; this.hi = -1; }
}

export class Rubble {
  // floor: the height at which things come to rest, W: the width of the window, both in dots
  constructor(bin, W, floor, dots, cells, random, still) {
    this.W = Math.ceil(W); this.floor = floor; this.random = random; this.still = still; this.cap = Math.min(7, floor * .042); this.heap = new Float32Array(this.W + 2);
    this.plugs = new Ring(bin, 12000, dots, chunk()); this.crumbs = new Ring(bin, 3000, cells, chunk()); this.slabs = new Ring(bin, 400, cells, box(), { 9: 4, 10: 1 }); this.busy = 0;
  }
  get rings() { return [this.plugs, this.crumbs, this.slabs]; }
  get count() { return this.plugs.live + this.crumbs.live + this.slabs.live; }

  // Works out one flight. y grows downwards, so falling is adding. vol: how much of the heap it will be.
  flight(x, y, t, size, vol, { side = 26, lift = 10, push = 22, spin = 20, flat = 0 }) {
    const r = this.random, vx = (r() - .5) * side, vy = -lift * (r() - .2), vz = -push * (.35 + r()), zr = -(flat ? 4 + r() * 3 : 1.2 + r() * (LEDGE - 3)), ang = r() * 6.283;
    const time = to => (-vy + Math.sqrt(vy * vy + 2 * FALL * Math.max(.1, to - y))) / FALL;
    let L = time(this.floor - 2), to = Math.max(1, Math.min(this.W - 1, x + vx * L)), c = to | 0, best = c;
    for (let k = -5; k <= 5; k++) if (c + k > 0 && c + k < this.W && this.heap[c + k] + Math.abs(k) * .35 < this.heap[best] + Math.abs(best - c) * .35) best = c + k;
    const high = this.heap[best], stays = high < this.cap * (.55 + .7 * r()) && y < this.floor - 3, wide = Math.max(1, Math.round(flat || size));
    const pile = stays ? [Math.max(1, best - (wide >> 1)), Math.min(this.W, best + (wide >> 1)), vol / LEDGE / wide * 1.3] : null;
    if (pile) for (let k = pile[0]; k <= pile[1]; k++) this.heap[k] += pile[2];
    const rx = stays ? best + r() : to, ry = stays ? this.floor - high - (flat ? 1.7 : size * .4) : this.floor + 9, axis = flat ? [1, (r() - .5) * .5, (r() - .5) * .6] : [Math.cos(ang), Math.sin(ang), (r() - .5) * 1.2]; L = Math.max(.08, time(ry));
    if (this.still) t = Math.min(t, 0) - 50;               // no motion wanted: it fell long ago
    this.busy = Math.max(this.busy, t + L + .6);
    return { 4: [x, y, t, size], 5: [vx, vy, vz, (r() - .5) * spin], 6: [rx, ry, stays ? zr : -.6, L], 7: [...axis, r()], 8: 0, pile };
  }
  plug(owner, x, y, t) { this.plugs.add(owner, this.flight(x, y, t, 1.1, 1.3, {})); }
  slab(owner, [x0, y0, x1, y1], area, t) {
    const r = this.random, x = (x0 + x1) / 2, y = (y0 + y1) / 2, n = 3 + area / 7 | 0;
    this.slabs.add(owner, { ...this.flight(x, y, t, Math.sqrt(area) * .9, area * T * .34, { side: 11, lift: 3, push: 15, spin: 0, flat: x1 - x0 }), 9: [x0, y0, x1, y1], 10: owner });
    for (let k = 0; k < n; k++) { const f = this.flight(x0 + (x1 - x0) * r(), y0 + (y1 - y0) * r(), t + r() * .22, .5 + r() * r() * 2.1, 1.1, { push: 24 }); f[4][3] *= -1; this.crumbs.add(owner, f); }
  }
  plugHome(dot, t) { const at = this.plugs.home(dot, t, this.heap, this.still); this.busy = Math.max(this.busy, at); return at; }
  slabHome(cell, t) { const at = Math.max(this.crumbs.home(cell, t, this.heap, this.still), this.slabs.home(cell, t, this.heap, this.still)); this.busy = Math.max(this.busy, at); return at; }
  // The wall is whole again: whatever still lies about goes too, and once the last piece is home there is nothing left to draw.
  sweep(t) { for (const r of this.rings) for (let i = 0; i < r.live; i++) if (r.of[i] >= 0) this.busy = Math.max(this.busy, r.home(r.of[i], t, this.heap, this.still)); }
  tidy(t) { if (this.count && t > this.busy && !this.rings.some(r => r.owned)) this.clear(); }
  clear() { for (const r of this.rings) r.empty(); this.heap.fill(0); this.busy = 0; }
  // The shadows, seen from the front at a few texels per dot
  shade(gl, P, view, target) {
    target.begin(); gl.clear(gl.COLOR_BUFFER_BIT); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); P.cast.use(view, { uTexel: target.tex.w / view.uGrid[0] });
    for (const r of this.rings) { r.send(); r.mesh.points(r.live); }
    gl.disable(gl.BLEND);
  }
  draw(P, view) {
    P.slabs.use(view); this.slabs.mesh.draw(this.slabs.live);
    P.bits.use(view); this.plugs.mesh.draw(this.plugs.live); this.crumbs.mesh.draw(this.crumbs.live);
  }
}
