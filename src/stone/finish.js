// The last steps of a frame: light that streams out of the holes, then the picture is developed for the screen.
import { QUAD, cover } from './gl.js';
import { HASH, MIST, NOISE, VIEW } from './glsl.js';

export const SOURCES = {
  // Far behind everything the chamber ends in rough rock, which takes a little of the light.
  air: [QUAD, VIEW + NOISE + MIST + `in vec2 uv; out vec4 o;
    float rock(vec2 p){ float s = 0., a = .5; vec2 q = p*.05; for (int i = 0; i < 5; i++) { s += a*abs(vn(q)*2. - 1.); q = mat2(1.5,1.2,-1.2,1.5)*q + 5.; a *= .5; } return s; }
    void main(){ vec3 d = normalize(vec3(slope(vec2(uv.x, 1. - uv.y)*uDim), 1.)), from = behind(d); vec3 w = uEye + d*((290. - uEye.z)/d.z), l = uLamp - w; float r = rock(w.xy), up = rock(w.xy + l.xy/length(l.xy)*4.) - r;
      vec3 c = vec3(.30,.33,.39)*(.15 + 1.5*r)*clamp(.6 + up*11., .05, 3.)*FLAME*uPower*2100./(dot(l, l) + 3600.); float far = distance(w, from); o = vec4(c*exp(-far*.0052) + mist(from, d, far), 1.); }`],
  spill: [QUAD, `in vec2 uv; out vec4 o; uniform sampler2D sMain; uniform vec2 uStep; void main(){ vec3 s = vec3(0.); for (int j = 0; j < 2; j++) for (int i = 0; i < 2; i++) { vec4 a = texture(sMain, uv + (vec2(i, j)*2. - 1.)*uStep); s += a.rgb*a.a; } o = vec4(min(s*.25, vec3(5.)), 1.); }`],
  // Smears it away from the lamp, which is how shafts of light look from the front.
  rays: [QUAD, `in vec2 uv; out vec4 o; uniform sampler2D sMain; uniform vec2 uFrom, uStep; uniform float uReach; void main(){ vec2 d = uv - uFrom; float l = length(d) + 1e-4; vec2 st = d/l*min(l, uReach); vec3 s = vec3(0.); float w = 0., j = fract(52.98*fract(dot(gl_FragCoord.xy, vec2(.0671, .00584))));
    for (int i = 0; i < 12; i++) { float k = (float(i) + j)/12., a = exp(-k*2.2); s += texture(sMain, uv - st*k).rgb*a; w += a; } vec3 b = vec3(0.); for (int i = 0; i < 8; i++) { float a = float(i)*.7854; b += texture(sMain, uv + vec2(cos(a), sin(a))*uStep*5.).rgb; } o = vec4(s/w*.72 + b/8.*.28, 1.); }`],
  develop: [QUAD, HASH + `in vec2 uv; out vec4 o; uniform sampler2D sMain, sGlow, sOld; uniform float uGlow, uFade, uFoot;
    // Bright light rolls off gently towards white, and keeps its colour as long as it can.
    vec3 film(vec3 x){ float l = dot(x, vec3(.2126,.7152,.0722)), k = l < .55 ? l : .55 + .45*(1. - exp(-(l - .55)/.45)); vec3 c = x*(k/max(l, 1e-4)); return mix(c, vec3(k), smoothstep(.75, 1., k)*.5); }
    vec3 screen_(vec3 c){ return mix(c*12.92, 1.055*pow(max(c, vec3(.0031)), vec3(1./2.4)) - .055, step(.0031308, c)); }
    void main(){ vec3 c = texture(sMain, uv).rgb + texture(sGlow, uv).rgb*uGlow*step(uFoot, uv.y); if (uFade > 0.) c = mix(c, texture(sOld, uv).rgb, uFade); o = vec4(screen_(clamp(film(c), 0., 1.)) + (h1(gl_FragCoord.xy) - .5)/255., 1.); }`],
};

export function finish(gl, P, S, view, { open, canvas, fade }) {
  const main = S.main.tex, [a, b] = S.blur, near = [1 / a.tex.w, 1 / a.tex.h];
  if (open) {
    const { uEye: e, uLamp: l, uWin: w, uFar } = view, k = uFar / Math.max(1, l[2] - e[2]), from = [(e[0] + (l[0] - e[0]) * k - w[0]) / S.W, 1 - (e[1] + (l[1] - e[1]) * k - w[1]) / S.H];
    a.begin(); P.spill.use({ sMain: main, uStep: [1 / main.w, 1 / main.h] }); cover(gl);
    b.begin(); P.rays.use({ sMain: a.tex, uFrom: from, uStep: near, uReach: .09 }); cover(gl);
    a.begin(); P.rays.use({ sMain: b.tex, uFrom: from, uStep: near, uReach: .38 }); cover(gl);
  }
  gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, canvas[0], canvas[1]);
  P.develop.use({ sMain: main, sGlow: a.tex, sOld: (S.old || S.main).tex, uGlow: open ? .16 : 0, uFade: fade, uFoot: view.uEye[2] < -99 ? 1 - S.foot / S.H : 0 }); cover(gl);
}
