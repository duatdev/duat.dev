// The drawing programs of the chip view. Sizes are in device pixels, so thin lines stay sharp at any zoom.

const COMMON = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D;
uniform vec4 u_cam;      // world -> device px: scale, x, y, css pixel size
uniform vec2 u_res;
uniform sampler2D u_nets;   // per net: value, live glow, wrong
uniform sampler2D u_wave;   // per net: when the front enters, how long it takes to cross, strength
uniform float u_detail;     // 0 whole chip .. 1 zoomed in
uniform float u_time;       // seconds since the shock
uniform float u_mode;       // 0 break, 1 heal
const vec3 GROUND = vec3(.0784, .1373, .4157), PALE = vec3(.925, .935, .91), LIVE = vec3(.435, .89, .824), GOLD = vec3(.961, .725, .227), HOT = vec3(1., .478, .235), RED = vec3(.886, .275, .165);
vec4 cellOf(sampler2D t, int i) { return texelFetch(t, ivec2(i & 63, i >> 6), 0); }
// What a wire or gate looks like some time after the front has passed it. rgb and strength.
vec4 burn(float age, float power) {
  if (age < 0. || power <= 0.) return vec4(0.);
  if (u_mode > .5) return vec4(mix(PALE, LIVE, smoothstep(0., .08, age)), power * (1. - smoothstep(.05, .5, age)));
  if (power > .6) return vec4(mix(mix(vec3(1., .985, .94), HOT, smoothstep(.03, .15, age)), RED, smoothstep(.14, .42, age)), 1. - smoothstep(.3, 1.15, age));
  return vec4(mix(HOT, RED, smoothstep(.0, .12, age)), power * 1.7 * (1. - smoothstep(.02, .42, age)));
}
`;

export const wireVert = COMMON + `
layout(location=0) in vec4 a_seg;
layout(location=1) in vec4 a_net;   // net, distance at each end (0..1 of the wire), kind: 0 pin, 1 channel, 2 trunk, 3 joint
uniform int u_pass;                 // 0 quiet, 1 live, 2 wave, 3 picked, 4 wrong, 5 edge of the path, 6 path
uniform float u_line; uniform float u_hot;
uniform ivec4 u_pick;               // selected gate's output and inputs, hovered gate's output
uniform float u_draw;               // how much of a path has been drawn
out float v_n; out float v_d; flat out float v_half; flat out vec4 v_col; flat out vec4 v_wave;
void main() {
  int net = int(a_net.x + .5);
  vec4 s = cellOf(u_nets, net); float w = u_line, css = u_cam.w; bool joint = a_net.w > 2.5;
  v_col = vec4(0.); v_wave = vec4(0.); bool on = true;
  if (u_pass == 0) {
    vec3 rest = vec3(.34, .46, .88), one = mix(rest, LIVE, .85), zero = vec3(.33, .43, .80);
    v_col = vec4(mix(rest, s.r > .5 ? one : zero, u_detail), mix(min(.36, .17 + .09 * css), s.r > .5 ? .95 : .7, u_detail));
    on = !joint || u_detail > .02;
  } else if (u_pass == 1) { on = s.g > .02; v_col = vec4(LIVE, s.g * s.g * mix(.5, .9, u_detail)); w += .5 * css * u_detail; }
  else if (u_pass == 2) { v_wave = cellOf(u_wave, net); on = v_wave.z > 0. && u_time > v_wave.x && u_time < v_wave.x + v_wave.y + 1.2; w = u_hot * (v_wave.z > .6 ? 1. : .55); }
  else if (u_pass == 3) {
    if (net == u_pick.x) v_col = vec4(GOLD, 1.); else if (net == u_pick.y || net == u_pick.z) v_col = vec4(mix(GOLD, PALE, .25), .6); else if (net == u_pick.w) v_col = vec4(PALE, .75); else on = false;
    w = max(u_line, css) * (net == u_pick.x ? 1.5 : 1.);
  } else if (u_pass == 4) { on = s.b > .5; v_col = vec4(RED, .62 * u_draw); w = max(u_line, u_hot * .4); }
  else { v_col = vec4(1.); w = max(u_hot * 1.15, css * 2.6) + (u_pass == 5 ? 3. * css : 0.); }
  if (joint && u_pass != 0) on = on && u_detail > .02;
  if (!on) { gl_Position = vec4(2., 2., 2., 1.); return; }
  vec2 a = a_seg.xy * u_cam.x + u_cam.yz, b = a_seg.zw * u_cam.x + u_cam.yz;
  bool flat_ = abs(b.y - a.y) < abs(b.x - a.x);
  w = max(1., w);
  // A line one or two pixels wide only looks sharp when it sits exactly on the pixel grid.
  float r = w < 2.5 ? floor(w + .5) : w; float o = mod(r, 2.) < .5 ? 0. : .5; if (w < 2.5) { if (flat_) { float y = floor(a.y) + o; a.y = y; b.y = y; } else { float x = floor(a.x) + o; a.x = x; b.x = x; } }
  v_half = r * .5; if (joint) v_half = r * 1.15 + css * .8 * u_detail;
  vec2 dir = joint ? vec2(1., 0.) : normalize(b - a + vec2(1e-6, 0.)), nor = vec2(-dir.y, dir.x);
  float along = float(gl_VertexID & 1), side = float(gl_VertexID >> 1) * 2. - 1.;
  vec2 p = mix(a, b, along) + dir * (along * 2. - 1.) * v_half + nor * side * (v_half + 1.);
  v_n = side * (v_half + 1.); v_d = mix(a_net.y, a_net.z, along);
  gl_Position = vec4(p / u_res * vec2(2., -2.) + vec2(-1., 1.), 0., 1.);
}`;

export const wireFrag = COMMON + `
in float v_n; in float v_d; flat in float v_half; flat in vec4 v_col; flat in vec4 v_wave;
uniform int u_pass; uniform float u_draw;
out vec4 o;
void main() {
  float h = v_half; vec4 c = v_col;
  if (u_pass == 2) {
    float age = u_time - (v_wave.x + v_wave.y * clamp(v_d, 0., 1.));
    c = burn(age, v_wave.z);
    if (v_wave.z > .6) h *= mix(1., .42, smoothstep(.02, .3, age));           // fat at the front, thin behind it
  } else if (u_pass > 4) {
    float behind = u_draw - v_d; if (behind < 0.) discard;
    float core = clamp(h * .5 + .5 - abs(v_n), 0., 1.);
    c = vec4(u_pass == 5 ? GROUND * .5 : mix(HOT, vec3(1., .95, .86), max(core, 1. - smoothstep(0., .12, behind))), 1.);   // a dark edge keeps the path clear of the wires beside it
  }
  float a = c.a * clamp(h + .5 - abs(v_n), 0., 1.);
  if (a < .004) discard;
  o = vec4(c.rgb * a, a);
}`;

export const cellVert = COMMON + `
layout(location=0) in vec4 a_box;
layout(location=1) in vec4 a_info;  // cell, kind: 0 nand, 1 nand with both pins on one wire, 2 flip-flop; input nets
layout(location=2) in vec2 a_more;  // output net, band shade
uniform sampler2D u_cells;          // per cell: harm (0 = unknown), on the path, stuck value
uniform sampler2D u_hits;           // per cell: when the front arrives, strength
uniform float u_harm; uniform float u_dim; uniform float u_draw;
out vec2 v_p; flat out vec2 v_size; flat out vec4 v_kind; flat out vec4 v_fill; flat out vec4 v_edge; flat out vec4 v_hit;
void main() {
  int id = int(a_info.x + .5);
  vec4 net = cellOf(u_nets, int(a_more.x + .5)), me = cellOf(u_cells, id), hit = cellOf(u_hits, id);
  float css = u_cam.w, bit = step(.5, net.r), ff = step(1.5, a_info.y);
  vec2 size = a_box.zw * u_cam.x, mid = a_box.xy * u_cam.x + u_cam.yz;
  v_hit = burn(u_time - hit.x, hit.y);
  float age = u_time - hit.x, onPath = step(.5, me.g);
  float pop = hit.y > .6 && age > 0. ? 1. + .5 * exp(-age * 9.) : 1.;
  vec2 draw = size * pop;
  if (onPath > .5) draw *= mix(1., max(1., 9.5 * css / size.y), u_draw);
  v_size = draw; v_kind = vec4(a_info.y, bit, net.g * net.g, onPath);
  // At rest a gate giving 1 is a filled mark and a gate giving 0 a hollow one.
  vec3 line = mix(vec3(.44, .54, .90), vec3(.80, .85, .96), .7 * bit + ff * .3), body = mix(vec3(.10, .17, .48), vec3(.50, .585, .875), bit);
  if (ff > .5) body = vec3(.066, .115, .355);
  body = mix(body, LIVE, v_kind.z * .8 * (1. - ff)); line = mix(line, LIVE, v_kind.z * .9);
  if (u_harm > 0.) {
    vec3 h = me.r <= 0. ? GROUND * 1.12 : mix(mix(vec3(.21, .29, .66), vec3(.62, .40, .52), smoothstep(0., .45, me.r)), vec3(.97, .60, .42), smoothstep(.4, 1., me.r));
    body = mix(body, h, u_harm); line = mix(line, me.r <= 0. ? vec3(.33, .42, .74) : mix(h, PALE, .25), u_harm);
  }
  body = mix(GROUND, body, u_dim); line = mix(GROUND, line, u_dim);
  if (net.b > .5) { body = mix(body, RED * .62, u_draw); line = mix(line, RED * .9, u_draw); }
  if (onPath > .5) { body = mix(body, HOT, u_draw); line = mix(line, vec3(1., .93, .82), u_draw); }
  body = mix(body, v_hit.rgb, v_hit.a); line = mix(line, v_hit.rgb, v_hit.a);
  v_fill = vec4(body, 1.); v_edge = vec4(line, 1.);
  vec2 c = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2. - 1., pad = draw * .5 + 1.5;
  v_p = c * pad;
  vec2 at = pop == 1. ? floor(mid) + .5 : mid;
  gl_Position = vec4((at + v_p) / u_res * vec2(2., -2.) + vec2(-1., 1.), 0., 1.);
}`;

export const SHAPES = `
float box(vec2 p, vec2 h, float r) { vec2 q = abs(p) - h + r; return length(max(q, 0.)) + min(max(q.x, q.y), 0.) - r; }
// A NAND body hanging from its flat top: straight sides, round below. y down, a = half width.
float petal(vec2 p, float a, float top, float turn, float low) {
  float upper = max(abs(p.x) - a, top - p.y);
  if (p.y < turn) return upper;
  vec2 r = vec2(a, low - turn), q = vec2(p.x, p.y - turn); float k = length(q / r);
  return k < .001 ? -min(r.x, r.y) : k * (k - 1.) / length(q / (r * r));
}
float digit(vec2 p, float h, float one) {       // h = half height, returns distance to a drawn 0 or 1
  float t = h * .17;
  if (one > .5) return min(box(p - vec2(h * .06, 0.), vec2(t * .5, h), 0.), max(abs(dot(p - vec2(-h * .16, -h * .74), vec2(.64, .77))) - t * .5, box(p - vec2(-h * .16, -h * .74), vec2(h * .28, h * .28), 0.)));
  vec2 r = vec2(h * .52, h); float k = length(p / r); if (k < .3) return h; return abs(k * (k - 1.) / max(length(p / (r * r)), 1e-4) + t * .5) - t * .5;
}
float cover(float d) { return clamp(.5 - d, 0., 1.); }
`;

export const cellFrag = COMMON + SHAPES + `
in vec2 v_p; flat in vec2 v_size; flat in vec4 v_kind; flat in vec4 v_fill; flat in vec4 v_edge; flat in vec4 v_hit;
out vec4 o;
uniform float u_dim;
vec4 lay(vec4 under, vec3 c, float k) { return vec4(c * k, k) + under * (1. - k); }
void main() {
  vec2 p = v_p, h = v_size * .5; float css = u_cam.w, fine = smoothstep(9., 24., v_size.y), line = max(1., min(v_size.y * .045, 1.7 * css));
  vec4 c = vec4(0.);
  if (v_kind.x > 1.5) {                              // flip-flop: a tile holding a disc (1) or a ring (0)
    float tile = box(p, h - .5, h.x * .16), r = h.x * .56, big = smoothstep(26., 44., v_size.y / css);
    c = lay(c, v_fill.rgb, cover(tile)); c = lay(c, v_edge.rgb, cover(abs(tile + line * .5) - line * .5) * .9);
    float d = length(p), ring = abs(d - r + line * .6) - line * .6;
    vec3 held = mix(GROUND, mix(PALE, LIVE, .35 + .65 * v_kind.z), u_dim); held = mix(held, v_hit.rgb, v_hit.a);
    c = lay(c, v_kind.y > .5 ? held : mix(v_fill.rgb, v_edge.rgb, .62 + .38 * v_kind.z), cover(v_kind.y > .5 ? d - r : ring));
    c = lay(c, v_kind.y > .5 ? v_fill.rgb : v_edge.rgb, cover(digit(p, h.x * .27, v_kind.y)) * big);
    vec2 k = p - vec2(-h.x, h.y * .62); float tick = max(abs(k.y) + k.x - h.x * .2, -k.x);   // the clock input
    c = lay(c, v_edge.rgb, cover(abs(tick + line * .5) - line * .5) * big * cover(-k.x - 0.));
  } else {
    float leg = h.y * .22 * fine, bub = h.y * .15 * fine, low = h.y - bub * 2.;
    float d = petal(p, h.x * mix(1., .92, fine), -h.y + leg, -h.y * .12, low);
    if (fine > 0.) { float b = length(p - vec2(0., h.y - bub)) - bub; c = lay(c, v_edge.rgb, cover(b) * fine); c = lay(c, v_fill.rgb, cover(b + line) * fine); }
    c = lay(c, v_fill.rgb, cover(d)); c = lay(c, v_edge.rgb, cover(abs(d + line * .5) - line * .5));
  }
  if (c.a < .004) discard;
  o = c;
}`;

// Marks that must be found at any zoom: broken gates, the selected gate, the gate under the pointer, and one ring per blow.
export const markVert = COMMON + `
layout(location=0) in vec4 a_box; layout(location=1) in vec4 a_mark; // kind: 0 hover, 1 selected, 2 broken, 3 ring; stuck value; age; flip-flop
out vec2 v_p; flat out vec2 v_half; flat out vec4 v_mark;
void main() {
  float css = u_cam.w, kind = a_mark.x; vec2 size = a_box.zw * u_cam.x, mid = a_box.xy * u_cam.x + u_cam.yz;
  if (kind == 2.) size *= max(1., 16. * css / size.y);
  else if (kind < 2.) { if (a_mark.y > .5) size *= max(1., 17. * css / size.y); size = max(size + 8. * css, vec2(13. * css)); }
  v_half = size * .5; v_mark = a_mark;
  vec2 pad = kind == 3. ? vec2(size.y * .5 + 90. * css) : v_half * 1.9 + 6. * css;
  v_p = (vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2. - 1.) * pad;
  gl_Position = vec4((mid + v_p) / u_res * vec2(2., -2.) + vec2(-1., 1.), 0., 1.);
}`;

export const markFrag = COMMON + SHAPES + `
in vec2 v_p; flat in vec2 v_half; flat in vec4 v_mark;
out vec4 o;
vec4 lay(vec4 under, vec3 c, float k) { return vec4(c * k, k) + under * (1. - k); }
float zig(float y) { return (abs(fract(y * 1.5 + .25) - .5) - .25) * .62; }   // the line a crack follows, across -1..1
void main() {
  float css = u_cam.w, kind = v_mark.x, age = v_mark.z; vec4 c = vec4(0.); vec2 h = v_half, p = v_p;
  if (kind < 1.5) {
    float d = box(p, h, min(h.x, h.y) * .3), w = (kind < .5 ? 1. : 1.8) * css;
    c = lay(c, GROUND, cover(abs(d) - w * .5 - 1.2 * css) * .8);
    c = lay(c, kind < .5 ? PALE : GOLD, cover(abs(d) - w * .5));
  } else if (kind < 2.5) {
    float shut = u_mode > .5 ? clamp(age / .2, 0., 1.) : 0., hit = u_mode < .5 ? exp(-age * 11.) : 0.;
    p /= 1. + .8 * hit;
    float run = u_mode < .5 ? smoothstep(0., .09, age) * 2.4 - 1.2 : 1.2, side = p.x / h.x > zig(p.y / h.y) ? 1. : -1.;
    float open = (.10 + .22 * exp(-age * 7.) * step(.02, age)) * (1. - shut);
    vec2 q = p; q.x -= side * open * h.x * .8; q.y -= side * open * h.y * .45;
    float near = smoothstep(24., 40., h.y * 2. / css), tip = h.y * (1. - .30 * near), cap = -h.y * (1. - .22 * near);
    float d = v_mark.w > .5 ? box(q, h * .96, h.x * .16) : petal(q, h.x, cap, -h.y * .12, tip);
    float gap = (abs(p.x / h.x - zig(p.y / h.y)) - open * .75) * h.x * .8; gap = p.y / h.y < run ? gap : 9.;
    float body = max(d, -gap), key = 1.6 * css;
    float halo = (v_mark.w > .5 ? box(p, h * (1. + open * .8), h.x * .2) : petal(p, h.x * (1. + open), cap - h.y * open * .4, -h.y * .12, tip + h.y * open * .4)) - key * 2.;
    vec3 red = mix(mix(RED, HOT, exp(-age * 3.)), vec3(1., .98, .92), exp(-age * 16.)); if (u_mode > .5) red = mix(RED, LIVE, shut);
    float fade = u_mode > .5 ? 1. - smoothstep(.25, .5, age) : 1.;
    c = lay(c, GROUND * .55, cover(halo) * fade); c = lay(c, PALE, cover(body - key) * fade); c = lay(c, red, cover(body) * fade);
    float big = smoothstep(26., 40., h.y * 2. / css);
    c = lay(c, vec3(1., .96, .9), cover(digit(p - vec2(h.x * .45, -h.y * .22), h.y * .27, v_mark.y)) * big * fade);
  } else {
    // one thin ring, square to the ruled lines, that opens fast and is gone
    float t = u_mode > .5 ? age / .55 : age / .34, r = mix(5., v_mark.y, 1. - pow(1. - clamp(t, 0., 1.), 3.)) * css + h.y, d = abs(abs(p.x) + abs(p.y) - r) * .7071;
    float w = mix(3.2, .6, clamp(t, 0., 1.)) * css, a = (1. - smoothstep(.35, 1., t)) * step(0., t);
    c = lay(c, u_mode > .5 ? LIVE : mix(vec3(1., .98, .92), HOT, smoothstep(.1, .6, t)), cover(d - w * .5) * a);
  }
  if (c.a < .004) discard;
  o = c;
}`;

export const flatVert = COMMON + `
layout(location=0) in vec4 a_box; layout(location=1) in vec4 a_col; // corner and size; colour. A negative size is a line that many css px thick
out vec4 v_col;
void main() {
  vec2 c = vec2(gl_VertexID & 1, gl_VertexID >> 1), a = a_box.xy * u_cam.x + u_cam.yz, s = a_box.zw * u_cam.x;
  if (a_box.w < 0.) { a.y = floor(a.y + .5); s.y = max(1., floor(-a_box.w * u_cam.w + .5)); }
  if (a_box.z < 0.) { a.x = floor(a.x + .5); s.x = max(1., floor(-a_box.z * u_cam.w + .5)); }
  v_col = a_col; gl_Position = vec4((a + s * c) / u_res * vec2(2., -2.) + vec2(-1., 1.), 0., 1.);
}`;
export const flatFrag = `#version 300 es
precision highp float; in vec4 v_col; out vec4 o; void main() { o = vec4(v_col.rgb * v_col.a, v_col.a); }`;

export const layerVert = `#version 300 es
precision highp float; uniform vec2 u_shift; out vec2 v_uv;
void main() { vec2 p = vec2(gl_VertexID & 1, gl_VertexID >> 1); v_uv = p + u_shift; gl_Position = vec4(p * 2. - 1., 0., 1.); }`;
export const layerFrag = `#version 300 es
precision highp float; uniform sampler2D u_layer; uniform float u_dim; in vec2 v_uv; out vec4 o;
void main() { o = vec4(mix(vec3(.0784, .1373, .4157), texture(u_layer, v_uv).rgb, u_dim), 1.); }`;
