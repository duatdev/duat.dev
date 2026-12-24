// The real gates, standing behind the stone where place() puts them, joined by the real wires. Depth is true too: how far back a gate
// stands is how many gates its signal has already passed. They are drawn only where the stone is open, but always cast shadows on it.
import { TAU, VIEW, MIST, T } from './glsl.js';

const START = 19, STEP = 2.7;                            // where the first gates stand, and the way from one depth to the next
export const SHADES = [[0, 1, .95], [1, 5, .75], [5, 11, .55]];   // the depths whose shadows can still be made out, and how strong each is
export const LAMP_Z = 98;                                // the lamp burns in the middle of the machine, so that shadows move when it does
export const depthOf = d => T + START + d * STEP;

const STATE = `
uniform sampler2D sLive; vec4 live(float i){ int k = int(i); return texelFetch(sLive, ivec2(k & 63, k >> 6), 0); }       // r: how much it is on, g: how wrong it is
uniform vec2 uSlab; uniform int uFlat;                                                                               // flat: draw only the shadow of one range of depths
void shade(vec2 p, float z){ vec2 m = p/uGrid*2. - 1.; gl_Position = z < uSlab.x || z >= uSlab.y ? vec4(2., 2., 2., 1.) : vec4(m, 0., 1.); }
// A gate is moved outwards with its depth so that, from where the reader stands, it is seen exactly at its place in the layout.
vec2 spread(vec2 p, float z){ return uDim*.5 + (p - uDim*.5)*(uFar + z)/uFar; }
`;
const FINISH = `
// Blue glass when the wire is on, clear glass when it is off, black when it is not what a working machine would have.
vec3 glass(vec3 base, vec4 s){ return mix(mix(base, vec3(.007,.050,.40), s.r), vec3(.004), s.g); }
vec3 inMist(vec3 c, vec3 p){ vec3 v = p - uEye, d = normalize(v), f = behind(d); float far = max(0., distance(p, f)); return c*exp(-far*.0042) + mist(f, d, far); }
`;

export const SOURCES = {
  gates: [VIEW + STATE + `
    layout(location=0) in vec3 aP; layout(location=1) in vec3 aN; layout(location=2) in vec4 aAt; layout(location=3) in vec3 aSize;
    out vec3 vN, vW, vP; flat out vec4 vS; flat out float vFF;
    void main(){ vP = aP; vN = aN; vFF = aSize.z > 2.5 ? 1. : 0.; vS = live(aAt.w); vec3 size = aP*aSize;
      if (uFlat == 1) { shade(aAt.xy + size.xy, aAt.z); return; }
      vW = vec3(spread(aAt.xy, aAt.z), aAt.z) + size; gl_Position = project(vW); }`,
  VIEW + MIST + FINISH + `
    in vec3 vN, vW, vP; flat in vec4 vS; flat in float vFF; uniform int uFlat; out vec4 o;
    void main(){ if (uFlat == 1) { o = vec4(1.); return; }
      vec3 n = normalize(vN), v = normalize(uEye - vW), l = uLamp - vW; float r2 = dot(l, l); l = normalize(l);
      float near = uPower*(.22 + 4600./(r2 + 1500.)), lit = max(dot(n, l), 0.), wrap = dot(n, l)*.5 + .5, glance = pow(1. - max(dot(n, v), 0.), 3.);
      float sheen = pow(max(dot(n, normalize(l + v)), 0.), 60.), core = 1. - smoothstep(.0, .42, max(abs(vP.x), abs(vP.y + .02)));
      vec3 base = glass(vec3(.34,.37,.41), vS); float ring = vFF*(smoothstep(.20,.23,length(vP.xy)) - smoothstep(.30,.33,length(vP.xy)));
      // Glass takes light in at the back and gives it out at the front, most of all through the thin edges.
      float through_ = pow(max(dot(-l, v), 0.), 2.)*(1. - vS.g);
      vec3 day = uDay*vec3(.55,.62,.72)*max(0., dot(n, vec3(-.35,-.45,-.82)))*exp(-max(0., vW.z)*.012); vec3 c = base*(near*(lit*.9 + wrap*.22) + .04 + day) + base*FLAME*near*through_*(.75 + .8*core) + FLAME*near*(sheen*1.1 + glance*.16);
      c += vS.r*(1. - vS.g)*vec3(.006,.036,.26)*(.10 + 1.1*core*core); c *= 1. - .55*ring;
      // The front bends the lamp into a soft streak, and in the middle sits a lens that says what the gate is saying.
      c += FLAME*near*.30*pow(max(dot(reflect(-v, n), l), 0.), 7.); float face = step(vP.z, -.45), lens = face*(1. - smoothstep(.13, .16, length(vP.xy + vec2(0., .12)))), seat = face*(1. - smoothstep(.17, .22, length(vP.xy + vec2(0., .12))));
      c = mix(c, mix(vec3(.012,.014,.018), vec3(.30,.62,1.5), vS.r)*(1. - vS.g), max(lens, 0.)); c *= 1. - .6*(seat - lens); c = mix(c, base*near*.16, .25*step(.9, n.y));
      o = vec4(inMist(c, vW), 1.); }`],
  wires: [VIEW + STATE + `
    layout(location=0) in vec2 aQ; layout(location=1) in vec4 aA; layout(location=2) in vec3 aB; uniform vec2 uRes;
    out vec3 vW; out float vThin, vSide; flat out vec4 vS;
    void main(){ vSide = aQ.y; vS = live(aA.w); vec3 a = aA.xyz, b = aB;
      if (uFlat == 1) { vec2 d = normalize(b.xy - a.xy + 1e-4); shade(mix(a.xy, b.xy, aQ.x) + vec2(-d.y, d.x)*aQ.y*.20, min(a.z, b.z)); if (abs(a.z - b.z) > .1) gl_Position = vec4(2., 2., 2., 1.); return; }
      a.xy = spread(a.xy, a.z); b.xy = spread(b.xy, b.z);
      float near = uEye.z + 1.5; if (a.z < near && b.z < near) { gl_Position = vec4(2., 2., 2., 1.); return; }
      if (a.z < near) a = mix(a, b, (near - a.z)/(b.z - a.z)); if (b.z < near) b = mix(b, a, (near - b.z)/(a.z - b.z));
      vec4 A = project(a), B = project(b), P = mix(A, B, aQ.x); vec2 s = (B.xy/B.w - A.xy/A.w)*uRes, across = normalize(vec2(-s.y, s.x) + 1e-5);
      float px = .14*uFar/P.w*uRes.y/uDim.y; vThin = min(1., px/.8)*smoothstep(5., 24., P.w); px = max(px, .8);          // never thinner than a pixel: fade instead
      P.xy += across*aQ.y*px/uRes*P.w; vW = mix(a, b, aQ.x); gl_Position = P; }`,
  VIEW + MIST + FINISH + `
    in vec3 vW; in float vThin, vSide; flat in vec4 vS; uniform int uFlat; out vec4 o;
    void main(){ if (uFlat == 1) { o = vec4(.75); return; }
      vec3 l = uLamp - vW; float near = uPower*(.2 + 5200./(dot(l, l) + 1500.)), round_ = 1. - vSide*vSide;
      vec3 c = glass(vec3(.055,.060,.068), vS)*(.25 + .8*round_)*(near + .15) + FLAME*near*.10*vSide*vSide*vSide*vSide;
      vec3 far = inMist(c, vW); o = vec4(far, vThin); }`],
};

// A flat shape with a rounded front edge. Backs are left out: nobody can get behind it to look.
function solid(outline, bevel) {
  const P = [], N = [], I = [], m = outline.length, rings = [[1, .5, 0], [1, -.5 + bevel, 0], [1 - bevel * .35, -.5 + bevel * .35, 1], [1 - bevel, -.5, 2]];
  const normal = i => { const [ax, ay] = outline[(i + m - 1) % m], [bx, by] = outline[(i + 1) % m], l = Math.hypot(bx - ax, by - ay) || 1; return [(by - ay) / l, -(bx - ax) / l]; };
  for (const [k, z, lean] of rings) outline.forEach(([x, y], i) => { const [nx, ny] = normal(i), f = [1, .72, .1][lean]; P.push(x * k, y * k, z); N.push(nx * f, ny * f, -Math.sqrt(1 - f * f)); });
  for (let r = 0; r < rings.length - 1; r++) for (let i = 0; i < m; i++) { const a = r * m + i, b = r * m + (i + 1) % m; I.push(a, b, b + m, a, b + m, a + m); }
  const last = (rings.length - 1) * m, mid = P.length / 3; P.push(0, 0, -.5); N.push(0, 0, -1); for (let i = 0; i < m; i++) I.push(last + i, last + (i + 1) % m, mid);
  return { P: new Float32Array(P), N: new Float32Array(N), I: new Uint16Array(I) };
}
// The sign for NAND, flat side up: two inputs come in at the top and the bubble of the "not" hangs below.
const nand = () => { const o = [[-.5, -.5], [.5, -.5], [.5, .02]]; for (let i = 1; i < 6; i++) { const a = i / 6 * Math.PI; if (i === 3) o.push([.13, .34], [.11, .47], [-.11, .47], [-.13, .34]); else o.push([Math.cos(a) * .5, .02 + Math.sin(a) * .34]); } o.push([-.5, .02]); return o; };
const drum = () => Array.from({ length: 16 }, (_, i) => { const a = (i + .5) / 16 * TAU, c = Math.cos(a), s = Math.sin(a), k = .5 / Math.max(Math.abs(c), Math.abs(s)); const r = Math.min(k, .60); return [c * r, s * r]; });

export class Machine {
  // at: what layout() returned. The machine fills the window above the sill.
  constructor(bin, chip, at, W, H) {
    const n = this.count = chip.cells.length; this.at = at; this.W = W; this.H = H;
    const place = new Float32Array(n * 4), size = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const [x, y, w, h, d, ff] = at.subarray(i * 6, i * 6 + 6);
      place.set([x * W, y * H, depthOf(d) + (i % 5) * .3, i], i * 4); size.set(ff ? [w * W * .92, h * H * .92, 3] : [w * W * 1.12, h * H * 1.05, 1.7], i * 3);
    }
    this.place = place;
    const some = (shape, from, to) => bin.mesh({ 0: [shape.P, 3], 1: [shape.N, 3], 2: [place.slice(from * 4, to * 4), 4, 1], 3: [size.slice(from * 3, to * 3), 3, 1] }, shape.I);
    this.parts = [[some(solid(nand(), .22), 0, chip.G), chip.G], [some(solid(drum(), .2), chip.G, n), n - chip.G]];

    // Each wire leaves downwards, runs back to the depth of the gate it feeds, then across, then down into it.
    const A = [], B = [], leg = (p, q, i) => { A.push(p[0], p[1], p[2], i); B.push(...q); };
    chip.cells.forEach((c, i) => {
      [...new Set([c.a, c.b])].forEach((net, side) => {
        const from = net >= 0 ? chip.driver[net] : -1; if (from < 0) return;
        const o = place.subarray(from * 4), e = place.subarray(i * 4), hw = size[i * 3] * (c.b < 0 ? 0 : side ? .24 : -.24), y0 = o[1] + size[from * 3 + 1] * .42, y1 = e[1] - size[i * 3 + 1] * .45;
        const lane = y1 - .5 - (from * 7 % 11) * .16, a = [o[0], y0, o[2]], b = [o[0], lane, o[2]], f = [o[0], lane, e[2]], g = [e[0] + hw, lane, e[2]], h = [e[0] + hw, y1, e[2]];
        leg(a, b, from); if (Math.abs(b[2] - f[2]) > .5) leg(b, f, from); leg(f, g, from); leg(g, h, from);
      });
    });
    this.legs = A.length / 4; this.wires = bin.mesh({ 0: [new Float32Array([0, -1, 1, -1, 0, 1, 1, 1]), 2], 1: [new Float32Array(A), 4, 1], 2: [new Float32Array(B), 3, 1] });
    this.live = bin.texture(64, Math.ceil(n / 64), { nearest: true }); this.now = new Float32Array(n * 2); this.texels = new Uint8Array(64 * this.live.h * 4); this.want = new Uint8Array(n); this.moving = true;
  }

  draw(gl, P, view) {
    gl.enable(gl.DEPTH_TEST); P.gates.use(view, { uFlat: 0, uSlab: [0, 0], sLive: this.live }); for (const [mesh, n] of this.parts) mesh.draw(n);
    gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); P.wires.use(view, { uFlat: 0, uSlab: [0, 0], sLive: this.live }); this.wires.draw(this.legs);
    gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST);
  }

  // One picture per range of depths, looked at squarely, for the stone to use as shadows. Their mip levels are the soft edges.
  shadows(gl, P, bin, view, w, h) {
    const tex = bin.texture(w, h, { format: 'R8', layers: SHADES.length, levels: 7 });
    SHADES.forEach(([from, to], layer) => {
      bin.target(tex, { layer }).begin(); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT); const only = { uFlat: 1, uSlab: [depthOf(from) - .01, depthOf(to) - .01], uRes: [w, h], sLive: this.live };
      P.wires.use(view, only); this.wires.draw(this.legs); P.gates.use(view, only); for (const [mesh, n] of this.parts) mesh.draw(n);
    });
    tex.mips(); return tex;
  }

  // A busy gate changes far faster than a screen can show, so what is shown is how much of the time it is on.
  step(dt) {
    if (!this.moving) return false;
    const k = 1 - Math.exp(-dt * 9), { now, want, texels } = this; let left = 0;
    for (let i = 0; i < this.count; i++) { const on = want[i] & 1, bad = want[i] >> 1 & 1, o = i * 2; left = Math.max(left, Math.abs(on - (now[o] += (on - now[o]) * k)), Math.abs(bad - (now[o + 1] += (bad - now[o + 1]) * k))); texels[i * 4] = now[o] * 255; texels[i * 4 + 1] = now[o + 1] * 255; }
    this.live.rows(texels); this.moving = left > .01; return true;
  }
  set(values) { this.want.set(values.subarray(0, this.count)); this.moving = true; }
}
