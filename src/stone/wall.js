// The slab as the reader sees it: polished stone, blue paste set into it, the holes, and the sill it stands on.
import { QUAD } from './gl.js';
import { NOISE, VIEW, MIST, DOTS } from './glsl.js';
import { SHADES, depthOf } from './machine.js';

const COMMON = VIEW + NOISE + DOTS + `
uniform sampler2D sMask, sFace, sCast; uniform sampler2DArray sBody, sShade; uniform float uFloor;
// Is the stone gone at p? Positive where a piece has fallen, about how many dots from its edge; negative where it stands.
float gone(vec2 p){ return (textureLod(sMask, p/uGrid, 0.).r - .5)*4.; }
`;

const FACE = `
const int STEPS = 6;
const vec3 SKY = vec3(.88,.95,1.05), SUN = vec3(1.02,1.0,.97);
// The machine is between the lamp and the stone, so it throws shadows. Each depth slides by its own amount when the lamp moves,
// blurs with distance, and is lost in the general glow far from the lamp.
float shadow(vec2 p){ vec2 q = p - uLamp.xy; float keep = exp(-dot(q, q)/4600.), light_ = 1.;
  for (int i = 0; i < ${SHADES.length}; i++) { float z = uShadeZ[i].x, k = (z - T)/(uLamp.z - T); vec2 m = p + (uLamp.xy - p)*k; m = uDim*.5 + (m - uDim*.5)*uFar/(uFar + z);
    float c = textureLod(sShade, vec3(m/uGrid, float(i)), .55 + 3.1*k).r; light_ *= 1. - uShadeZ[i].y*smoothstep(.04, .72, c); }
  return 1. - .80*keep*(1. - light_); }

// Lamplight that has soaked through the slab to p, gathered from the front inwards. The veins lie at their own depths, so they slide
// under the polish when the eye moves, and what lies deep is soft.
vec3 soak(vec2 p, vec2 dir, float jitter, out float clear_){
  vec3 got = vec3(0.), left = vec3(1.); float cloud = 0.;
  for (int i = 0; i < STEPS; i++) { float d = (float(i) + jitter)/float(STEPS); vec2 q = p + dir*d*13.;
    vec4 v = textureLod(sBody, vec3(q/uGrid, d*7.), d*1.6); cloud += v.r;
    vec3 stop = (v.r*v.r*vec3(1.00,1.08,1.22) + v.g*vec3(3.2,3.1,2.9) + v.b*vec3(1.35,1.40,1.50) + .05);
    got += left*(1. - exp(-stop*.5))*mix(vec3(1.0,.985,.96), vec3(.93,.97,1.03), v.a)*(.25 + .60*d)*(1. - .75*v.g);
    left *= exp(-stop*.62); }
  clear_ = dot(left, vec3(.333)); return got*.55 + left*1.35; }

vec3 stone(vec2 p, vec2 dir, float around){
  vec4 f = texture(sFace, p/uGrid); vec2 e = vec2(.42, -.42)/max(uPx*.35, 1.);
  float tilt = (textureLod(sFace, (p - e)/uGrid, 0.).a - textureLod(sFace, (p + e)/uGrid, 0.).a), clear_;
  vec3 deep = soak(p, dir, .5, clear_); float lamp = pool(p)*shadow(p);
  vec3 alb = mix(vec3(.80,.82,.85), vec3(.95,.955,.96), f.r)*(.95 + .08*f.b)*(1. - .42*f.g);
  // Window light lies on the polish from the upper left: an even part, and a long soft reflection that the grain breaks up.
  float along_ = dot(p/uDim - vec2(.10,.02), normalize(vec2(.62,1.))), gleam = exp(-along_*along_*9.)*.55 + exp(-pow((along_ - .52 + tilt*.3)*5.5, 2.))*.30;
  float held = texture(sCast, p/uGrid).r;
  vec3 c = uDay*(1. - .72*held)*(SKY*(.58 + .60*gleam + tilt*.22*(1. + 2.*gleam))*alb + SKY*.10*gleam*f.b);
  c += deep*FLAME*lamp*(.90 + .17*f.b)*(1. - .42*f.g); c += alb*FLAME*around;
  // The slab ends at the window's frame in a narrow polished bevel, where light that has wandered through the stone gets out.
  vec2 rim = min(p, vec2(uDim.x - p.x, p.y + 9.)); float cut = 1. - smoothstep(1.15 - 1./uPx, 1.15 + 1./uPx, min(rim.x, rim.y)); c = mix(c, c*(p.x > uDim.x*.5 && rim.x < rim.y ? .62 : 1.22) + deep*FLAME*(.10 + .30*lamp), cut);
  return c; }
`;

const INLAY = `
// Egyptian blue: a gritty paste, pressed into a shallow cut and rubbed level. Black: raw dots nobody asked for, standing proud.
vec3 paste(vec2 p, vec4 s, float lamp){ vec2 k = floor(p), f = fract(p) - .5; float r1 = h1(k + .5), r2 = h1(k + 9.5), grit = vn(p*3.1 + r1*40.)*.6 + vn(p*7.7)*.4;
  float seam = smoothstep(.5 - 1.1/uPx, .5, max(abs(f.x), abs(f.y))), tilt = dot(f, (vec2(r1, r2) - .5)*1.2 + vec2(-.3, -.3)), spark = pow(vn(p*5.3 + uLamp.xy*.04 + r2*30.), 16.);
  vec3 blue = mix(vec3(.0035,.0125,.092), vec3(.0080,.036,.255), clamp(grit*.8 + r1*.45 - .22, 0., 1.)), raw = vec3(.0065,.006,.007)*(.6 + .8*grit), a = mix(blue, raw, s.b);
  vec3 c = a*uDay*(1.1 + .9*tilt)*1.35 + a*FLAME*lamp*.42 + (1. - s.b)*vec3(.0,.008,.110)*lamp*lamp*.6*(.5 + .8*grit) + spark*uDay*mix(vec3(.10,.22,.60), vec3(.10), s.b);
  c *= 1. - .22*seam; c += s.a*(1. - s.b)*vec3(.0,.03,.20); return c; }
`;

const HOLE = `
// Is there stone at p, z deep in the slab? Its broken edge is rough, and rougher further in where no saw ever cut it.
float solid(vec2 p, float z){ if (p.x < 0. || p.y < 0. || p.x > uGrid.x || p.y > uGrid.y) return 1.; float k = z/T;
  return -gone(p) + (vn(p*.9 + vec2(z*.5, -z*.4)) - .42)*1.7*k + (vn(p*2.6 + vec2(-z, z*1.3)) - .5)*.55*min(1., k*3.); }
vec3 hole(vec2 s, vec2 dir, vec3 seen, float lamp, out float open_){
  float z0 = max(0., uEye.z), dz = (T - z0)/18., z = z0; vec2 a = uEye.xy + dir*(z0 - uEye.z), q = a; vec3 d = normalize(vec3(dir, 1.)); open_ = 1.;
  // Right behind letters that still stand the mist is kept at an even, middling brightness: neither the bare lamp nor the dark may swallow them.
  float letters = textureLod(sDots, a/uGrid, 2.2).r; float level = dot(seen, vec3(.2126,.7152,.0722)); vec3 c = mix(seen, max(seen, vec3(.02,.026,.036))*clamp(.32/max(level, .02), .32, 5.), .85*smoothstep(.01, .22, letters)); bool hit = false;
  for (int i = 0; i < 18 && z0 < T; i++) { z += dz; q = uEye.xy + dir*(z - uEye.z); vec4 t = dotAt(q); bool in_ = q.x > 0. && q.y > 0. && q.x < uGrid.x && q.y < uGrid.y;
    float w = t.r > .5 ? -1. : t.g > .5 ? -1. : solid(q, z);
    if (in_ && t.r > .5) { vec2 f = fract(q) - .5; vec2 n = abs(f.x) > abs(f.y) ? vec2(sign(f.x), 0.) : vec2(0., sign(f.y)); float k = z/T;                  // the side of a standing dot
      c = mix(vec3(.010,.040,.24), vec3(.006), t.b)*(uDay*2.2*(1. - .7*k)*(1. - .5*dot(n, vec2(.7))) + FLAME*lamp*(.25 + .7*k)); hit = true; break; }
    if (w > 0.) { float lo = z - dz, hi = z; for (int j = 0; j < 4; j++) { float m = (lo + hi)*.5; vec2 u = uEye.xy + dir*(m - uEye.z); if (solid(u, m) > 0.) hi = m; else lo = m; }
      z = hi; q = uEye.xy + dir*(z - uEye.z); float k = z/T; vec2 g; bool cut = dotAt(q - dir*dz*1.5).g > .5 && abs(gone(q)) > .5;
      if (cut) { vec2 f = fract(q) - .5; g = abs(f.x) > abs(f.y) ? vec2(-sign(f.x), 0.) : vec2(0., -sign(f.y)); g = -g; } else { vec2 e = vec2(.22, 0.); g = -normalize(vec2(solid(q + e.xy, z) - solid(q - e.xy, z), solid(q + e.yx, z) - solid(q - e.yx, z)) + 1e-4); }
      float to = dot(g, normalize(uLamp.xy - q + 1e-3))*.5 + .5, sky = dot(g, vec2(.6, .8))*.5 + .5, chips = vn(q*4.3 + z*3.) *.6 + vn(q*11. - z*7.)*.4;
      vec4 v = textureLod(sBody, vec3(q/uGrid, k*7.), 0.);
      // Broken stone lets the light in from behind: brightest at the back, cool where only the daylight reaches.
      c = mix(vec3(.62,.66,.72), vec3(1.0,.985,.95), k)*(.72 + .42*chips)*(1. - .5*v.g)*(FLAME*lamp*(.10 + .55*k*k + .40*to*k) + uDay*SKY*(1. - k)*(.30 + .75*sky)) ; hit = true; open_ = .15; break; } }
  if (!hit) {                                                                       // the rods on which the machine holds its dots
    vec2 b = uEye.xy + dir*(max(z0, T) - uEye.z), sg = sign(dir + 1e-9), inv = 1./max(abs(dir), vec2(1e-5)), k = floor(b), t2 = ((k + step(0., sg)) - b)*sg*inv; float z1 = max(z0, T), reach = uFloor - z1, L2 = max(dot(dir, dir), 1e-9);
    for (int i = 0; i < 12; i++) { if (h1(k + 3.7) > .74 && dotAt(k + .5).r > .5) { vec2 m = k + .5 - b; float t = dot(m, dir)/L2, r = length(m - dir*t); if (r < .26) { t -= sqrt(.0676 - r*r)/sqrt(L2); if (t < reach) { t = max(t, 0.); vec2 n = (b + dir*t - k - .5)/.26;
          vec3 P = vec3(b + dir*t, z1 + t); float to = max(dot(n, normalize(uLamp.xy - P.xy + 1e-3)), 0.); vec3 rod = vec3(.045,.050,.060)*(.2 + lamp*.8) + FLAME*lamp*.50*pow(to, 5.); vec3 from = uEye + vec3(dir, 1.)*(z1 - uEye.z); float far = t*length(vec3(dir, 1.)); c = rod*exp(-far*.01) + mist(from, d, far); break; } } }
      float adv = min(t2.x, t2.y); if (adv > reach) break; if (t2.x < t2.y) { t2.x += inv.x; k.x += sg.x; } else { t2.y += inv.y; k.y += sg.y; } } }
  return c; }
`;

const SILL = `
// The sill: dark, matt, close-grained stone. Only its top edge and the narrow ledge behind the edge catch the light.
vec3 ledge(vec2 p, float back, float lamp){ float g = vn(p*3.)*.5 + vn(p*9.)*.5; return vec3(.052,.055,.062)*(.75 + .5*g)*(uDay*1.1 + FLAME*lamp*1.5*exp(-back*.24)); }
vec3 sill(vec2 p, float below, float lamp){ float g = vn(p*2.1)*.35 + vn(p*7.)*.35 + vn(p*17.)*.3, chisel = vn(vec2(p.x*.5 - below*.35, below*2.2 + p.x*.3)*vec2(1.,.8)), fleck = smoothstep(.80, .92, vn(p*4.3 + 7.)), chip = .16 + .5*pow(vn(vec2(p.x*.9, 3.)), 6.), edge = exp(-pow(below/chip, 2.));
  return vec3(.0094,.0100,.0116)*(.45 + .6*g + .55*chisel)*(1. + .6*exp(-below*.30)*lamp) + fleck*vec3(.010,.011,.013) + edge*vec3(.060,.062,.066)*(uDay*.8 + FLAME*lamp*.9)*(.5 + .9*g); }
`;

export const SOURCES = {
  wall: [QUAD, COMMON + MIST + `
    in vec2 uv; out vec4 o; uniform vec2 uShadeZ[${SHADES.length}]; uniform sampler2D sBack; uniform float uSill, uVeil;
    ` + FACE + INLAY + HOLE + SILL + `
    void main(){ vec2 s = vec2(uv.x, 1. - uv.y)*uDim, dir = slope(s); vec3 seen = texture(sBack, uv).rgb;
      if (uEye.z >= T + .5) { o = vec4(seen, 1.); return; }
      float z0 = max(0., uEye.z + .02); vec2 p = uEye.xy + dir*(z0 - uEye.z);
      if (uEye.z < -LEDGE - 1. && uSill < 1e8) {
        vec2 front = uEye.xy + dir*(-LEDGE - uEye.z); if (front.y > uSill) { o = vec4(sill(front, front.y - uSill, pool(front)), 0.); return; }
        if (p.y > uSill) { float z = (uSill - uEye.y)/dir.y; o = vec4(ledge(vec2(p.x, z), -(z + uEye.z), pool(vec2(p.x, uSill))), 0.); return; } }
      vec4 s0 = crisp(p), s1 = dotAt(p); float lamp = pool(p), px = 1./uPx;
      // How open is this pixel? Dots are square; the edge of a fallen piece is where gone() crosses zero.
      float gap = max(s0.g, clamp(gone(p)/px + .5, 0., 1.)*(1. - s0.r)); if (uEye.z >= 0.) gap = s1.r > .5 ? 0. : 1.;
      vec3 c = vec3(0.);
      if (gap < 1.) {
        float hole_ = textureLod(sDots, p/uGrid, 1.6).g*.5 + textureLod(sDots, p/uGrid, 3.4).g*.6;                                   // light spills over from holes near by
        vec3 bare = vec3(0.), ink = vec3(0.);
        if (s0.r < 1.) { vec2 e = vec2(.19, .19); float high = crisp(p - e*1.8).b*step(.5, crisp(p - e*1.8).r), lip = max(0., crisp(p - e).r - s0.r), under = max(0., crisp(p + e).r - s0.r);
          bare = stone(p, dir, hole_*lamp*.55); bare *= 1. - .45*high; bare += (uDay*SUN*.55*lip - bare*.16*under);
          vec4 m = textureLod(sMask, p/uGrid, 0.); float crack = m.a, e2 = m.b*4., w = .17 + .26*crack, seen_ = smoothstep(.06, .45, crack);                               // cracks: a dark line that lets a little light through
          float line = 1. - smoothstep(w*.5, w + px, e2), halo = 1. - smoothstep(w, w*3. + .4, e2);
          bare *= 1. - .22*halo*seen_; bare = mix(bare, bare*.14 + FLAME*lamp*.42*crack*crack, line*seen_); }
        if (s0.r > 0.) { ink = paste(p, s1.r > .5 ? s1 : s0, lamp); float up = crisp(p + vec2(-.17, -.17)).r; ink *= mix(1. - .55*(1. - up)*(1. - s1.b), 1., 0.); ink += s1.b*(1. - crisp(p + vec2(-.13, -.13)).r)*vec3(.075,.078,.085)*(uDay*3. + .25*lamp); }
        c = mix(bare, ink, clamp(s0.r, 0., 1.)); }
      float open_ = 0.; if (gap > 0.) { vec3 h = hole(s, dir, seen, lamp, open_); c = mix(c, h, gap); }
      if (uCold > 0.) c = mix(c, vec3(dot(c, vec3(.25,.65,.10)))*vec3(.90,.98,1.10), .75*uCold*(1. - s0.r));
      if (uVeil > 0.) c = mix(c, vec3(.78,.80,.82)*(.75 + .5*texture(sFace, p/uGrid*.5 + .2).r), uVeil);
      o = vec4(c, gap*open_); }`],
};

export const shade = { uShadeZ: SHADES.flatMap(([from, to, k]) => [depthOf((from + to - 1) / 2), k]), uFloor: depthOf(0) - .8 };
