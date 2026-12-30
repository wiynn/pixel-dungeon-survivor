/**
 * webgl.js - WebGL2 renderer built around one instanced sprite batch.
 *
 * Frame: scene buffer -> light buffer -> scene x light -> canvas.
 * The first two buffers are low resolution (one texel per game pixel); the last
 * step scales up by a whole number with nearest-neighbour sampling.
 */
import { buildAtlas } from './sprites.js';

// ---------- shaders ----------

/** Instanced sprite quad. Coordinates are game pixels with y pointing down. */
const SPRITE_VERT = `#version 300 es
layout(location = 0) in vec2 a_corner;  // 0..1 quad corner, shared by all sprites
layout(location = 1) in vec4 a_rect;    // x, y, width, height
layout(location = 2) in vec4 a_uv;      // atlas x, y, width, height (negative width = flipped)
layout(location = 3) in vec4 a_color;   // tint and alpha
layout(location = 4) in vec2 a_misc;    // rotation, flash amount
uniform vec2 u_view;
uniform vec2 u_atlas;
out vec2 v_uv;
out vec2 v_local;
out vec4 v_color;
out float v_flash;
void main() {
  vec2 p = (a_corner - 0.5) * a_rect.zw;
  float s = sin(a_misc.x), c = cos(a_misc.x);
  p = vec2(p.x * c - p.y * s, p.x * s + p.y * c) + a_rect.xy + a_rect.zw * 0.5;
  vec2 clip = p / u_view * 2.0 - 1.0;
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
  v_uv = (a_uv.xy + a_corner * a_uv.zw) / u_atlas;
  v_local = a_corner * 2.0 - 1.0;
  v_color = a_color;
  v_flash = a_misc.y;
}`;

/** Textured sprite with tint; v_flash blends it towards white (hit-flash). */
const SPRITE_FRAG = `#version 300 es
precision mediump float;
uniform sampler2D u_tex;
in vec2 v_uv;
in vec4 v_color;
in float v_flash;
out vec4 o_color;
void main() {
  vec4 t = texture(u_tex, v_uv) * v_color;
  if (t.a < 0.01) discard;
  o_color = vec4(mix(t.rgb, vec3(1.0), v_flash), t.a);
}`;

/** Soft radial light, added into the light buffer. */
const LIGHT_FRAG = `#version 300 es
precision mediump float;
in vec2 v_local;
in vec4 v_color;
out vec4 o_color;
void main() {
  float f = clamp(1.0 - length(v_local), 0.0, 1.0);
  o_color = vec4(v_color.rgb, v_color.a * f * f * (3.0 - 2.0 * f));
}`;

/** One triangle that covers the whole screen; needs no vertex buffer. */
const SCREEN_VERT = `#version 300 es
out vec2 v_uv;
void main() {
  v_uv = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(v_uv * 2.0 - 1.0, 0.0, 1.0);
}`;

/**
 * Scene x light, upscaled to the canvas. Light is cut into bands whose edges are
 * broken up with a 4x4 Bayer matrix, so it looks like dithered pixel art.
 */
const COMPOSITE_FRAG = `#version 300 es
precision highp float;
uniform sampler2D u_scene;
uniform sampler2D u_light;
uniform vec2 u_view;
uniform vec2 u_camera;   // keeps the dither pattern fixed to the floor
uniform float u_hurt;    // red edge glow, 0..1
uniform float u_grey;    // desaturation, 0..1
in vec2 v_uv;
out vec4 o_color;
const float BAYER[16] = float[16](
   0.0,  8.0,  2.0, 10.0,  12.0, 4.0, 14.0,  6.0,
   3.0, 11.0,  1.0,  9.0,  15.0, 7.0, 13.0,  5.0);
void main() {
  vec2 pixel = floor(vec2(v_uv.x, 1.0 - v_uv.y) * u_view);   // game pixel under this fragment
  ivec2 cell = ivec2(mod(pixel + u_camera, 4.0));
  float threshold = (BAYER[cell.y * 4 + cell.x] + 0.5) / 16.0;

  vec3 light = floor(texture(u_light, v_uv).rgb * 9.0 + threshold) / 9.0;
  vec3 color = texture(u_scene, v_uv).rgb * light * 1.15;

  float edge = smoothstep(0.55, 1.1, length((pixel + 0.5) / u_view * 2.0 - 1.0));
  edge = floor(edge * 5.0 + threshold) / 5.0;
  color = mix(color, vec3(0.75, 0.05, 0.12), edge * u_hurt);
  color = mix(color, vec3(dot(color, vec3(0.3, 0.59, 0.11))), u_grey);
  o_color = vec4(color, 1.0);
}`;

// ---------- renderer ----------

const FLOATS = 14;             // floats per sprite instance
const MAX_SPRITES = 4096;      // the batch flushes itself when full

const colorCache = new Map();
/** '#rrggbb' -> [r, g, b] in 0..1. */
function rgb(hex) {
  if (!colorCache.has(hex)) colorCache.set(hex, [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255));
  return colorCache.get(hex);
}

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.gl = canvas.getContext('webgl2', { alpha: false, antialias: false });
    if (!this.gl) throw new Error('WebGL2 is not available');
    this.data = new Float32Array(MAX_SPRITES * FLOATS);
    this.count = 0;
    this.lost = false;
    // The GPU may drop the context (driver reset, sleep). Rebuild when it returns.
    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.lost = true; });
    canvas.addEventListener('webglcontextrestored', () => { this.lost = false; this.init(); });
    this.init();
  }

  init() {
    const { gl } = this;
    this.spriteProgram = this.createProgram(SPRITE_VERT, SPRITE_FRAG);
    this.lightProgram = this.createProgram(SPRITE_VERT, LIGHT_FRAG);
    this.compositeProgram = this.createProgram(SCREEN_VERT, COMPOSITE_FRAG);

    const { canvas, sprites } = buildAtlas();
    this.sprites = sprites;
    this.atlasSize = canvas.width;
    this.atlas = this.createTexture();
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, canvas);

    this.createBuffers();
    this.emptyVao = gl.createVertexArray();
    this.scene = this.light = null;
    this.resize();
  }

  createProgram(vertSource, fragSource) {
    const { gl } = this;
    const program = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, vertSource], [gl.FRAGMENT_SHADER, fragSource]]) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
    const uniforms = {};
    for (let i = 0; i < gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS); i++) {
      const { name } = gl.getActiveUniform(program, i);
      uniforms[name] = gl.getUniformLocation(program, name);
    }
    return { program, uniforms };
  }

  /** Creates and binds a texture with NEAREST filtering: the key to crisp pixels. */
  createTexture() {
    const { gl } = this;
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return texture;
  }

  /** Off-screen buffer; replaces `old` if given. */
  createTarget(old) {
    const { gl } = this;
    if (old) { gl.deleteFramebuffer(old.framebuffer); gl.deleteTexture(old.texture); }
    const texture = this.createTexture();
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, this.width, this.height);
    const framebuffer = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    return { texture, framebuffer };
  }

  createBuffers() {
    const { gl } = this;
    this.vao = gl.createVertexArray();
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    this.instances = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.instances);
    gl.bufferData(gl.ARRAY_BUFFER, this.data.byteLength, gl.DYNAMIC_DRAW);
    let offset = 0;
    [4, 4, 4, 2].forEach((size, i) => {          // rect, uv, colour, misc
      gl.enableVertexAttribArray(i + 1);
      gl.vertexAttribPointer(i + 1, size, gl.FLOAT, false, FLOATS * 4, offset);
      gl.vertexAttribDivisor(i + 1, 1);          // advance once per sprite, not per vertex
      offset += size * 4;
    });
  }

  /**
   * Uses the largest whole-number scale that still shows at least 360x200 game
   * pixels (320x180 in small windows), then widens the view to fill the window.
   */
  resize() {
    const dpr = window.devicePixelRatio || 1;
    const w = Math.max(1, Math.round(window.innerWidth * dpr));
    const h = Math.max(1, Math.round(window.innerHeight * dpr));
    let scale = Math.floor(Math.min(w / 360, h / 200));
    if (scale < 2) scale = Math.max(1, Math.floor(Math.min(w / 320, h / 180)));
    this.width = Math.ceil(w / scale);
    this.height = Math.ceil(h / scale);
    this.pixelSize = scale / dpr;                // one game pixel in CSS pixels
    this.canvas.width = this.width * scale;
    this.canvas.height = this.height * scale;
    this.canvas.style.width = this.width * this.pixelSize + 'px';
    this.canvas.style.height = this.height * this.pixelSize + 'px';
    this.scene = this.createTarget(this.scene);
    this.light = this.createTarget(this.light);
  }

  // ---------- frame passes ----------

  /** Pass 1: draw the world. `camera` is the top-left corner of the view. */
  begin(camera) {
    this.camera = camera;
    this.startBatch(this.scene, this.spriteProgram, [0.04, 0.035, 0.07]);
    this.gl.blendFunc(this.gl.SRC_ALPHA, this.gl.ONE_MINUS_SRC_ALPHA);
  }

  /** Pass 2: ambient light plus additive radial lights ({x, y, radius, color, power}). */
  drawLights(lights, ambient) {
    this.flush();
    this.startBatch(this.light, this.lightProgram, ambient);
    this.gl.blendFunc(this.gl.SRC_ALPHA, this.gl.ONE);
    for (const { x, y, radius, color, power } of lights) {
      this.push(Math.round(x - radius), Math.round(y - radius), radius * 2, radius * 2, 0, 0, 0, 0, rgb(color), power, 0, 0);
    }
    this.flush();
  }

  /** Pass 3: combine and upscale to the canvas. */
  present({ hurt, grey }) {
    const { gl } = this;
    const { program, uniforms: u } = this.compositeProgram;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.disable(gl.BLEND);
    gl.useProgram(program);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.light.texture);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.scene.texture);
    gl.uniform1i(u.u_scene, 0);
    gl.uniform1i(u.u_light, 1);
    gl.uniform2f(u.u_view, this.width, this.height);
    gl.uniform2f(u.u_camera, this.camera.x, this.camera.y);
    gl.uniform1f(u.u_hurt, hurt);
    gl.uniform1f(u.u_grey, grey);
    gl.bindVertexArray(this.emptyVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  startBatch(target, { program, uniforms }, [r, g, b]) {
    const { gl } = this;
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
    gl.viewport(0, 0, this.width, this.height);
    gl.clearColor(r, g, b, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.useProgram(program);
    gl.uniform2f(uniforms.u_view, this.width, this.height);
    if (uniforms.u_atlas) gl.uniform2f(uniforms.u_atlas, this.atlasSize, this.atlasSize);
    gl.bindTexture(gl.TEXTURE_2D, this.atlas);
    gl.bindVertexArray(this.vao);
  }

  // ---------- sprite batch ----------

  push(x, y, w, h, u, v, uw, vh, [r, g, b], alpha, rotation, flash) {
    if (this.count === MAX_SPRITES) this.flush();
    this.data.set([x - this.camera.x, y - this.camera.y, w, h, u, v, uw, vh, r, g, b, alpha, rotation, flash],
      this.count++ * FLOATS);
  }

  /** Sends all queued sprites to the GPU in one instanced draw call. */
  flush() {
    const { gl } = this;
    if (!this.count) return;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.instances);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.data, 0, this.count * FLOATS);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.count);
    this.count = 0;
  }

  /** Draws a sprite centred on (x, y), snapped to whole pixels. */
  sprite(name, x, y, { flip = false, rotation = 0, flash = 0, tint = '#ffffff', alpha = 1, scale = 1 } = {}) {
    const s = this.sprites[name];
    const w = s.w * scale;
    const h = s.h * scale;
    this.push(Math.round(x - w / 2), Math.round(y - h / 2), w, h,
      flip ? s.x + s.w : s.x, s.y, flip ? -s.w : s.w, s.h, rgb(tint), alpha, rotation, flash);
  }

  /** Solid rectangle from its top-left corner. */
  rect(x, y, w, h, color, alpha = 1) {
    const s = this.sprites.pixel;
    this.push(Math.round(x), Math.round(y), w, h, s.x, s.y, 1, 1, rgb(color), alpha, 0, 0);
  }

  /** Centred number with a shadow, for damage pop-ups (digits and + only). */
  number(text, x, y, color) {
    const left = x - (text.length - 1) * 3;
    [...text].forEach((ch, i) => {
      this.sprite('glyph' + ch, left + i * 6 + 1, y + 1, { tint: '#0b0912' });
      this.sprite('glyph' + ch, left + i * 6, y, { tint: color });
    });
  }
}
