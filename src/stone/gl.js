// The few WebGL2 helpers the stone needs, and nothing more.

const HEAD = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D; precision highp sampler2DArray; precision highp sampler3D;
`;
// One triangle strip that covers the target. No buffers: the corners come from the vertex number.
export const QUAD = 'out vec2 uv; void main(){ uv = vec2(gl_VertexID & 1, gl_VertexID >> 1); gl_Position = vec4(uv*2. - 1., 0., 1.); }';

// Checked on a canvas of our own first, so that a refusal leaves the caller's canvas free for a flat drawing.
export function context(canvas) {
  const options = { antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance' };
  const able = c => { const gl = c.getContext('webgl2', options); return gl && prepare(gl) ? gl : null; };
  const probe = document.createElement('canvas'), test = able(probe);
  if (!test) throw new Error('This browser has no WebGL2 that can draw in half floats');
  test.getExtension('WEBGL_lose_context')?.loseContext();
  const gl = able(canvas); if (!gl) throw new Error('WebGL2 was refused');
  return gl;
}
// Needed for every new context, and again when a lost one comes back.
export function prepare(gl) {
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); gl.pixelStorei(gl.PACK_ALIGNMENT, 1);
  const float = gl.getExtension('EXT_color_buffer_float'), half = gl.getExtension('EXT_color_buffer_half_float'); return !!(float || half);
}

export const pause = (ms = 0) => new Promise(done => setTimeout(done, ms));

// All programs are handed to the driver at once and collected as they come back, so the page stays alive meanwhile.
// sources: { name: [vertex, fragment] } -> { name: { use(values) } }
export async function programs(gl, sources) {
  const parallel = gl.getExtension('KHR_parallel_shader_compile'), started = {}, out = {};
  for (const [name, pair] of Object.entries(sources)) {
    const p = gl.createProgram();
    const shaders = pair.map((text, i) => {
      const s = gl.createShader(i ? gl.FRAGMENT_SHADER : gl.VERTEX_SHADER);
      gl.shaderSource(s, HEAD + text); gl.compileShader(s); gl.attachShader(p, s); return s;
    });
    gl.linkProgram(p); started[name] = { p, shaders };
    await pause();
  }
  gl.flush();
  for (const [name, { p, shaders }] of Object.entries(started)) {
    while (parallel && !gl.isContextLost() && !gl.getProgramParameter(p, parallel.COMPLETION_STATUS_KHR)) await pause(8);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(`${name}: ${shaders.map(s => gl.getShaderInfoLog(s)).join('')} ${gl.getProgramInfoLog(p)}`);
    shaders.forEach(s => gl.deleteShader(s));
    out[name] = wrap(gl, p); await pause();
  }
  return out;
}

// use({ uDim: [w, h], sStone: texture }) sets whatever this program knows by those names and ignores the rest.
function wrap(gl, p) {
  const set = { [gl.FLOAT]: 'uniform1f', [gl.FLOAT_VEC2]: 'uniform2f', [gl.FLOAT_VEC3]: 'uniform3f', [gl.FLOAT_VEC4]: 'uniform4f' };
  const list = [], n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); let units = 0;
  gl.useProgram(p);
  for (let i = 0; i < n; i++) {
    const a = gl.getActiveUniform(p, i), name = a.name.replace('[0]', ''), at = gl.getUniformLocation(p, a.name);
    if ([gl.SAMPLER_2D, gl.SAMPLER_2D_ARRAY, gl.SAMPLER_3D].includes(a.type)) {
      const unit = units++; gl.uniform1i(at, unit);
      list.push([name, v => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(v.kind, v.t); }]);
    } else {
      const f = set[a.type] || 'uniform1i', many = a.size > 1;
      list.push([name, v => many ? gl[f + 'v'](at, v) : typeof v === 'number' ? gl[f](at, v) : gl[f](at, ...v)]);
    }
  }
  return {
    use(...values) {
      gl.useProgram(p);
      for (const [name, put] of list) for (let i = values.length - 1; i >= 0; i--) if (values[i][name] !== undefined) { put(values[i][name]); break; }
    },
    remove() { gl.deleteProgram(p); },
  };
}

// Everything made for one size of window goes in a bin, and is thrown away together when the size changes.
export class Bin {
  constructor(gl) { this.gl = gl; this.junk = []; }
  keep(kind, thing) { this.junk.push([kind, thing]); return thing; }
  empty() { for (const [kind, thing] of this.junk) this.gl['delete' + kind](thing); this.junk = []; }

  texture(w, h, { format = 'RGBA8', nearest = false, levels = 1, layers = 0, data = null } = {}) {
    const gl = this.gl, kind = layers ? gl.TEXTURE_2D_ARRAY : gl.TEXTURE_2D, t = this.keep('Texture', gl.createTexture());
    const [layout, type, parts] = { RGBA8: [gl.RGBA, gl.UNSIGNED_BYTE, 4], R8: [gl.RED, gl.UNSIGNED_BYTE, 1], RGBA16F: [gl.RGBA, gl.HALF_FLOAT, 4], RGBA32F: [gl.RGBA, gl.FLOAT, 4] }[format];
    const all = levels === true ? 1 + Math.floor(Math.log2(Math.max(w, h))) : levels;
    gl.bindTexture(kind, t);
    if (layers) gl.texStorage3D(kind, all, gl[format], w, h, layers); else gl.texStorage2D(kind, all, gl[format], w, h);
    if (data) gl.texSubImage2D(kind, 0, 0, 0, w, h, layout, type, data);
    const smooth = nearest ? gl.NEAREST : gl.LINEAR;
    gl.texParameteri(kind, gl.TEXTURE_MAG_FILTER, smooth); gl.texParameteri(kind, gl.TEXTURE_MIN_FILTER, all > 1 ? gl.LINEAR_MIPMAP_LINEAR : smooth);
    gl.texParameteri(kind, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(kind, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return {
      t, kind, w, h,
      rows(data, from = 0, to = h) { gl.bindTexture(kind, t); gl.texSubImage2D(kind, 0, 0, from, w, to - from, layout, type, data, from * w * parts); },
      mips() { gl.bindTexture(kind, t); gl.generateMipmap(kind); },
    };
  }
  // Random numbers that wrap round, as a square (256) or a cube (64)
  noise(cube, random) {
    const gl = this.gl, kind = cube ? gl.TEXTURE_3D : gl.TEXTURE_2D, n = cube ? 64 : 256, t = this.keep('Texture', gl.createTexture()), data = Uint8Array.from({ length: cube ? n ** 3 : n * n }, () => random() * 256);
    gl.bindTexture(kind, t); if (cube) gl.texImage3D(kind, 0, gl.R8, n, n, n, 0, gl.RED, gl.UNSIGNED_BYTE, data); else gl.texImage2D(kind, 0, gl.R8, n, n, 0, gl.RED, gl.UNSIGNED_BYTE, data);
    gl.texParameteri(kind, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(kind, gl.TEXTURE_MAG_FILTER, gl.LINEAR);        // wrapping is what a new texture does unless told otherwise
    return { t, kind, w: n, h: n };
  }
  // Somewhere to draw. With depth, near things hide far ones; with samples, edges come out smooth and settle() finishes them.
  target(tex, { layer = -1, depth = false, samples = 0 } = {}) {
    const gl = this.gl, { w, h } = tex, FB = gl.FRAMEBUFFER, flat = this.keep('Framebuffer', gl.createFramebuffer());
    gl.bindFramebuffer(FB, flat);
    if (layer >= 0) gl.framebufferTextureLayer(FB, gl.COLOR_ATTACHMENT0, tex.t, 0, layer); else gl.framebufferTexture2D(FB, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex.t, 0);
    let draw = flat;
    const buffer = (format, where) => {
      const r = this.keep('Renderbuffer', gl.createRenderbuffer()); gl.bindRenderbuffer(gl.RENDERBUFFER, r);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, format, w, h); gl.framebufferRenderbuffer(FB, where, gl.RENDERBUFFER, r);
    };
    if (samples) { draw = this.keep('Framebuffer', gl.createFramebuffer()); gl.bindFramebuffer(FB, draw); buffer(gl.RGBA16F, gl.COLOR_ATTACHMENT0); }
    if (depth) buffer(gl.DEPTH_COMPONENT24, gl.DEPTH_ATTACHMENT);
    if (gl.checkFramebufferStatus(FB) !== gl.FRAMEBUFFER_COMPLETE && !gl.isContextLost()) throw new Error('This graphics driver refused a drawing surface');
    return {
      tex,
      copyTo(other) { gl.bindFramebuffer(gl.READ_FRAMEBUFFER, flat); other.into(); gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.NEAREST); },
      into() { gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, flat); },
      begin() { gl.bindFramebuffer(FB, draw); gl.viewport(0, 0, w, h); if (depth) { gl.depthMask(true); gl.clear(gl.DEPTH_BUFFER_BIT); } },
      settle() {
        if (depth) gl.invalidateFramebuffer(FB, [gl.DEPTH_ATTACHMENT]);
        if (!samples) return;
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER, draw); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, flat);
        gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
      },
    };
  }
  // attrs: { location: [data or byte length, size, divisor] }. Returns the buffers too, for the ones that change.
  mesh(attrs, index = null) {
    const gl = this.gl, vao = this.keep('VertexArray', gl.createVertexArray()), buffers = {};
    gl.bindVertexArray(vao);
    for (const [at, [data, size, every = 0]] of Object.entries(attrs)) {
      const b = buffers[at] = this.keep('Buffer', gl.createBuffer());
      gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, typeof data === 'number' ? gl.DYNAMIC_DRAW : gl.STATIC_DRAW);
      gl.enableVertexAttribArray(+at); gl.vertexAttribPointer(+at, size, gl.FLOAT, false, 0, 0); gl.vertexAttribDivisor(+at, every);
    }
    if (index) { gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.keep('Buffer', gl.createBuffer())); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, index, gl.STATIC_DRAW); }
    gl.bindVertexArray(null);
    return {
      buffers,
      put(at, data, from, count) { gl.bindBuffer(gl.ARRAY_BUFFER, buffers[at]); gl.bufferSubData(gl.ARRAY_BUFFER, from * 4, data, from, count); },
      points(copies) { if (copies) { gl.bindVertexArray(vao); gl.drawArraysInstanced(gl.POINTS, 0, 1, copies); gl.bindVertexArray(null); } },
      draw(copies) {
        if (!copies) return;
        gl.bindVertexArray(vao);
        if (index) gl.drawElementsInstanced(gl.TRIANGLES, index.length, gl.UNSIGNED_SHORT, 0, copies); else gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, copies);
        gl.bindVertexArray(null);
      },
    };
  }
}

export const cover = gl => gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

// Reads a target back without making the page wait for the graphics chip.
export async function readBack(gl, w, h) {
  const b = gl.createBuffer(), out = new Uint8Array(w * h * 4);
  gl.bindBuffer(gl.PIXEL_PACK_BUFFER, b); gl.bufferData(gl.PIXEL_PACK_BUFFER, out.length, gl.STREAM_READ);
  gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, 0);
  gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
  const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); gl.flush();
  for (let i = 0; i < 500 && gl.clientWaitSync(fence, 0, 0) === gl.TIMEOUT_EXPIRED; i++) await pause(4);
  gl.deleteSync(fence); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, b); gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, out);
  gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null); gl.deleteBuffer(b);
  return out;
}
