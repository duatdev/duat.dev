// The lights set into the stone: the machine's own memories, one bit each, and the gates that may be touched just now.
import { NOISE, VIEW, DOTS } from './glsl.js';

export const SOURCES = {
  lights: [VIEW + `
    layout(location=0) in vec2 aQ; layout(location=1) in vec4 aAt; layout(location=2) in vec4 aHow; layout(location=3) in vec2 aWhat;
    out vec2 vD, vP; flat out vec4 vAt, vHow; flat out vec2 vWhat;
    void main(){ vAt = aAt; vHow = aHow; vWhat = aWhat; vD = aQ*4.2; vP = aAt.xy + vD*aAt.z; gl_Position = uEye.z > -20. ? vec4(2., 2., 2., 1.) : project(vec3(vP, 0.)); }`,
  VIEW + NOISE + DOTS + `
    in vec2 vD, vP; flat in vec4 vAt, vHow; flat in vec2 vWhat; uniform sampler2D sFace; out vec4 o;     // vAt: x, y, radius, lit. vHow: finger near, held, pinned, faint. vWhat: wrong, 1 for a gate
    void main(){ float r = vAt.z, lit = vAt.w, hot = vHow.x, l = length(vD)/(1. + .16*hot), aa = 1./(uPx*r), dry = 1. - crisp(vP).r; vec2 d = vD/(1. + .16*hot); vec4 f = texture(sFace, vP/uGrid);
      float low = dot(d, vec2(.62, .78)), day = uDay, show = 1. - .62*vHow.w; vec3 c = vec3(0.); float a = 0.;
      #define OVER(col, k) { float q = clamp(k, 0., 1.); c = mix(c, col, q); a = mix(a, 1., q); }
      #define DISC(rad) (1. - smoothstep((rad) - aa, (rad) + aa, l))
      float soft = 1. - smoothstep(1., 4.2, l);                                                // light that has soaked sideways through the stone, but not through the paste
      vec3 glow = FLAME*(lit*(.62*exp(-(l - 1.)*1.5) + .10) + hot*.30*exp(-max(0., l - 1.)*1.6))*soft*soft*(.7 + .5*f.r)*(1. - .6*f.g)*dry*show*(vWhat.y > .5 ? .8 : 1.);
      if (vWhat.y < .5) {
        // A bowl drilled into the face from the front, so shallow that the bottom is thin. Off: grey, with one lit wall. On: the lamp behind it.
        float bowl = DISC(1.), wall = smoothstep(.45, 1., l);
        vec3 off = vec3(.090,.098,.112)*(1. + .5*f.b) + day*vec3(.62,.72,.86)*max(0., low)*wall*.55 - vec3(.05)*max(0., -low)*wall;
        vec3 on = FLAME*(1.15 + 2.6*exp(-l*l*2.2) - .35*wall*max(0., -low))*(.92 + .12*f.b);
        OVER(mix(off, on, lit) + hot*.10, bowl*show) 
        float lip = DISC(1.17)*(1. - bowl); OVER(mix(vec3(.030,.033,.040), vec3(.42), pow(.5 + .5*clamp(low, -1., 1.), 3.))*day*1.6, lip*show*.92)
        float held = DISC(1.66)*(1. - DISC(1.22)); OVER(vec3(.018,.019,.022) + day*vec3(.5)*smoothstep(1.45, 1.62, l)*max(0., low/1.6), held*vHow.y*.94)
        float bad = DISC(1.52)*(1. - DISC(1.22)); OVER(vec3(.0035), bad*vWhat.x)
      } else {                                                                                  // a gate: its dark body behind the stone, and a light on it
        float body = max(abs(d.x), max(-d.y - .1, length(vec2(d.x, max(0., d.y))*vec2(1., .92))));                      // the same shape its shadow has: flat on top, round below
        OVER(vec3(.050,.056,.068), (1. - smoothstep(1.15, 1.75, body))*.80*show) OVER(FLAME*(1.3 + 2.6*exp(-l*l*2.)), DISC(.62 + .25*hot)*lit*show)
      }
      if (vHow.z > .5) {                                                                        // a bronze pin, driven through
        float head = DISC(.62); vec2 e = d/.62; vec3 n = normalize(vec3(e*.85, -sqrt(max(.05, 1. - dot(e, e)*.72)))); float k = max(0., dot(n, normalize(vec3(-.5,-.62,-.6)))), g = pow(max(0., dot(n, normalize(vec3(-.32,-.42,-.85)))), 40.);
        OVER(vec3(.006), (1. - smoothstep(.62, .92, length(d - vec2(.10, .14))))*.6*(1. - head)) OVER(vec3(.30,.165,.070)*(.10 + day*2.6*k)*(.8 + .4*vn(d*vec2(3., 14.))) + vec3(1.,.80,.55)*g*day*2.2 + vec3(.25,.12,.04)*lit*.35*dot(e, e), head) }
      o = vec4(c*a + glow*(1. - a), a); }`],                                                    // over what is there, plus the glow
};

const STATES = { free: [0, 0, 0], held: [1, 0, 0], pinned: [0, 1, 0], off: [0, 0, 1] }, LIMIT = 256;
export class Lights {
  constructor(bin) {
    this.data = { 1: new Float32Array(LIMIT * 4), 2: new Float32Array(LIMIT * 4), 3: new Float32Array(LIMIT * 2) }; this.list = []; this.gates = []; this.now = new Float32Array(LIMIT * 4); this.count = 0; this.moving = true;
    this.mesh = bin.mesh({ 0: [new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), 2], 1: [LIMIT * 16, 4, 1], 2: [LIMIT * 16, 4, 1], 3: [LIMIT * 8, 2, 1] });
  }
  set(kind, list) { this[kind] = list; this.moving = true; }
  // Lights come on and go off over a few frames, as filaments do. ox, oy: where the page starts in the window; where: a gate's place in it
  step(dt, ox, oy, where) {
    if (!this.moving) return false;
    const all = [...this.list.map(l => [l.x + ox, l.y + oy, l.r, l, 0]), ...this.gates.map(g => { const p = where(g.cell); return [p.x + ox, p.y + oy, 1.7, { ...g, lit: 1 }, 1]; })].slice(0, LIMIT), k = 1 - Math.exp(-dt * 16); let left = 0;
    const same = all.length === this.count; this.count = all.length;
    all.forEach(([x, y, r, l, gate], i) => {
      const [held, pinned, faint] = STATES[l.state] || STATES.free, want = [l.lit ? 1 : 0, l.hot || 0, held, faint], o = i * 4, fresh = !same || this.data[1][o] !== Math.fround(x) || this.data[1][o + 1] !== Math.fround(y);
      for (let j = 0; j < 4; j++) { const d = want[j] - this.now[o + j]; this.now[o + j] = fresh ? want[j] : this.now[o + j] + d * k; if (!fresh) left = Math.max(left, Math.abs(d)); }
      const n = this.now; this.data[1].set([x, y, r, n[o]], o); this.data[2].set([n[o + 1], n[o + 2], pinned, n[o + 3]], o); this.data[3].set([l.wrong ? 1 : 0, gate], i * 2);
    });
    if (this.count) for (const at of [1, 2, 3]) this.mesh.put(at, this.data[at], 0, this.count * this.data[at].length / LIMIT);
    this.moving = left > .01; return true;
  }
  draw(gl, P, view) { if (!this.count) return; gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE); P.lights.use(view); this.mesh.draw(this.count); gl.disable(gl.BLEND); }
}
