// Pieces of shader text shared by several programs. Lengths are in dots, y runs down the window, z runs away from the reader:
// the face of the slab is z = 0, its back is z = T, and the machine and the lamp are behind that.

export const T = 4.6;                                    // how thick the slab is
export const LEDGE = 12;                                 // how far the sill stands out in front of it
export const FALL = 330;                                 // gravity, in dots per second per second

// Noise is read from a small picture of random numbers. Worked out by formula it looks the same, but takes drivers seconds to compile.
export const HASH = `
float h1(vec2 p){ vec3 q = fract(vec3(p.xyx)*.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y)*q.z); }
`;
export const NOISE = HASH + `
uniform sampler2D sNoise; uniform sampler3D sNoise3;
float vn(vec2 p){ vec2 i = floor(p), f = p - i; return textureLod(sNoise, (i + f*f*(3. - 2.*f) + .5)/256., 0.).r; }
float vn3(vec3 p){ vec3 i = floor(p), f = p - i; return textureLod(sNoise3, (i + f*f*(3. - 2.*f) + .5)/64., 0.).r; }
`;

// The window is a real window: its frame stays where it is while the eye behind it moves, so near and far things slide apart.
export const VIEW = `
uniform vec2 uDim, uGrid, uWin; uniform vec3 uEye, uLamp; uniform float uFar, uPower, uDay, uCold;
const float T = ${T.toFixed(2)}, LEDGE = ${LEDGE.toFixed(1)};
const vec3 FLAME = vec3(1., .938, .825);
vec4 project(vec3 p){ float w = p.z - uEye.z; vec2 n = ((uEye.xy - uWin)*w + (p.xy - uEye.xy)*uFar)*2./uDim - w; return vec4(n.x, -n.y, w*1.0004 - .8, w); }
vec2 slope(vec2 s){ return (uWin + s - uEye.xy)/uFar; }
// How much lamplight reaches the back of the slab at p: a lamp close behind a wall, plus what the stone passes about inside itself.
float pool(vec2 p){ vec2 q = p - uLamp.xy; float r = dot(q, q), a = 1./(1. + r/9000.); return uPower*(.17 + .90*a*sqrt(a) + .40*exp(-r/1700.)); }
`;

// Light scattered by thin mist round the lamp, added up exactly along the line of sight. Things in the mist fade into it.
export const MIST = `
uniform float uMist;
vec3 mist(vec3 from, vec3 d, float far){ vec3 v = uLamp - from; float t = dot(v, d), h = sqrt(max(dot(v, v) - t*t, 0.) + 26.);
  float a = (atan((far - t)/h) + atan(t/h))/h; float core = far > t ? exp(-max(h*h - 26., 0.)/30.) : 0.;
  return uPower*mix(FLAME, vec3(.66,.82,1.08), smoothstep(8., 95., h))*(a*uMist + core*2.2) + vec3(.030,.040,.056)*(1. - exp(-far*.010)); }
vec3 behind(vec3 d){ return uEye + d*max(0., (T - uEye.z)/d.z); }
`;

// The dots as they stand this moment: r ink, g gap where ink should be, b 1 if the ink is not wanted there, a just changed.
export const DOTS = `
uniform sampler2D sDots; uniform float uPx;
vec4 dotAt(vec2 p){ return texelFetch(sDots, clamp(ivec2(floor(p)), ivec2(0), ivec2(uGrid) - 1), 0); }
vec4 crisp(vec2 p){ vec2 i = floor(p - .5) + .5, f = p - i; return textureLod(sDots, (i + clamp((f - .5)*uPx + .5, 0., 1.))/uGrid, 0.); }
`;

// A falling piece, as a formula of time. aFrom: where it left, when, its size. aVel: its throw and spin. aRest: where it ends and after
// how long. aBack: when it was called home (0 = not yet), after which its clock runs backwards two and a half times as fast.
export const FLIGHT = `
layout(location=4) in vec4 aFrom; layout(location=5) in vec4 aVel; layout(location=6) in vec4 aRest; layout(location=7) in vec4 aTurn; layout(location=8) in float aBack;
uniform float uTime;
vec3 turn(vec3 p, vec3 k, float a){ return p*cos(a) + cross(k, p)*sin(a) + k*dot(k, p)*(1. - cos(a)); }
bool flight(out vec3 at, out float a, float lie){
  float L = aRest.w, s = uTime - aFrom.z; if (aBack > 0. && uTime > aBack) s = min(aBack - aFrom.z, L + .5) - (uTime - aBack)*2.5;
  at = vec3(aFrom.xy, 0.); a = 0.; if (s <= 0.) return false;
  float out_ = max(0., s - .05), end = lie > 0. ? lie : round(aVel.w*L/1.5708)*1.5708 + (aTurn.w - .5)*.5;
  if (s < L) { float k = s/L; at = vec3(aFrom.xy + aVel.xy*s + vec2(0., .5*${FALL.toFixed(1)}*s*s), max(aVel.z*s, aRest.z)); at.x = mix(at.x, aRest.x, smoothstep(.45, 1., k)); a = lie > 0. ? lie*k*k*(1.6 - .6*k) : aVel.w*out_; }
  else { float q = s - L, hop = abs(sin(min(q*15., 6.283)))*exp(-q*11.)*3.; at = aRest.xyz - vec3(0., hop, 0.); float f = lie > 0. ? lie : aVel.w*max(0., L - .05); a = mix(end, f, exp(-q*9.)); }
  return true; }
`;
export const TAU = Math.PI * 2;
