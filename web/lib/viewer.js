// 2D RTI viewer in WebGL2. Same math as relight.js' rgb shader and ios/RelightCam/Viewer/RTIMetalView.swift:
// color = Σ_j w_j(light) · (tex_j − bias_j) · scale_j. Drag to move the light; wheel or pinch to zoom.

import { weights } from './basis.js';

const VS = `#version 300 es
in vec2 p; out vec2 uv;
uniform vec2 vs; uniform vec2 is; uniform float zoom; uniform vec2 pan;
void main() {
  float sc = min(vs.x / is.x, vs.y / is.y) * zoom;
  vec2 half_ = is * sc / vs;
  uv = vec2(p.x * 0.5 + 0.5, 0.5 - p.y * 0.5);
  gl_Position = vec4(p * half_ + pan * 2.0 / vs * vec2(1, -1), 0, 1);
}`;

const FS = `#version 300 es
precision highp float; precision highp sampler2DArray;
in vec2 uv; out vec4 o;
uniform sampler2DArray planes; uniform sampler2D normals;
uniform int k; uniform int mode; uniform vec3 L; uniform float gain;
uniform float w[9]; uniform vec3 scl[9]; uniform vec3 bia[9];
void main() {
  vec3 nrgb = texture(normals, uv).rgb;
  vec3 n = normalize(nrgb * 2.0 - 1.0);
  if (mode == 3) { o = vec4(nrgb, 1); return; }
  if (mode == 2) { float d = max(dot(n, L), 0.0); o = vec4(vec3(0.04 + 0.92 * d), 1); return; }
  vec3 rgb = vec3(0);
  for (int j = 0; j < 9; j++) {
    if (j >= k) break;
    rgb += w[j] * (texture(planes, vec3(uv, float(j))).rgb - bia[j]) * scl[j];
  }
  if (mode == 1) {
    vec3 h = normalize(L + vec3(0, 0, 1));
    rgb = rgb * 0.8 + vec3(pow(max(dot(n, h), 0.0), 24.0) * 0.65);
  }
  o = vec4(clamp(rgb * gain, 0.0, 1.0), 1);
}`;

export const MODES = ['RTI', 'Specular', 'Shaded', 'Normals'];

export class RTIViewer {
  constructor(canvas) {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl2', { preserveDrawingBuffer: true });
    if (!gl) throw new Error('WebGL2 is not available in this browser.');
    this.gl = gl;
    this.prog = link(gl, VS, FS);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(this.prog, 'p');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    this.light = [0, 0, 1];
    this.mode = 0;
    this.gain = 1;
    this.zoom = 1;
    this.pan = [0, 0];
    this.info = null;
    this.bindInput();
    new ResizeObserver(() => this.draw()).observe(canvas);
  }

  /** planes: array of ImageBitmap/ImageData/canvas (one per coefficient); normals: same or null. */
  load(info, planes, normals) {
    const gl = this.gl;
    this.info = info;
    const W = info.width, H = info.height, k = planes.length;
    this.texP && gl.deleteTexture(this.texP);
    this.texN && gl.deleteTexture(this.texN);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    this.texP = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.texP);
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.RGBA8, W, H, k);
    planes.forEach((p, j) => gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, j, W, H, 1, gl.RGBA, gl.UNSIGNED_BYTE, p));
    setFilter(gl, gl.TEXTURE_2D_ARRAY);
    this.texN = gl.createTexture();
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.texN);
    if (normals) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, normals);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([128, 128, 255, 255]));
    setFilter(gl, gl.TEXTURE_2D);
    this.zoom = 1; this.pan = [0, 0];
    this.draw();
  }

  setLight(lx, ly) {
    const r = Math.hypot(lx, ly);
    if (r > 1) { lx /= r; ly /= r; }
    this.light = [lx, ly, Math.sqrt(Math.max(0, 1 - lx * lx - ly * ly))];
    this.draw();
  }

  draw() {
    const gl = this.gl, c = this.canvas;
    const dpr = window.devicePixelRatio || 1;
    const w = Math.max(1, Math.round(c.clientWidth * dpr)), h = Math.max(1, Math.round(c.clientHeight * dpr));
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    gl.viewport(0, 0, w, h);
    gl.clearColor(0.06, 0.06, 0.07, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (!this.info) return;
    const info = this.info, p = this.prog;
    gl.useProgram(p);
    const u = (n) => gl.getUniformLocation(p, n);
    gl.uniform2f(u('vs'), w, h);
    gl.uniform2f(u('is'), info.width, info.height);
    gl.uniform1f(u('zoom'), this.zoom);
    gl.uniform2f(u('pan'), this.pan[0] * dpr, this.pan[1] * dpr);
    gl.uniform1i(u('planes'), 0);
    gl.uniform1i(u('normals'), 1);
    const ws = weights(info.type, this.light[0], this.light[1]);
    const k = ws.length;
    const { scale, bias } = info.materials[0];
    gl.uniform1i(u('k'), k);
    gl.uniform1i(u('mode'), this.mode);
    gl.uniform3fv(u('L'), this.light);
    gl.uniform1f(u('gain'), this.gain);
    gl.uniform1fv(u('w'), new Float32Array([...ws, ...new Array(9 - k).fill(0)]));
    const pad = (a) => new Float32Array([...a, ...new Array(27 - a.length).fill(0)]);
    gl.uniform3fv(u('scl'), pad(scale));
    gl.uniform3fv(u('bia'), pad(bias));
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.texP);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.texN);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  bindInput() {
    const c = this.canvas;
    const pts = new Map();
    let pinch = null;
    const lightFrom = (e) => {
      const r = c.getBoundingClientRect();
      const s = Math.min(r.width, r.height) / 2;
      this.setLight((e.clientX - r.left - r.width / 2) / s, -(e.clientY - r.top - r.height / 2) / s);
    };
    c.addEventListener('pointerdown', (e) => {
      c.setPointerCapture(e.pointerId);
      pts.set(e.pointerId, [e.clientX, e.clientY]);
      if (pts.size === 1) lightFrom(e);
      if (pts.size === 2) {
        const [a, b] = [...pts.values()];
        pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), zoom: this.zoom };
      }
    });
    c.addEventListener('pointermove', (e) => {
      if (!pts.has(e.pointerId)) return;
      pts.set(e.pointerId, [e.clientX, e.clientY]);
      if (pts.size === 1) lightFrom(e);
      else if (pinch && pts.size === 2) {
        const [a, b] = [...pts.values()];
        this.zoom = clampZoom(pinch.zoom * Math.hypot(a[0] - b[0], a[1] - b[1]) / pinch.d);
        this.draw();
      }
    });
    const up = (e) => { pts.delete(e.pointerId); if (pts.size < 2) pinch = null; };
    c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', up);
    c.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.zoom = clampZoom(this.zoom * Math.exp(-e.deltaY * 0.0015));
      this.draw();
    }, { passive: false });
  }
}

const clampZoom = (z) => Math.max(1, Math.min(16, z));

function setFilter(gl, target) {
  gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(target, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(target, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
}

function link(gl, vs, fs) {
  const sh = (type, src) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  };
  const p = gl.createProgram();
  gl.attachShader(p, sh(gl.VERTEX_SHADER, vs));
  gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  return p;
}
