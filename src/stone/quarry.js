// Cuts the slab: what the stone looks like inside, what its polished face looks like, and how it would come apart.
// All of it is worked out once per window size, on the graphics chip, a little at a time.
import { QUAD, cover, pause, readBack } from './gl.js';
import { NOISE } from './glsl.js';

export const DEPTHS = 8;                                 // slices through the thickness
const CELL = 7.2, FINE = 6;                              // rough size of a broken piece in dots; texels per dot of their outlines

// The stone as a solid, in dots, z counted inwards. White calcite: it grew in curved layers, some clear and some milky, was
// cracked, and the cracks healed with darker mineral. Because it is a solid and not a picture, veins run on into the depth.
const CALCITE = NOISE + `
uniform float uSeed; uniform vec2 uGrid;
float fbm(vec3 p){ float a = .5, s = 0.; for (int i = 0; i < 5; i++) { s += a*vn3(p); p = p.yzx*2.03 + 7.3; a *= .5; } return s/.97; }
float layer(float x){ float i = floor(x), f = fract(x); return mix(h1(vec2(i, uSeed)), h1(vec2(i + 1., uSeed)), f*f*(3. - 2.*f)); }
// One family of old cracks: sheets that run roughly the same way, some thick, some hair-thin, most of them not there at all.
// x: the healed crack, y: the stain that crept out of it.
vec2 crack(vec3 p, vec3 w, vec3 way, float often, float n){
  float s = dot(p, normalize(way))*often + (w.x*2.6 + w.y*.8)*sqrt(often) + (vn3(p*9. + n) - .5)*.10 + (vn3(p*23. + n) - .5)*.035, i = floor(s), f = abs(fract(s) - .5);
  float there = h1(vec2(i, n)), fade = smoothstep(.34, .60, vn3(p*1.3*sqrt(often) + n + i*3.)), wide = .006 + .020*there*there*vn3(p*5. + n);
  there = smoothstep(.30, .55, there)*fade; return there*vec2(1. - smoothstep(wide*.4, wide*1.3, f/often*1.6), 1. - smoothstep(0., .16, f)); }
vec4 calcite(vec3 q){
  vec3 p = q/62. + uSeed; p.xy = mat2(.87, .50, -.50, .87)*p.xy;
  vec3 w = vec3(fbm(p*1.15), fbm(p*1.15 + 17.3), fbm(p*1.15 + 41.7)) - .5;
  float s = p.y*1.25 + w.x*3.4 + w.y*.9;
  float band = layer(s*4.)*.46 + layer(s*11.)*.32 + layer(s*29.)*.22;
  float cloud = smoothstep(.34, .70, fbm(p*1.7 + w*2.4 + 9.));
  vec2 a = crack(p, w, vec3(.50, .86, .30), 1.35, 3.), b = crack(p, w.yzx, vec3(-.80, .55, .42), 2.1, 40.), c = crack(p, w.zxy, vec3(.93, .25, -.35), 4.6, 80.);
  float vein = a.x + b.x*.7 + c.x*.38, smoke = a.y*.8 + b.y*.45;
  return vec4(clamp(band*.62 + cloud*.52 - .10, 0., 1.), clamp(vein, 0., 1.), clamp(smoke, 0., 1.), clamp(.5 + w.z*1.6, 0., 1.));
}`;

const SHAPES = NOISE + `
in vec2 uv; out vec4 o; uniform sampler2D sSeeds; uniform vec2 uGrid, uCount; uniform float uCell;
// Which piece is this? Pieces are the regions nearest to scattered seeds, with their borders roughened. r, g: number, b: distance to the next.
void main(){ vec2 p = uv*uGrid;
  vec2 a = p + (vec2(vn(p*.42), vn(p*.42 + 40.)) - .5)*3.4 + (vec2(vn(p*1.5 + 9.), vn(p*1.5 + 60.)) - .5)*1.2 + (vec2(vn(p*4.6 + 9.), vn(p*4.6 + 60.)) - .5)*.42;
  ivec2 c = ivec2(floor(a/uCell + 1.)); float A = 1e9, B = 1e9, id = 0.;
  for (int pass = 0; pass < 2; pass++) for (int j = -2; j <= 2; j++) for (int i = -2; i <= 2; i++) {
    ivec2 k = c + ivec2(i, j); if (k.x < 0 || k.y < 0 || k.x >= int(uCount.x) || k.y >= int(uCount.y)) continue;
    vec3 s = texelFetch(sSeeds, k, 0).xyz; float d = distance(a, s.xy);
    if (pass == 0) { if (d < A) { A = d; id = s.z; } } else if (s.z != id && d < B) B = d; }
  o = vec4(mod(id, 256.)/255., floor(id/256.)/255., clamp((B - A)*.25, 0., 1.), 1.); }`;

export const SOURCES = {
  body: [QUAD, CALCITE + `in vec2 uv; out vec4 o; uniform float uZ; void main(){ o = calcite(vec3(uv*uGrid, uZ)); }`],
  // The face, finer: r cloud, g hairline veins, b grain of the crystals, a the faint unevenness of the polish.
  face: [QUAD, CALCITE + `in vec2 uv; out vec4 o; void main(){ vec2 p = uv*uGrid; vec4 c = calcite(vec3(p, 0.));
    float grain = 0., near = 9.; { vec2 g = p*1.5 + vec2(vn(p*2.), vn(p*2. + 30.)), k = floor(g); float A = 9., B = 9., id = 0.;     // interlocking crystals
      for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) { vec2 q = k + vec2(i, j); float d = distance(g, q + vec2(h1(q + 3.), h1(q + 71.))); if (d < A) { B = A; A = d; id = h1(q + 13.); } else if (d < B) B = d; }
      grain = id*.75 + .25*smoothstep(0., .25, B - A); }
    float scratch = vn(vec2(dot(p, vec2(.94, .34))*.22, dot(p, vec2(-.34, .94))*7.)), pit = smoothstep(.80, .90, vn(p*2.6 + 200.))*smoothstep(.5, .7, vn(p*.2 + 10.));
    o = vec4(c.r, max(c.g, c.b*.35), grain, clamp(.80*vn(p*.35 + 5.) + .06*scratch + .06*vn(p*6.) - pit*.4, 0., 1.)); }`],
  shapes: [QUAD, SHAPES],
};

const random = s => () => { s |= 0; s = s + 0x6d2b79f5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };

// GW x GH: the window in whole dots.
export async function quarry(gl, P, bin, GW, GH, seed) {
  const fit = Math.sqrt(1024 * 640 / (GW * GH)), BW = Math.round(GW * fit * .8), BH = Math.round(GH * fit * .8), FW = Math.round(GW * fit * 1.8), FH = Math.round(GH * fit * 1.8);
  const r = random(seed * 7919 + 11), noise = { sNoise: bin.noise(false, r), sNoise3: bin.noise(true, r) }, grid = { ...noise, uGrid: [GW, GH], uSeed: 3.7 + seed % 97 * 1.31 }; await pause();
  gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND);
  const body = bin.texture(BW, BH, { layers: DEPTHS, levels: 5 }), face = bin.texture(FW, FH, { levels: 7 });
  for (let i = 0; i < DEPTHS; i++) {                     // the slices are spread over more depth than the slab has: light in stone wanders
    bin.target(body, { layer: i }).begin(); P.body.use(grid, { uZ: (i + .5) / DEPTHS * 26 }); cover(gl); gl.flush(); await pause();
  }
  body.mips();
  const faceT = bin.target(face), strips = 6;
  for (let i = 0; i < strips; i++) {
    faceT.begin(); gl.enable(gl.SCISSOR_TEST); gl.scissor(0, FH * i / strips | 0, FW, Math.ceil(FH / strips) + 1);
    P.face.use(grid); cover(gl); gl.disable(gl.SCISSOR_TEST); gl.flush(); await pause();
  }
  face.mips();

  // Seeds on a shaken grid, some joined to a neighbour so that the pieces differ in size and shape.
  const nx = Math.ceil(GW / CELL) + 2, ny = Math.ceil(GH / CELL) + 2, seeds = new Float32Array(nx * ny * 4), root = [];
  for (let k = 0; k < nx * ny; k++) {
    const q = r(), i = k % nx, j = k / nx | 0;
    root.push(q < .25 && i ? root[k - 1] : q < .46 && j ? root[k - nx] : k);
    seeds.set([(i - .5 + (r() - .5) * .95) * CELL, (j - .5 + (r() - .5) * .95) * CELL, root[k], 0], k * 4);
  }
  const seedT = bin.texture(nx, ny, { format: 'RGBA32F', nearest: true, data: seeds }), shapeOf = { sSeeds: seedT, uCount: [nx, ny], uCell: CELL };
  const shapes = bin.texture(GW * FINE, GH * FINE, { nearest: true });
  bin.target(shapes).begin(); P.shapes.use(grid, shapeOf); cover(gl); await pause();
  const S = 2, SW = GW * S, SH = GH * S; bin.target(bin.texture(SW, SH)).begin(); P.shapes.use(grid, shapeOf); cover(gl);
  const raw = await readBack(gl, SW, SH), count = nx * ny;
  const id = (x, y) => { const o = (y * SW + x) * 4; return raw[o] | raw[o + 1] << 8; };

  // What the page needs to know about each piece: its size, its box, its neighbours, and which piece each dot belongs to.
  const area = new Float32Array(count), box = new Float32Array(count * 4), near = Array.from({ length: count }, () => new Set()), cellOf = new Uint16Array(GW * GH);
  for (let c = 0; c < count; c++) box.set([1e9, 1e9, -1e9, -1e9], c * 4);
  for (let y = 0; y < SH; y++) {
    for (let x = 0; x < SW; x++) {
      const c = id(x, y), b = c * 4; area[c] += 1 / S / S;
      if (x / S < box[b]) box[b] = x / S; if (y / S < box[b + 1]) box[b + 1] = y / S;
      if ((x + 1) / S > box[b + 2]) box[b + 2] = (x + 1) / S; if ((y + 1) / S > box[b + 3]) box[b + 3] = (y + 1) / S;
      if (x + 1 < SW) { const n = id(x + 1, y); if (n !== c) { near[c].add(n); near[n].add(c); } }
      if (y + 1 < SH) { const n = id(x, y + 1); if (n !== c) { near[c].add(n); near[n].add(c); } }
      if (x % S === 1 && y % S === 1) cellOf[(y >> 1) * GW + (x >> 1)] = c;
    }
    if (y % 96 === 95) await pause();
  }
  for (let c = 0; c < count * 4; c++) box[c] += c & 2 ? .5 : -.5;
  return { noise, body, face, shapes, count, area, box, near: near.map(s => [...s]), cellOf, fine: FINE, random: r };
}
