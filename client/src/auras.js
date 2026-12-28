// What cursed weapons carry with them: twelve auras, ravens, burning ground, the noose and the echo of a cut.
// Four draw calls for all of it: ground marks, sprites, ribbons, ravens. Nothing is allocated while it runs.
import * as THREE from 'three';
import { ELEMENTS } from './fx.js';

const TAU = Math.PI * 2;
const rgb = (r, g, b) => new THREE.Color(r, g, b); // linear, values above 1 burn
const rand = (a = 1, b = 0) => b + Math.random() * (a - b);
const jit = (s) => (Math.random() - 0.5) * 2 * s;
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (a, b, v) => { const t = clamp01((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const ease = (rate, dt) => 1 - Math.exp(-rate * dt);

// core: what glows; edge: its cooler rim; ink: the dark stuff of the same element.
const tone = (core, edge, ink) => ({ core, edge, ink });
const COLD = tone(rgb(1.5, 1.7, 1.95), rgb(0.34, 0.4, 0.48), rgb(0.02, 0.022, 0.028));
const TONES = {
  fire: tone(ELEMENTS.fire.core, ELEMENTS.fire.edge, rgb(0.06, 0.012, 0.003)),
  rot: tone(ELEMENTS.rot.core, ELEMENTS.rot.edge, rgb(0.022, 0.033, 0.003)),
  storm: tone(ELEMENTS.storm.core, ELEMENTS.storm.edge, rgb(0.012, 0.026, 0.06)),
  blood: tone(rgb(2.2, 0.06, 0.03), rgb(0.55, 0.006, 0.004), rgb(0.07, 0.001, 0.001)),
};

const MIASMA = rgb(0.13, 0.12, 0.07);
const BLACK = rgb(0.006, 0.006, 0.008), SOOT = rgb(0.03, 0.028, 0.027), DUST = rgb(0.25, 0.21, 0.16), BONE = rgb(0.72, 0.68, 0.56);
const ASH = rgb(0.34, 0.33, 0.32), PALE = rgb(0.85, 0.88, 0.95), FROST = rgb(0.62, 0.72, 0.82), ROPE = rgb(0.62, 0.52, 0.34), SMOKE = rgb(0.5, 0.5, 0.52);
const DARK_BLOOD = rgb(0.032, 0.001, 0.001), STEEL = rgb(0.5, 0.56, 0.64);

// ---------- pictures ----------

const CELL = 128;
const SOFT = 0, LUMP = 1, MOTH = 2, FEATHER = 3, FLAKE = 4, STREAK = 5, LINK = 6, EYE = 7, FLY = 8, FACE_CELL = 9, BLOT = 10, TONGUE = 11, SPARK = 12, BAR = 14;

function hash(x, y) { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); }
function noise(x, y) {
  const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v);
  return (hash(i, j) * (1 - a) + hash(i + 1, j) * a) * (1 - b) + (hash(i, j + 1) * (1 - a) + hash(i + 1, j + 1) * a) * b;
}

function sheet() {
  const canvas = Object.assign(document.createElement('canvas'), { width: CELL * 4, height: CELL * 4 }), g = canvas.getContext('2d');
  const at = (i, draw) => { g.save(); g.translate((i % 4) * CELL, Math.floor(i / 4) * CELL); draw(); g.restore(); };
  // shade(x, y) with x, y in -1..1 returns [brightness, alpha].
  const pixels = (i, shade) => {
    const img = g.createImageData(CELL, CELL);
    for (let y = 0; y < CELL; y++) for (let x = 0; x < CELL; x++) {
      const [v, a] = shade((x + 0.5) / 64 - 1, (y + 0.5) / 64 - 1), k = (y * CELL + x) * 4;
      img.data[k] = img.data[k + 1] = img.data[k + 2] = clamp01(v) * 255;
      img.data[k + 3] = clamp01(a) * 255;
    }
    g.putImageData(img, (i % 4) * CELL, Math.floor(i / 4) * CELL);
  };
  const shape = (points, v = 255, a = 1) => {
    g.fillStyle = `rgba(${v},${v},${v},${a})`;
    g.beginPath();
    points.forEach(([x, y], k) => (k ? g.lineTo(x, y) : g.moveTo(x, y)));
    g.fill();
  };
  pixels(SOFT, (x, y) => [1, Math.pow(Math.max(0, 1 - Math.hypot(x, y)), 1.7)]);
  pixels(LUMP, (x, y) => {
    const n = noise(x * 2.6 + 7, y * 2.6) * 0.65 + noise(x * 6, y * 6 + 3) * 0.35;
    return [0.75 + n * 0.4, Math.min(1, (0.78 - Math.hypot(x, y) - (n - 0.5) * 1.1) * 2.6)];
  });
  // Two ragged pairs of wings; the caller folds them by squeezing the width.
  at(MOTH, () => {
    for (const s of [-1, 1]) {
      const p = (x, y) => [64 + s * x, y];
      shape([p(3, 34), p(26, 40), p(62, 70), p(56, 82), p(32, 76), p(4, 62)], 235);
      shape([p(4, 62), p(30, 76), p(26, 98), p(12, 102), p(2, 82)], 165);
      shape([p(30, 54), p(40, 60), p(36, 68), p(28, 64)], 90);
      g.strokeStyle = 'rgba(200,200,200,0.9)'; g.lineWidth = 3; g.beginPath(); g.moveTo(64 + s * 3, 32); g.lineTo(64 + s * 18, 12); g.stroke();
    }
    shape([[59, 30], [69, 30], [72, 70], [64, 100], [56, 70]], 110);
  });
  at(FEATHER, () => {
    shape([[6, 66], [26, 52], [60, 42], [96, 46], [122, 58], [98, 62], [108, 70], [78, 74], [84, 82], [48, 78], [26, 72]], 255);
    g.strokeStyle = 'rgb(120,120,120)'; g.lineWidth = 4; g.beginPath(); g.moveTo(2, 70); g.quadraticCurveTo(60, 60, 120, 57); g.stroke();
  });
  at(FLAKE, () => {
    shape([[30, 20], [84, 14], [112, 52], [92, 66], [106, 96], [58, 112], [44, 84], [16, 72]], 255);
    shape([[52, 48], [72, 42], [78, 66], [58, 70]], 130);
  });
  pixels(STREAK, (x, y) => {
    const u = (x + 1) / 2, half = 0.06 + 0.34 * Math.pow(u, 2.2);
    return [0.6 + 0.4 * u, (1 - Math.abs(y) / half) * 2.2 * Math.min(1, (1 - u) * 7) * Math.min(1, u * 2.5)];
  });
  at(LINK, () => {
    g.strokeStyle = '#fff'; g.lineWidth = 17; g.beginPath(); g.ellipse(64, 64, 52, 30, 0, 0, TAU); g.stroke();
  });
  at(EYE, () => {
    shape([[4, 64], [34, 42], [72, 38], [124, 56], [88, 82], [42, 86]], 255);
    shape([[60, 44], [68, 42], [70, 80], [62, 82]], 60);
  });
  at(FLY, () => {
    g.fillStyle = 'rgba(255,255,255,1)'; g.beginPath(); g.ellipse(64, 70, 17, 40, 0, 0, TAU); g.fill();
    for (const s of [-1, 1]) { g.fillStyle = 'rgba(255,255,255,0.6)'; g.beginPath(); g.ellipse(64 + s * 33, 60, 34, 12, s * 0.55, 0, TAU); g.fill(); }
  });
  // A face that is nearly there: two hollows and a long mouth inside a lump of smoke.
  pixels(FACE_CELL, (x, y) => {
    const n = noise(x * 3.4 + 11, y * 3.4), w = noise(x * 2, y * 2 + 5) - 0.5, u = x + w * 0.22, v = y + w * 0.16;
    const head = smooth(1, 0.55, Math.hypot(u * 1.3, v * 0.98) + (n - 0.5) * 0.45);
    const hole = (cx, cy, rx, ry) => smooth(1.25, 0.6, Math.hypot((u - cx) / rx, (v - cy) / ry));
    const holes = Math.max(hole(-0.27, -0.24, 0.2, 0.17), hole(0.27, -0.2, 0.18, 0.16), hole(0.02, 0.4, 0.17, 0.33));
    return [0.8 + 0.3 * n, head * (1 - holes * 0.95) * (0.6 + 0.6 * n)];
  });
  pixels(BLOT, (x, y) => {
    const n = noise(x * 3 + 2, y * 3 + 9) * 0.7 + noise(x * 8, y * 8) * 0.3, d = Math.hypot(x, y) + (n - 0.5) * 0.9;
    return [0.7 + n * 0.5, Math.min(1, (0.9 - d) * 2.4)];
  });
  pixels(TONGUE, (x, y) => {
    const u = (x + 1) / 2, n = noise(x * 4 + 30, y * 5), half = 0.55 * Math.sin(Math.PI * Math.min(1, u * 0.75 + 0.22)) * (1 - u * 0.7);
    return [1, (1 - Math.abs(y + (n - 0.5) * 0.5 * u) / Math.max(0.02, half)) * 1.7 * Math.min(1, (1 - u) * 3)];
  });
  pixels(SPARK, (x, y) => { const d = Math.hypot(x, y); return [1, smooth(0.55, 0.3, d) + Math.pow(Math.max(0, 1 - d), 2) * 0.4]; });
  pixels(BAR, (x, y) => [1, smooth(1, 0.7, Math.hypot(x, y * 4.2))]);
  const texture = new THREE.CanvasTexture(canvas);
  texture.flipY = false;
  return texture;
}

// ---------- shared shader bits ----------

const FOG_OUT = `
  float f = (1.0 - exp(-uDensity * uDensity * vDepth * vDepth)) * (1.0 - 0.6 * vAdd);
  gl_FragColor = vec4(mix(col, uFog, f), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  gl_FragColor = vec4(gl_FragColor.rgb * a, a * (1.0 - vAdd));`;

const premultiplied = (uniforms, vertexShader, fragmentShader, extra) => new THREE.ShaderMaterial({
  uniforms, vertexShader, fragmentShader, transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true,
  blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, ...extra,
});

/** A dynamic buffer attribute whose used part is uploaded without making a range object every frame. */
function used(buffer) {
  const range = { start: 0, count: 0 };
  return (count) => {
    range.count = count;
    buffer.updateRanges.length = 0;
    if (count) { buffer.updateRanges.push(range); buffer.needsUpdate = true; }
  };
}

// ---------- sprites ----------

const BOARD = 0, ALONG = 1, FLAT = 2, STRIDE = 16;

const SPRITE_VERTEX = `
attribute vec3 iPos; attribute vec3 iAxis; attribute vec2 iSize; attribute vec4 iColor; attribute vec4 iFx;
uniform float uLight;
varying vec2 vUv; varying vec4 vColor; varying float vDepth; varying float vAdd;
void main() {
  vec2 q = position.xy, s = q * iSize;
  vec4 mv;
  if (iFx.y < 0.5) {
    float c = cos(iAxis.x), n = sin(iAxis.x);
    mv = viewMatrix * vec4(iPos, 1.0);
    mv.xy += vec2(c * s.x - n * s.y, n * s.x + c * s.y);
  } else if (iFx.y < 1.5) {
    vec3 side = normalize(cross(iAxis, cameraPosition - iPos));
    mv = viewMatrix * vec4(iPos + iAxis * s.x + side * s.y, 1.0);
  } else {
    float c = cos(iAxis.x), n = sin(iAxis.x);
    vec2 g = vec2(c * s.x - n * s.y, n * s.x + c * s.y);
    mv = viewMatrix * vec4(iPos + vec3(g.x, dot(g, iAxis.yz), g.y), 1.0);
  }
  vUv = (vec2(mod(iFx.x, 4.0), floor(iFx.x / 4.0)) + 0.01 + (q + 0.5) * 0.98) * 0.25;
  vColor = vec4(iColor.rgb * mix(1.0, uLight, iFx.w), iColor.a);
  vAdd = iFx.z;
  vDepth = -mv.z;
  gl_Position = projectionMatrix * mv;
}`;

const SPRITE_FRAGMENT = `
uniform sampler2D uMap; uniform vec3 uFog; uniform float uDensity;
varying vec2 vUv; varying vec4 vColor; varying float vDepth; varying float vAdd;
void main() {
  vec4 t = texture2D(uMap, vUv);
  t.rgb = vec3(dot(t.rgb, vec3(0.3333))); // the sheet is grey; whatever colour a browser has stirred into it is noise
  float a = t.a * vColor.a;
  if (a < 0.006) discard;
  vec3 col = vColor.rgb * t.r;
  ${FOG_OUT}
}`;

class Sprites {
  constructor(max, uniforms) {
    this.max = max;
    this.count = 0;
    const g = (this.geometry = new THREE.InstancedBufferGeometry());
    g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    this.buffer = new THREE.InstancedInterleavedBuffer(new Float32Array(max * STRIDE), STRIDE).setUsage(THREE.DynamicDrawUsage);
    for (const [name, size, at] of [['iPos', 3, 0], ['iAxis', 3, 3], ['iSize', 2, 6], ['iColor', 4, 8], ['iFx', 4, 12]]) g.setAttribute(name, new THREE.InterleavedBufferAttribute(this.buffer, size, at));
    this.upload = used(this.buffer);
    this.mesh = new THREE.Mesh(g, premultiplied(uniforms, SPRITE_VERTEX, SPRITE_FRAGMENT));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 7;
  }
  /** add: 0 covers, 1 only adds light. lit: 1 darkens with the night. */
  raw(cell, x, y, z, ax, ay, az, w, h, color, alpha, mode, add, lit, k = 1) {
    if (this.count >= this.max || alpha <= 0.004) return;
    const a = this.buffer.array, o = this.count++ * STRIDE;
    a[o] = x; a[o + 1] = y; a[o + 2] = z; a[o + 3] = ax; a[o + 4] = ay; a[o + 5] = az; a[o + 6] = w; a[o + 7] = h;
    a[o + 8] = color.r * k; a[o + 9] = color.g * k; a[o + 10] = color.b * k; a[o + 11] = alpha;
    a[o + 12] = cell; a[o + 13] = mode; a[o + 14] = add; a[o + 15] = lit;
  }
  /** Light: adds to the picture and ignores the night. */
  glow(cell, x, y, z, w, h, color, alpha, turn = 0, k = 1) { this.raw(cell, x, y, z, turn, 0, 0, w, h, color, alpha, BOARD, 1, 0, k); }
  /** Matter: covers what is behind and is lit by the day. */
  ink(cell, x, y, z, w, h, color, alpha, turn = 0) { this.raw(cell, x, y, z, turn, 0, 0, w, h, color, alpha, BOARD, 0, 1); }
  flush() {
    this.geometry.instanceCount = this.count;
    this.upload(this.count * STRIDE);
    this.count = 0;
  }
}
// ---------- ribbons: threads, strands, rope, strokes ----------

const VSTRIDE = 15, THREAD = 0, CORD = 1, STROKE = 2;

const RIBBON_VERTEX = `
attribute vec3 aTan; attribute float aHalf; attribute vec4 aColor; attribute vec2 aUv; attribute vec2 aKind;
uniform float uLight;
varying vec2 vUv; varying vec4 vColor; varying float vDepth; varying float vAdd; varying float vKind;
void main() {
  vec3 side = cross(aTan, cameraPosition - position);
  side /= max(length(side), 1e-5);
  vec4 mv = viewMatrix * vec4(position + side * aHalf, 1.0);
  vUv = aUv; vKind = aKind.x; vAdd = aKind.y;
  vColor = vec4(aColor.rgb * mix(uLight, 1.0, aKind.y), aColor.a);
  vDepth = -mv.z;
  gl_Position = projectionMatrix * mv;
}`;

const RIBBON_FRAGMENT = `
uniform vec3 uFog; uniform float uDensity; uniform float uTime;
varying vec2 vUv; varying vec4 vColor; varying float vDepth; varying float vAdd; varying float vKind;
void main() {
  float v = abs(vUv.y), a = vColor.a;
  vec3 col = vColor.rgb;
  if (vKind < 0.5) a *= (1.0 - v * v) * (0.7 + 0.3 * sin(vUv.x * 9.0 - uTime * 3.0 + vUv.y * 2.0));
  else if (vKind < 1.5) {
    a *= 1.0 - smoothstep(0.7, 1.0, v);
    col *= 0.72 + 0.4 * step(0.5, fract(vUv.x * 14.0 + vUv.y * 0.6)) - v * 0.25;
  } else {
    // A cut: a hard bright edge and a thinning body behind it.
    float e = vUv.y * 0.5 + 0.5;
    a *= smoothstep(0.0, 0.85, e) * (1.0 - smoothstep(0.93, 1.0, e));
    col *= 0.45 + 1.6 * smoothstep(0.7, 0.9, e);
  }
  if (a < 0.006) discard;
  ${FOG_OUT}
}`;

class Ribbons {
  constructor(max, uniforms) {
    this.max = max;
    this.n = 0;
    this.m = 0;
    const g = (this.geometry = new THREE.BufferGeometry());
    this.buffer = new THREE.InterleavedBuffer(new Float32Array(max * VSTRIDE), VSTRIDE).setUsage(THREE.DynamicDrawUsage);
    for (const [name, size, at] of [['position', 3, 0], ['aTan', 3, 3], ['aHalf', 1, 6], ['aColor', 4, 7], ['aUv', 2, 11], ['aKind', 2, 13]]) g.setAttribute(name, new THREE.InterleavedBufferAttribute(this.buffer, size, at));
    this.index = new THREE.BufferAttribute(new Uint16Array(max * 3), 1).setUsage(THREE.DynamicDrawUsage);
    g.setIndex(this.index);
    this.upload = used(this.buffer);
    this.uploadIndex = used(this.index);
    this.mesh = new THREE.Mesh(g, premultiplied(uniforms, RIBBON_VERTEX, RIBBON_FRAGMENT));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 6;
    this.line = new Float32Array(96 * 3); // the caller writes the centre line here
  }
  /** Draws the first `count` points of this.line. Width and alpha run from the root to the far end. */
  strip(count, w0, w1, color, a0, a1, kind, add = 0, fadeIn = 0) {
    if (count < 2 || this.n + count * 2 > this.max) return;
    const L = this.line, a = this.buffer.array, ix = this.index.array, first = this.n;
    let along = 0;
    for (let i = 0; i < count; i++) {
      const p = i * 3, q = Math.max(0, i - 1) * 3, r = Math.min(count - 1, i + 1) * 3, t = i / (count - 1);
      if (i) along += Math.hypot(L[p] - L[p - 3], L[p + 1] - L[p - 2], L[p + 2] - L[p - 1]);
      const half = (w0 + (w1 - w0) * t) / 2, alpha = (a0 + (a1 - a0) * t) * (fadeIn ? Math.min(1, t / fadeIn) : 1);
      for (let s = 0; s < 2; s++) {
        const o = this.n++ * VSTRIDE, sign = s ? 1 : -1;
        a[o] = L[p]; a[o + 1] = L[p + 1]; a[o + 2] = L[p + 2];
        a[o + 3] = L[r] - L[q]; a[o + 4] = L[r + 1] - L[q + 1]; a[o + 5] = L[r + 2] - L[q + 2];
        a[o + 6] = half * sign;
        a[o + 7] = color.r; a[o + 8] = color.g; a[o + 9] = color.b; a[o + 10] = alpha;
        a[o + 11] = along; a[o + 12] = sign; a[o + 13] = kind; a[o + 14] = add;
      }
      if (i) {
        const k = first + i * 2;
        ix[this.m++] = k - 2; ix[this.m++] = k - 1; ix[this.m++] = k;
        ix[this.m++] = k; ix[this.m++] = k - 1; ix[this.m++] = k + 1;
      }
    }
  }
  flush() {
    this.geometry.setDrawRange(0, this.m);
    this.upload(this.n * VSTRIDE);
    this.uploadIndex(this.m);
    this.n = this.m = 0;
  }
}

// ---------- ground: stains that dry and patches that burn ----------

const GRID = 6, VERTS = GRID * GRID, STAINS = 128, FIELDS = 24, SLOTS = STAINS + FIELDS;
const KINDS = { fire: 1, rot: 2, storm: 3, blood: 4, stain: 0 };

const GROUND_VERTEX = `
attribute vec2 aUv; attribute vec4 aLife; attribute vec3 aCore; attribute vec3 aEdge;
uniform float uTime;
varying vec2 vUv; varying vec4 vLife; varying vec3 vCore; varying vec3 vEdge; varying float vDepth; varying vec2 vWorld;
void main() {
  vUv = aUv; vCore = aCore; vEdge = aEdge; vWorld = position.xz;
  vLife = vec4(uTime - aLife.x, aLife.y, aLife.z, aLife.w);
  vec4 mv = viewMatrix * vec4(position, 1.0);
  vDepth = -mv.z;
  gl_Position = projectionMatrix * mv;
}`;

const GROUND_FRAGMENT = `
uniform float uTime; uniform float uLight; uniform vec3 uFog; uniform float uDensity;
varying vec2 vUv; varying vec4 vLife; varying vec3 vCore; varying vec3 vEdge; varying float vDepth; varying vec2 vWorld;
float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
void main() {
  float age = vLife.x, life = vLife.y, kind = vLife.z, seed = vLife.w;
  if (age < 0.0 || age > life) discard;
  float d = length(vUv), a, vAdd = 0.0;
  vec3 col;
  if (kind < 0.5) {
    float edge = d + (n(vUv * 3.5 + seed) - 0.5) * 0.9;
    a = smoothstep(0.8, 0.62, edge) * 0.9 * min(1.0, (life - age) * 0.4) * min(1.0, age * 8.0);
    col = vCore * uLight;
  } else {
    float grow = min(1.0, age * 4.0), out_ = smoothstep(0.0, 1.4, life - age);
    float ragged = d / (0.55 + 0.45 * grow) + (n(vWorld * 2.3 + seed) - 0.5) * 0.55;
    float body = smoothstep(1.0, 0.72, ragged);
    if (body < 0.01) discard;
    vec2 p = vWorld * 2.6 + seed;
    // Bent, so that no lattice shows through the noise.
    p += vec2(n(p * 1.7), n(p * 1.7 + 19.0)) * 1.3 - 0.65;
    float t = uTime, glow = 0.0, dark = 0.8;
    if (kind < 1.5) {
      // Charred earth split by live cracks; a hot lip where it still eats outwards.
      float c = 1.0 - abs(n(p * 1.6 + vec2(0.0, t * 0.25)) + n(p * 3.7) * 0.5 - 0.75) * 2.0;
      glow = smoothstep(0.84, 1.0, c) * smoothstep(0.3, 0.7, n(p * 0.7 - t * 1.3)) * 1.2 + smoothstep(0.62, 0.8, ragged) * smoothstep(0.96, 0.8, ragged) * n(p * 2.0 + t * 2.0) * 1.5;
    } else if (kind < 2.5) {
      // Curdled slime; here and there a bubble swells and bursts.
      vec2 cell = floor(p * 0.9), q = fract(p * 0.9) - 0.5 - (vec2(h(cell), h(cell + 7.0)) - 0.5) * 0.6;
      float ph = fract(t * (0.4 + h(cell + 5.0) * 0.5) + h(cell + 3.0)), r = 0.05 + 0.2 * ph * h(cell + 9.0);
      glow = smoothstep(0.09, 0.0, abs(length(q) - r)) * (1.0 - ph) * step(0.55, h(cell + 11.0))
        + smoothstep(0.45, 0.8, n(p * 1.3 + t * 0.2)) * 0.45;
    } else if (kind < 3.5) {
      // Forked light that jumps from place to place.
      float step_ = floor(t * 14.0);
      float c = abs(n(p * 1.4 + step_ * 7.3) - 0.5) + abs(n(p * 4.0 - step_) - 0.5) * 0.35;
      glow = smoothstep(0.11, 0.0, c) * step(0.36, n(p * 0.45 + step_ * 3.1)) * 2.2;
      dark = 0.4;
    } else {
      // A wet dark pool with a sluggish shine.
      glow = smoothstep(0.78, 0.92, n(p * 0.9 + vec2(t * 0.15, 0.0))) * 0.35;
      dark = 0.95;
    }
    col = mix(kind > 3.5 ? vEdge * (0.04 + 0.16 * n(p * 1.1)) : vec3(0.012, 0.01, 0.009), mix(vEdge, vCore, clamp(glow - 0.65, 0.0, 1.0) * 0.6), clamp(glow, 0.0, 1.0));
    a = body * out_ * max(dark * grow, min(1.0, glow));
    vAdd = clamp(glow, 0.0, 1.0) * 0.5;
  }
  if (a < 0.01) discard;
  ${FOG_OUT}
}`;

class Ground {
  constructor(height, uniforms) {
    this.height = height;
    this.next = 0;
    this.nextField = 0;
    this.until = new Float32Array(FIELDS);
    const g = (this.geometry = new THREE.BufferGeometry());
    const attr = (name, size) => { const a = new THREE.BufferAttribute(new Float32Array(SLOTS * VERTS * size), size).setUsage(THREE.DynamicDrawUsage); g.setAttribute(name, a); return a; };
    this.pos = attr('position', 3); this.uv = attr('aUv', 2); this.life = attr('aLife', 4); this.core = attr('aCore', 3); this.edge = attr('aEdge', 3);
    this.all = [this.pos, this.uv, this.life, this.core, this.edge];
    this.ranges = Array.from({ length: SLOTS }, (_, n) => this.all.map((a) => ({ start: n * VERTS * a.itemSize, count: VERTS * a.itemSize })));
    const index = [];
    for (let n = 0; n < SLOTS; n++) for (let j = 0; j < GRID - 1; j++) for (let i = 0; i < GRID - 1; i++) {
      const k = n * VERTS + j * GRID + i;
      index.push(k, k + GRID, k + 1, k + 1, k + GRID, k + GRID + 1);
    }
    g.setIndex(index);
    this.mesh = new THREE.Mesh(g, premultiplied(uniforms, GROUND_VERTEX, GROUND_FRAGMENT, { polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
    this.clear();
  }
  write(n, x, z, r, time, life, kind, core, edge) {
    const turn = rand(TAU), c = Math.cos(turn), s = Math.sin(turn), seed = rand(40);
    for (let k = 0; k < VERTS; k++) {
      const v = n * VERTS + k, u = (k % GRID) / (GRID - 1) * 2 - 1, w = Math.floor(k / GRID) / (GRID - 1) * 2 - 1;
      const px = x + (c * u - s * w) * r, pz = z + (s * u + c * w) * r;
      this.pos.array[v * 3] = px; this.pos.array[v * 3 + 1] = this.height(px, pz) + 0.035 + (n % 5) * 0.002; this.pos.array[v * 3 + 2] = pz;
      this.uv.array[v * 2] = u; this.uv.array[v * 2 + 1] = w;
      this.life.array[v * 4] = time; this.life.array[v * 4 + 1] = life; this.life.array[v * 4 + 2] = kind; this.life.array[v * 4 + 3] = seed;
      this.core.array[v * 3] = core.r; this.core.array[v * 3 + 1] = core.g; this.core.array[v * 3 + 2] = core.b;
      this.edge.array[v * 3] = edge.r; this.edge.array[v * 3 + 1] = edge.g; this.edge.array[v * 3 + 2] = edge.b;
    }
    for (let i = 0; i < this.all.length; i++) {
      const a = this.all[i];
      // three.js merges ranges in place, so each one is restored before it is sent again.
      const range = this.ranges[n][i];
      range.start = n * VERTS * a.itemSize; range.count = VERTS * a.itemSize;
      if (a.updateRanges.length < 48) a.updateRanges.push(range);
      else a.updateRanges.length = 0; // too many at once: send everything
      a.needsUpdate = true;
    }
  }
  stain(x, z, r, time, color, life = 14) {
    this.write(this.next, x, z, r, time, life, KINDS.stain, color, color);
    this.next = (this.next + 1) % STAINS;
  }
  field(x, z, r, time, life, kind, t) {
    let n = this.nextField;
    for (let i = 0; i < FIELDS; i++) if (this.until[i] <= time) { n = i; break; }
    this.nextField = (n + 1) % FIELDS;
    this.until[n] = time + life;
    this.write(STAINS + n, x, z, r * 1.12, time, life, kind, t.core, t.edge);
    return n;
  }
  clear() {
    this.life.array.fill(0);
    this.until.fill(0);
    this.life.updateRanges.length = 0;
    this.life.needsUpdate = true;
  }
}

// ---------- ravens ----------

const BIRDS = 4;

// About a metre from tip to tip, head towards +z. aWing: how far out along a wing a vertex sits.
function ravenGeometry() {
  const pos = [], wing = [], col = [];
  const tri = (a, b, c, shade = 0.014, w = 0) => {
    for (const p of [a, b, c]) { pos.push(p[0], p[1], p[2]); wing.push(w ? Math.sign(p[0]) * Math.max(0, Math.abs(p[0]) - 0.05) : 0); col.push(shade, shade * 1.02, shade * 1.2); }
  };
  const ring = (z, rx, ry, y = 0) => [[rx, y, z], [0, y + ry, z], [-rx, y, z], [0, y - ry, z]];
  const hull = [ring(-0.16, 0.035, 0.03), ring(-0.02, 0.075, 0.07), ring(0.12, 0.06, 0.065, 0.015), ring(0.2, 0.045, 0.05, 0.05), ring(0.27, 0.035, 0.035, 0.05)];
  for (let i = 0; i < hull.length - 1; i++) for (let j = 0; j < 4; j++) {
    const a = hull[i][j], b = hull[i][(j + 1) % 4], c = hull[i + 1][j], d = hull[i + 1][(j + 1) % 4], shade = 0.01 + (j < 2 ? 0.012 : 0);
    tri(a, b, c, shade); tri(b, d, c, shade);
  }
  const beak = [0, 0.028, 0.4];
  for (let j = 0; j < 4; j++) tri(hull[4][j], hull[4][(j + 1) % 4], beak, 0.05);
  for (let i = -2; i < 2; i++) tri([i * 0.02, 0, -0.14], [(i + 1) * 0.02, 0, -0.14], [(i + 0.5) * 0.07, -0.005, -0.34 + Math.abs(i + 0.5) * 0.02], 0.01 + (i & 1) * 0.008);
  for (const s of [-1, 1]) {
    const p = (x, z, y = 0.02) => [s * x, y, z];
    const front = [p(0.05, 0.11), p(0.2, 0.14), p(0.34, 0.09), p(0.46, 0.0)], back = [p(0.05, -0.1), p(0.2, -0.12), p(0.32, -0.12), p(0.42, -0.11)];
    for (let i = 0; i < 3; i++) { tri(front[i], front[i + 1], back[i], 0.018, 1); tri(front[i + 1], back[i + 1], back[i], 0.012, 1); }
    // Fingered primaries.
    tri(p(0.34, 0.09), p(0.55, 0.0), p(0.4, -0.02), 0.012, 1);
    tri(p(0.38, 0.0), p(0.54, -0.09), p(0.4, -0.06), 0.01, 1);
    tri(p(0.36, -0.04), p(0.49, -0.17), p(0.36, -0.1), 0.012, 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aWing', new THREE.Float32BufferAttribute(wing, 1));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}

function ravenMesh() {
  const geometry = ravenGeometry();
  const flap = new THREE.InstancedBufferAttribute(new Float32Array(BIRDS * 2), 2).setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('aFlap', flap);
  const material = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide, emissive: 0x10141d });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aWing; attribute vec2 aFlap;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        {
          float out_ = abs(aWing);
          // The outer wing lags behind the inner one.
          float a = sin(aFlap.x - out_ * 2.2) * aFlap.y + 0.12;
          transformed.y += sin(a) * out_ * 1.1;
          transformed.x -= aWing * (1.0 - cos(a));
        }`);
  };
  material.customProgramCacheKey = () => 'aura-raven';
  const mesh = new THREE.InstancedMesh(geometry, material, BIRDS);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  mesh.count = 0;
  return { mesh, flap };
}

// ---------- the module ----------

const PARTICLE = { on: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, age: 0, life: 1, size: 0.1, grow: 0, color: BLACK, k: 1, alpha: 1, cell: 0, add: 0, type: 0, seed: 0, rest: 0, stain: null };
const MOTE = 1, SPARKS = 2, DROP = 3, BREATH = 4, FLAKES = 5, PLUME = 6, FLAME = 7, BOLT = 8;

export function createAuras({ scene, ground: height, fx = null, phone = false }) {
  const uniforms = { uMap: { value: sheet() }, uTime: { value: 0 }, uLight: { value: 1 }, uFog: { value: new THREE.Color() }, uDensity: { value: 0 } };
  const sprites = new Sprites(phone ? 1100 : 2000, uniforms);
  const ribbons = new Ribbons(phone ? 4000 : 8000, uniforms);
  const marks = new Ground(height, uniforms);
  const birdMesh = ravenMesh();
  const group = new THREE.Group();
  group.add(marks.mesh, ribbons.mesh, sprites.mesh, birdMesh.mesh);
  scene.add(group);

  const half = phone ? 0.5 : 1;
  const count = (n) => Math.max(1, Math.round(n * half));
  const pool = Array.from({ length: phone ? 450 : 900 }, () => ({ ...PARTICLE }));
  let head = 0, now = 0;
  const auras = [];
  const L = ribbons.line;

  function spawn(type, cell, x, y, z, color, size, life) {
    const p = pool[head];
    head = (head + 1) % pool.length;
    p.on = true; p.type = type; p.cell = cell; p.x = x; p.y = y; p.z = z; p.color = color; p.size = size; p.life = life;
    p.vx = p.vy = p.vz = p.age = p.grow = p.add = p.rest = 0; p.k = p.alpha = 1; p.seed = Math.random(); p.stain = null;
    return p;
  }

  // ---------- particles ----------

  function particles(dt) {
    for (let i = 0; i < pool.length; i++) {
      const p = pool[i];
      if (!p.on) continue;
      p.age += dt;
      if (p.age >= p.life) { p.on = false; continue; }
      const t = p.age / p.life, fade = Math.min(1, (1 - t) * 3) * Math.min(1, p.age * 12), type = p.type;
      if (type === SPARKS) {
        const slow = Math.exp(-1.4 * dt);
        p.vx *= slow; p.vz *= slow; p.vy = p.vy * slow - 5.5 * dt;
      } else if (type === DROP) p.vy -= 9 * dt;
      else if (type === BREATH) {
        const slow = Math.exp(-1.6 * dt);
        p.vx *= slow; p.vz *= slow; p.vy = p.vy * slow - 0.9 * dt;
      } else if (type === FLAKES) {
        const slow = Math.exp(-1.5 * dt);
        p.vx = p.vx * slow + Math.sin(p.age * 3.1 + p.seed * 9) * 0.5 * dt; p.vz = p.vz * slow + Math.cos(p.age * 2.3 + p.seed * 7) * 0.5 * dt;
        p.vy += (1.1 - p.vy) * ease(1.5, dt);
      } else if (type === PLUME) {
        const slow = Math.exp(-2.5 * dt);
        p.vx *= slow; p.vz *= slow; p.vy += (-0.42 - p.vy) * ease(2.2, dt);
      } else if (type === MOTE || type === FLAME) {
        const slow = Math.exp(-2 * dt);
        p.vx *= slow; p.vz *= slow; p.vy *= slow;
      }
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      p.size += p.grow * dt;
      const floor = p.vy < 0 || p.rest ? height(p.x, p.z) : -1e9;
      if (type === DROP && p.y < floor + 0.03) {
        p.on = false;
        if (p.stain) marks.stain(p.x, p.z, p.size * rand(1.7, 1.1), now, p.stain);
        for (let k = 0; k < 2; k++) { const s = spawn(SPARKS, STREAK, p.x, floor + 0.05, p.z, p.color, p.size * 0.6, 0.22); s.vx = jit(0.7); s.vz = jit(0.7); s.vy = rand(1.1, 0.5); s.add = p.add; }
        continue;
      }
      if (p.y < floor + 0.02) { p.y = floor + 0.02; p.vx *= 0.6; p.vz *= 0.6; p.vy = 0; p.rest = 1; }

      const a = p.alpha * fade;
      if (type === SPARKS) {
        const speed = Math.hypot(p.vx, p.vy, p.vz), heat = 1 - t * 0.7;
        if (speed > 0.25) sprites.raw(STREAK, p.x, p.y, p.z, p.vx / speed, p.vy / speed, p.vz / speed, p.size * (1.4 + speed * 0.9), p.size, p.color, a, ALONG, p.add, 1 - p.add, p.k * heat);
        else sprites.raw(SPARK, p.x, p.y, p.z, 0, 0, 0, p.size, p.size, p.color, a, BOARD, p.add, 1 - p.add, p.k * heat);
      } else if (type === DROP) {
        sprites.raw(STREAK, p.x, p.y, p.z, 0, -1, 0, p.size * 2.6 - p.vy * 0.015, p.size, p.color, a, ALONG, p.add, 1 - p.add);
      } else if (type === FLAKES) {
        const turn = Math.sin(p.age * 5 + p.seed * 20);
        sprites.raw(FLAKE, p.x, p.y, p.z, p.seed * TAU + p.age * 1.3, 0, 0, p.size * (0.3 + 0.7 * Math.abs(turn)), p.size, p.color, a * (turn > 0 ? 1 : 0.7), BOARD, p.add, 1 - p.add, p.k);
      } else if (type === PLUME) {
        // A feather rocks as it falls, then lies.
        const rock = p.rest ? p.seed * TAU : Math.sin(p.age * 3 + p.seed * 9) * 0.9;
        if (!p.rest) { p.vx += Math.cos(p.age * 3 + p.seed * 9) * 1.6 * dt; }
        if (p.rest) sprites.raw(FEATHER, p.x, p.y + 0.02, p.z, rock, 0, 0, p.size, p.size * 0.7, p.color, a, FLAT, 0, 1);
        else {
          sprites.raw(FEATHER, p.x, p.y, p.z, rock, 0, 0, p.size * 1.16, p.size * 0.88, STEEL, a * 0.55, BOARD, 0, 1);
          sprites.ink(FEATHER, p.x, p.y, p.z, p.size, p.size * 0.66, p.color, a, rock);
        }
      } else if (type === FLAME) {
        const s = p.size * (1 - t * 0.6);
        sprites.glow(TONGUE, p.x, p.y, p.z, s * 2, s, p.color, a, Math.PI / 2 + Math.sin(p.age * 11 + p.seed * 9) * 0.35, p.k * (1 - t * 0.6));
      } else if (type === BOLT) {
        if (Math.sin((p.age + p.seed) * 70) > -0.2) sprites.raw(BAR, p.x, p.y, p.z, Math.cos(p.seed * 31 + Math.floor(p.age * 24)), Math.sin(p.seed * 53 + Math.floor(p.age * 24) * 3), Math.sin(p.seed * 17), p.size, p.size * 0.35, p.color, a, ALONG, 1, 0, p.k);
      } else {
        sprites.raw(p.cell, p.x, p.y, p.z, p.seed * TAU + p.age * (p.seed - 0.5), 0, 0, p.size, p.size, p.color, a * (type === BREATH ? 1 - t : 1), BOARD, p.add, 1 - p.add, p.k);
      }
    }
  }

  // ---------- where a weapon is ----------

  /** A point on the weapon: s from the hilt (0) to the point (1), off sideways. Writes into out. */
  function along(a, s, out, side = 0, flat = 0) {
    const m = a.mesh.matrixWorld.elements, u = a.from + (a.to - a.from) * s;
    const x = flat, y = a.gun ? a.cy + side : u, z = a.gun ? u : a.cz + side;
    out.x = m[0] * x + m[4] * y + m[8] * z + m[12];
    out.y = m[1] * x + m[5] * y + m[9] * z + m[13];
    out.z = m[2] * x + m[6] * y + m[10] * z + m[14];
    return out;
  }
  const P = new THREE.Vector3(), Q = new THREE.Vector3();

  function seen(a) {
    let o = a.mesh;
    while (o) {
      if (!o.visible) return false;
      if (o === scene) return true;
      o = o.parent;
    }
    return false;
  }

  function measure(a, dt) {
    a.mesh.updateWorldMatrix(true, false);
    along(a, 0, a.root); along(a, 1, a.tip); along(a, 0.55, a.mid);
    const jumped = a.fresh || Math.abs(a.mid.x - a.was.x) + Math.abs(a.mid.z - a.was.z) > 4;
    if (jumped) {
      a.was.copy(a.mid); a.wasTip.copy(a.tip); a.vel.set(0, 0, 0); a.torn = 0;
      reset(a);
      a.fresh = false;
    }
    const inv = 1 / Math.max(dt, 1e-3);
    Q.subVectors(a.mid, a.was).multiplyScalar(inv);
    P.subVectors(a.tip, a.wasTip).multiplyScalar(inv).sub(Q);
    const swing = P.length(); // the point against the middle: a stroke, not a run
    a.vel.lerp(Q, ease(20, dt));
    a.torn = Math.max(a.torn - dt * 1.7, smooth(2.4, 6.5, swing), smooth(9, 14, Q.length()));
    a.was.copy(a.mid); a.wasTip.copy(a.tip);
    a.floor = height(a.mid.x, a.mid.z);
    a.t += dt;
  }

  /** How many of something born at `rate` per second are due this frame. */
  function due(a, slot, rate, dt) {
    a.acc[slot] += rate * half * dt * a.power;
    const n = Math.floor(a.acc[slot]);
    a.acc[slot] -= n;
    return Math.min(n, 8);
  }

  // ---------- the twelve ----------

  function reset(a) {
    const s = a.state;
    if (a.name === 'chain' || a.name === 'hair') {
      for (let j = 0; j < a.n; j++) {
        along(a, a.anchor[j], P);
        for (let i = 0; i < a.len; i++) {
          const o = (j * a.len + i) * 6;
          s[o] = s[o + 3] = P.x; s[o + 1] = s[o + 4] = P.y - i * a.seg * 0.6; s[o + 2] = s[o + 5] = P.z + i * a.seg * 0.3;
        }
      }
    } else if (a.name === 'moths' || a.name === 'flies' || a.name === 'lantern') {
      for (let j = 0; j < a.n; j++) {
        const o = j * 8;
        s[o] = a.mid.x + jit(0.4); s[o + 1] = a.mid.y + rand(0.4); s[o + 2] = a.mid.z + jit(0.4);
        s[o + 3] = s[o + 4] = s[o + 5] = 0; s[o + 6] = rand(TAU); s[o + 7] = 0;
      }
    }
  }

  /** Verlet strands hung on the weapon: a chain that drags, hair that floats. */
  function strands(a, dt, gravity, keep, wave, floorGap, spread = 0) {
    const s = a.state, h = Math.min(dt, 0.033);
    for (let j = 0; j < a.n; j++) {
      along(a, a.anchor[j], P, a.name === 'hair' ? ((j % 3) - 1) * 0.02 : 0);
      let px = P.x, py = P.y, pz = P.z;
      for (let i = 0; i < a.len; i++) {
        const o = (j * a.len + i) * 6;
        if (!i) { s[o] = s[o + 3] = px; s[o + 1] = s[o + 4] = py; s[o + 2] = s[o + 5] = pz; continue; }
        const way = a.t * 0.35 + a.seed + (j % 5 - 2) * 0.16, out = spread * h * h;
        const x = s[o], y = s[o + 1], z = s[o + 2], ph = a.t * 1.7 + j * 2.1 - i * 0.55;
        s[o] += (x - s[o + 3]) * keep + Math.sin(ph) * wave * h * h + Math.cos(way) * out;
        s[o + 1] += (y - s[o + 4]) * keep + (gravity + Math.sin(ph * 1.3 + 2) * wave * 0.6) * h * h;
        s[o + 2] += (z - s[o + 5]) * keep + Math.cos(ph * 0.8) * wave * h * h + Math.sin(way) * out;
        s[o + 3] = x; s[o + 4] = y; s[o + 5] = z;
        let dx = s[o] - px, dy = s[o + 1] - py, dz = s[o + 2] - pz;
        const d = Math.hypot(dx, dy, dz) || 1, k = a.seg * (a.name === 'hair' ? 0.55 + 0.75 * hash(j, 3) : 1) / d;
        s[o] = px + dx * k; s[o + 1] = py + dy * k; s[o + 2] = pz + dz * k;
        const low = a.floor + floorGap;
        if (s[o + 1] < low) { s[o + 1] = low; s[o + 3] += (s[o] - s[o + 3]) * 0.25; s[o + 5] += (s[o + 2] - s[o + 5]) * 0.25; }
        px = s[o]; py = s[o + 1]; pz = s[o + 2];
      }
    }
  }

  const AURAS = {
    // Sparks creep along the edge towards the point, hang, and drop off.
    embers: {
      step(a, dt) {
        const c = a.tone, r = a.rank;
        for (let k = due(a, 0, a.torn > 0.4 ? 80 : 22, dt); k > 0; k--) {
          const flying = a.torn > 0.4 || Math.random() < 0.45, s = rand(1, 0.05);
          along(a, s, P, a.wide * jit(1));
          if (flying) {
            const p = spawn(SPARKS, STREAK, P.x, P.y, P.z, c.core, rand(0.06, 0.038) * a.big, rand(1.3, 0.5));
            p.vx = a.vel.x * 0.55 + jit(0.45); p.vy = a.vel.y * 0.4 + rand(0.7, -0.1); p.vz = a.vel.z * 0.55 + jit(0.45); p.add = 1;
          }
        }
        // The creeping ones ride the blade.
        const n = count(r > 2 ? 16 : 7);
        for (let i = 0; i < n * a.full; i++) {
          const u = (a.t * (0.16 + 0.05 * (i % 3)) + i * 0.618) % 1, heat = Math.sin(Math.PI * u) * (0.7 + 0.3 * Math.sin(a.t * 13 + i * 5));
          along(a, u, P, a.wide * (i & 1 ? 1 : -1));
          sprites.glow(SPARK, P.x, P.y, P.z, 0.075 * a.big, 0.075 * a.big, c.core, heat * (1 - a.torn));
          if (r > 2) sprites.glow(SOFT, P.x, P.y, P.z, 0.22, 0.22, c.edge, heat * 0.55 * (1 - a.torn));
        }
        if (r > 2) lineGlow(a, c.edge, 0.19, 0.65 + 0.2 * Math.sin(a.t * 7));
        if (r > 3) for (let k = due(a, 1, 7, dt); k > 0; k--) {
          along(a, rand(1), P);
          const p = spawn(MOTE, LUMP, P.x, P.y, P.z, SOOT, rand(0.2, 0.12), rand(1.4, 0.8));
          p.vy = rand(1.1, 0.6); p.grow = 0.3; p.alpha = 0.38;
        }
        if (a.rank > 3) feet(a, c.edge, 0.2 + 0.04 * Math.sin(a.t * 9), 1);
      },
    },
    // Beads swell along the underside, fall as long drops and mark the earth.
    drip: {
      step(a, dt) {
        const c = a.element ? a.tone : null, wet = c ? c.edge : TONES.blood.edge, dark = c ? c.ink : DARK_BLOOD, lit = a.element === 'fire' || a.element === 'storm' ? 1 : 0;
        const n = count(a.rank > 2 ? 7 : 4);
        for (let i = 0; i < n * a.full; i++) {
          const rate = 0.75 + (i % 3) * 0.27, turn = a.t * rate + i * 0.37, u = turn % 1, s = 0.1 + 0.9 * hash(i, Math.floor(turn) + a.seed);
          along(a, s, P);
          const hang = (0.07 + u * u * 0.17) * a.big;
          sprites.raw(STREAK, P.x, P.y - hang * 0.45, P.z, 0, -1, 0, hang, 0.08 * a.big * (0.5 + u * 0.7), wet, 0.97, ALONG, lit, 1 - lit);
          if (!lit) sprites.glow(SPARK, P.x, P.y - hang * 0.75, P.z, 0.018, 0.018, BONE, 0.4 * u);
          if (Math.floor(turn) !== Math.floor(turn - dt * rate)) {
            const p = spawn(DROP, STREAK, P.x, P.y - hang, P.z, wet, 0.065 * a.big, 1.2);
            p.vx = a.vel.x * 0.4; p.vz = a.vel.z * 0.4; p.add = lit; p.stain = dark;
          }
        }
        if (a.torn > 0.5) for (let k = due(a, 0, 45, dt); k > 0; k--) {
          along(a, rand(1, 0.4), P);
          const p = spawn(DROP, STREAK, P.x, P.y, P.z, wet, rand(0.05, 0.028), 1.2);
          p.vx = a.vel.x * 0.8 + jit(0.7); p.vy = rand(1.6); p.vz = a.vel.z * 0.8 + jit(0.7); p.stain = dark; p.add = lit;
        }
        // A wet skin on the steel.
        lineStrip(a, 0.045 * a.big, wet, 0.5, CORD, lit);
        if (a.rank > 3) feet(a, dark, 0.55, 0);
      },
    },
    // Pale wings circle, settle on the steel, and scatter at a swing.
    moths: {
      count: (r) => [1, 3, 5, 7][r - 1],
      step(a, dt) {
        const s = a.state;
        for (let j = 0; j < a.n * a.full; j++) {
          const o = j * 8, ph = s[o + 6] + j * 1.9, cycle = (a.t * 0.17 + j * 0.287) % 1, sits = cycle > 0.68 && a.torn < 0.15;
          if (sits) along(a, 0.15 + 0.8 * hash(j, 3), P, 0, 0.04);
          else {
            const rad = (0.38 + 0.24 * (j % 3) + 0.12 * Math.sin(a.t * 0.9 + ph)) * (1 + a.torn * 1.8), w = a.t * (1.5 + 0.23 * j) * (j & 1 ? -1 : 1) + ph;
            P.set(a.mid.x + Math.cos(w) * rad, a.mid.y + 0.18 + 0.28 * Math.sin(a.t * 1.3 + ph) + a.torn * 0.8, a.mid.z + Math.sin(w) * rad * 0.8);
          }
          if (a.torn > 0.5 && !s[o + 7]) { s[o + 3] += jit(5) + a.vel.x * 0.3; s[o + 4] += rand(4, 1); s[o + 5] += jit(5) + a.vel.z * 0.3; s[o + 7] = 1; }
          if (a.torn < 0.2) s[o + 7] = 0;
          const pull = sits ? 34 : 11 * (1 - a.torn * 0.8), drag = Math.exp(-(sits ? 9 : 3.2) * dt);
          s[o + 3] = (s[o + 3] + (P.x - s[o]) * pull * dt) * drag; s[o + 4] = (s[o + 4] + (P.y - s[o + 1]) * pull * dt) * drag; s[o + 5] = (s[o + 5] + (P.z - s[o + 2]) * pull * dt) * drag;
          s[o] += s[o + 3] * dt; s[o + 1] += s[o + 4] * dt; s[o + 2] += s[o + 5] * dt;
          const landed = sits && Math.abs(P.x - s[o]) + Math.abs(P.y - s[o + 1]) + Math.abs(P.z - s[o + 2]) < 0.12;
          const beat = landed ? 0.75 + 0.25 * Math.sin(a.t * 2.5 + ph) : 0.2 + 0.8 * Math.abs(Math.sin(a.t * 17 + ph * 4));
          const size = 0.19 * a.big * (0.85 + 0.3 * hash(j, 9)), turn = Math.atan2(s[o + 3], 3) * -0.6 + Math.sin(ph) * 0.3, y = s[o + 1] + (landed ? 0 : Math.sin(a.t * 9 + ph) * 0.035);
          if (a.element) sprites.glow(SOFT, s[o], y, s[o + 2], size * 2.1, size * 2.1, a.tone.edge, a.rank > 2 ? 0.55 : 0.3);
          sprites.raw(MOTH, s[o], y, s[o + 2], turn, 0, 0, size * beat, size * 0.82, BONE, 0.97, BOARD, 0, 0.8);
          if (a.rank > 3 && Math.random() < dt * 5 * half) { const p = spawn(MOTE, SPARK, s[o], y, s[o + 2], BONE, 0.028, 0.8); p.vy = -0.25; p.alpha = 0.7; p.add = 0.6; }
        }
        if (a.rank > 3) {
          sprites.glow(SOFT, a.mid.x, a.mid.y + 0.2, a.mid.z, 1.8, 1.8, a.element ? a.tone.edge : COLD.edge, 0.25);
          feet(a, a.element ? a.tone.edge : COLD.edge, 0.22, 1);
        }
      },
    },
    // Threads of smoke that climb, curl over into hollow faces and come apart.
    whisper: {
      step(a) {
        const n = count(a.rank > 2 ? 6 : 3), t = a.t, col = a.element ? a.tone.edge : PALE;
        for (let j = 0; j < n * a.full; j++) {
          if (a.rank > 3 && j === 0) feet(a, col, 0.2, 0.3);
          const rate = 0.34 + 0.05 * (j % 3), turn = t * rate + j * 0.381 + a.seed, u = turn % 1, born = Math.floor(turn);
          along(a, 0.15 + 0.8 * hash(j, born), P);
          const dir = hash(born, j) < 0.5 ? -1 : 1, tall = (0.8 + 0.35 * hash(j + 2, born)) * a.big * (a.rank > 3 ? 1.35 : 1), pts = 22, top = Math.min(1, u * 1.7);
          const lag = -0.07, bx = (hash(j + 5, born) - 0.5) * 1.8, bz = hash(j + 9, born) - 0.5;
          for (let i = 0; i < pts; i++) {
            const q = (i / (pts - 1)) * top, curl = smooth(0.5, 1, q), w = curl * 6.3 * dir;
            L[i * 3] = P.x + Math.sin(q * 9 - t * 2.1 + j) * 0.1 * q + Math.sin(w) * curl * 0.27 + bx * q * 0.5 + a.vel.x * lag * q + a.torn * q * q * jit(0.02);
            L[i * 3 + 1] = P.y + q * tall - (1 - Math.cos(w)) * curl * 0.2;
            L[i * 3 + 2] = P.z + Math.cos(q * 5 - t * 1.6 + j) * 0.05 * q + bz * q * 0.4 + a.vel.z * lag * q;
          }
          const life = Math.min(1, u * 6) * Math.min(1, (1 - u) * 2.4) * (1 - a.torn * 0.7);
          ribbons.strip(pts, 0.022 * a.big, 0.085 * a.big, col, 0.95 * life, 0.5 * life, THREAD, a.element ? 0.4 : 0.12);
          // Now and then the head of a thread is nearly somebody.
          if (j % 2 === 0 && u > 0.45 && a.rank > 1) {
            const show = smooth(0.45, 0.62, u) * smooth(0.97, 0.75, u) * (1 - a.torn), k = (pts - 1) * 3, size = (0.2 + 0.18 * u) * a.big;
            sprites.raw(FACE_CELL, L[k] + 0.03 * dir, L[k + 1] + 0.05, L[k + 2], Math.sin(t + j) * 0.3, 0, 0, size, size * 1.2, a.element ? a.tone.edge : PALE, show * 0.6, BOARD, a.element ? 0.4 : 0.05, 0.6);
          }
        }
        if (a.torn > 0.5 && Math.random() < 0.4 * half) { const p = spawn(MOTE, LUMP, a.mid.x, a.mid.y, a.mid.z, col, 0.22, 0.7); p.vx = a.vel.x * 0.5; p.vz = a.vel.z * 0.5; p.grow = 0.5; p.alpha = 0.3; }
      },
    },
    // A cold breath that pours off the steel and creeps over the ground.
    frost: {
      step(a, dt) {
        const col = a.element ? a.tone.core : FROST, k = a.element ? 0.42 : 1;
        for (let n = due(a, 0, a.rank > 2 ? 26 : 10, dt); n > 0; n--) {
          along(a, rand(1, 0.05), P);
          const p = spawn(BREATH, LUMP, P.x, P.y - 0.03, P.z, col, rand(0.19, 0.11) * a.big, rand(1.5, 0.9));
          p.vx = a.vel.x * 0.3 + jit(0.22); p.vy = rand(-0.1, -0.35) + a.vel.y * 0.2; p.vz = a.vel.z * 0.3 + jit(0.22); p.grow = 0.28; p.alpha = 0.34; p.k = k; p.add = a.element ? 0.3 : 0;
        }
        // Rime: short white needles standing out of the metal.
        const needles = count(a.rank > 2 ? 14 : 7);
        for (let i = 0; i < needles * a.full; i++) {
          const s = hash(i, a.seed) * 0.95 + 0.05, ang = hash(i, 7) * TAU, long = (0.05 + 0.06 * hash(i, 4)) * a.big;
          along(a, s, P);
          const dx = Math.cos(ang) * 0.6, dy = -0.35 - 0.6 * hash(i, 2), dz = Math.sin(ang) * 0.6, d = Math.hypot(dx, dy, dz);
          sprites.raw(STREAK, P.x + dx / d * long * 0.5, P.y + dy / d * long * 0.5, P.z + dz / d * long * 0.5, -dx / d, -dy / d, -dz / d, long, 0.035, col, 0.95, ALONG, 0.25, 0.5, k);
          const glint = Math.pow(Math.max(0, Math.sin(a.t * 2.3 + i * 2.7)), 24);
          if (glint > 0.05) sprites.glow(SPARK, P.x, P.y, P.z, 0.07, 0.07, col, glint, 0, k);
        }
        if (a.rank > 2) for (let n = due(a, 1, 4, dt); n > 0; n--) {
          const x = a.mid.x + jit(0.5), z = a.mid.z + jit(0.5), p = spawn(MOTE, BLOT, x, height(x, z) + 0.06, z, col, rand(0.5, 0.3), 2.4);
          p.alpha = 0.16; p.grow = 0.15; p.k = k;
        }
        if (a.rank > 3) feet(a, col, 0.22 * k, 0.1);
      },
    },
    // A nervous black swarm with a glitter of wings, and a sick haze when it is thick.
    flies: {
      count: (r) => [2, 7, 16, 28][r - 1],
      step(a, dt) {
        const s = a.state, haze = a.element ? a.tone.edge : MIASMA;
        for (let j = 0; j < a.n * half * a.full; j++) {
          const o = j * 8, ph = s[o + 6], spread = (0.25 + 0.45 * hash(j, 1)) * (1 + a.torn * 2.4) * a.big;
          // Flies do not glide: they pick a new place several times a second.
          const beat = Math.floor(a.t * (4 + (j % 5)) + ph);
          along(a, hash(j, 2), P);
          P.x += (hash(j, beat) - 0.5) * 2 * spread; P.y += (hash(beat, j) - 0.3) * spread * 1.4; P.z += (hash(j + 13, beat) - 0.5) * 2 * spread;
          const drag = Math.exp(-7 * dt), pull = 55 * (1 - a.torn * 0.85);
          s[o + 3] = (s[o + 3] + (P.x - s[o]) * pull * dt) * drag; s[o + 4] = (s[o + 4] + (P.y - s[o + 1]) * pull * dt) * drag; s[o + 5] = (s[o + 5] + (P.z - s[o + 2]) * pull * dt) * drag;
          s[o] += s[o + 3] * dt; s[o + 1] += s[o + 4] * dt; s[o + 2] += s[o + 5] * dt;
          const size = 0.095 * a.big;
          sprites.raw(FLY, s[o], s[o + 1], s[o + 2], Math.atan2(s[o + 4], s[o + 3]) - 1.57, 0, 0, size, size, BLACK, 1, BOARD, 0, 1);
          if (Math.sin(a.t * 40 + j * 7) > 0.2) sprites.raw(SPARK, s[o] + 0.015, s[o + 1] + 0.02, s[o + 2], 0, 0, 0, 0.032, 0.032, a.element ? a.tone.core : ASH, 0.85, BOARD, a.element ? 1 : 0, 0.4);
          if (a.element && j % 3 === 0) sprites.glow(SOFT, s[o], s[o + 1], s[o + 2], 0.14, 0.14, a.tone.edge, 0.45);
        }
        if (a.rank > 2) for (let n = due(a, 0, 6, dt); n > 0; n--) {
          along(a, rand(1), P);
          const p = spawn(MOTE, LUMP, P.x + jit(0.2), P.y + jit(0.2), P.z + jit(0.2), haze, rand(0.45, 0.25), rand(1.1, 0.7));
          p.alpha = a.rank > 3 ? 0.27 : 0.22; p.grow = 0.2;
        }
        if (a.rank > 3) feet(a, haze, 0.4, 0);
      },
    },
    // Flakes of a fire that has not happened yet: they fall upwards.
    ash: {
      step(a, dt) {
        const c = a.tone;
        for (let n = due(a, 0, a.torn > 0.4 ? 60 : a.rank > 2 ? 32 : 11, dt); n > 0; n--) {
          along(a, rand(1, 0.05), P);
          const burning = Math.random() < (a.element ? 0.35 : 0.1), dark = Math.random() < 0.55;
          const p = spawn(FLAKES, FLAKE, P.x + jit(0.1), P.y + rand(0.05), P.z + jit(0.1), burning ? c.core : dark ? SOOT : ASH, rand(0.085, 0.035) * a.big, rand(2.2, 1.1) * (a.rank > 3 ? 1.35 : 1));
          p.vx = a.vel.x * 0.35 * a.torn + jit(0.2); p.vy = rand(0.5, 0.1); p.vz = a.vel.z * 0.35 * a.torn + jit(0.2); p.add = burning ? 0.8 : 0; p.k = burning ? 0.7 : 1;
        }
        if (a.rank > 2) lineGlow(a, a.element ? c.edge : COLD.edge, 0.11, 0.35);
        // The column the flakes ride on.
        if (a.rank > 2) for (let n = due(a, 2, 5, dt); n > 0; n--) {
          along(a, rand(1), P);
          const p = spawn(MOTE, LUMP, P.x, P.y + 0.15, P.z, SOOT, rand(0.22, 0.14), 1.3);
          p.vy = 0.9; p.grow = 0.2; p.alpha = 0.24;
        }
        if (a.rank > 3) {
          for (let n = due(a, 1, 5, dt); n > 0; n--) {
            along(a, rand(1), P);
            const p = spawn(MOTE, LUMP, P.x, P.y + 0.3, P.z, SMOKE, rand(0.35, 0.2), 1.6);
            p.vy = 1; p.grow = 0.25; p.alpha = 0.2;
          }
          feet(a, ASH, 0.16, 0);
        }
      },
    },
    // A few links of iron that is not there, dragged behind.
    chain: {
      count: (r) => (r > 3 ? 2 : 1),
      length: (r) => [3, 6, 9, 12][r - 1],
      seg: 0.14,
      step(a, dt) {
        strands(a, dt, -11, Math.exp(-1.3 * dt), a.torn * 8, 0.07);
        const s = a.state, col = a.element ? a.tone.core : STEEL, k = a.element ? 0.5 : 1.5, big = a.big;
        for (let j = 0; j < a.n; j++) for (let i = 1; i < a.len; i++) {
          const o = (j * a.len + i) * 6, q = o - 6, dx = s[o] - s[q], dy = s[o + 1] - s[q + 1], dz = s[o + 2] - s[q + 2], d = Math.hypot(dx, dy, dz) || 1;
          const x = (s[o] + s[q]) / 2, y = (s[o + 1] + s[q + 1]) / 2, z = (s[o + 2] + s[q + 2]) / 2;
          const ring = i & 1, long = a.seg * 1.5 * big, wide = (ring ? 0.14 : 0.09) * big, fade = 1 - (i / a.len) * 0.35;
          const flick = 0.85 + 0.15 * Math.sin(a.t * 5 - i * 0.8);
          sprites.raw(ring ? LINK : BAR, x, y, z, dx / d, dy / d, dz / d, long, wide * 1.45, BLACK, 0.6 * fade, ALONG, 0, 1);
          sprites.raw(ring ? LINK : BAR, x, y, z, dx / d, dy / d, dz / d, long, wide, col, 0.85 * fade * flick, ALONG, 0.55, 0.3, k);
          if (a.rank > 2 && i % 2) sprites.glow(SOFT, x, y, z, 0.3, 0.3, a.element ? a.tone.edge : COLD.edge, 0.3 * fade);
          if (a.rank > 2 && y < a.floor + 0.12 && Math.hypot(a.vel.x, a.vel.z) > 2 && Math.random() < dt * 5 * half) { const p = spawn(BREATH, LUMP, x, y, z, DUST, 0.18, 0.8); p.grow = 0.6; p.alpha = 0.25; }
        }
        if (a.rank > 3) feet(a, a.element ? a.tone.edge : COLD.edge, 0.2, 1);
      },
    },
    // Black feathers, one at a time, then many.
    feathers: {
      step(a, dt) {
        const size = 0.27 * a.big;
        for (let n = due(a, 0, [0.3, 1.2, 4.5, 8][a.rank - 1] + a.torn * 25, dt); n > 0; n--) {
          along(a, rand(1), P);
          const p = spawn(PLUME, FEATHER, P.x + jit(0.3), P.y + rand(0.4, 0.05), P.z + jit(0.3), BLACK, size * rand(1.2, 0.8), rand(4.5, 3));
          p.vx = a.vel.x * 0.4 * a.torn + jit(0.7); p.vy = rand(0.9, 0.1) + a.torn * 1.2; p.vz = a.vel.z * 0.4 * a.torn + jit(0.7);
        }
        // A ruff of quills that bristles out of the grip.
        const n = count([1, 2, 4, 7][a.rank - 1]);
        for (let i = 0; i < n * a.full; i++) {
          const s = 0.02 + hash(i, a.seed) * 0.4, ang = i * 2.4, sway = Math.sin(a.t * 2 + i) * 0.12 + a.torn * jit(0.3);
          along(a, s, P);
          const dx = Math.cos(ang) * 0.7 - a.vel.x * 0.05, dy = -0.5 + sway + hash(i, 5) * 0.9, dz = Math.sin(ang) * 0.7 - a.vel.z * 0.05, d = Math.hypot(dx, dy, dz), long = size * (0.9 + 0.5 * hash(i, 8));
          const x = P.x + dx / d * long * 0.45, y = P.y + dy / d * long * 0.45, z = P.z + dz / d * long * 0.45;
          sprites.raw(FEATHER, x, y, z, dx / d, dy / d, dz / d, long * 1.12, long * 0.62, STEEL, 0.5, ALONG, 0, 1);
          sprites.raw(FEATHER, x, y, z, dx / d, dy / d, dz / d, long, long * 0.42, BLACK, 1, ALONG, 0, 1);
        }
        if (a.element) lineGlow(a, a.tone.edge, 0.1, 0.45);
        if (a.rank > 3) {
          for (let n = due(a, 1, 6, dt); n > 0; n--) {
            along(a, rand(0.7), P);
            const p = spawn(MOTE, LUMP, P.x + jit(0.3), P.y + rand(0.3), P.z + jit(0.3), BLACK, rand(0.4, 0.25), 1.3);
            p.alpha = 0.34; p.grow = 0.25; p.vy = 0.3;
          }
          feet(a, BLACK, 0.45, 0);
        }
      },
    },
    // Pairs of lights that open somewhere along the weapon, look, blink and shut.
    eyes: {
      step(a) {
        const c = a.tone, n = [1, 1, 2, 4][a.rank - 1];
        for (let j = 0; j < n * a.full; j++) {
          const rate = 0.23 + 0.06 * j, turn = a.t * rate + j * 0.43 + a.seed, u = turn % 1, born = Math.floor(turn);
          let open = smooth(0.02, 0.1, u) * smooth(0.82, 0.74, u);
          if (u > 0.45 && u < 0.51) open *= Math.abs(u - 0.48) / 0.03; // a blink
          if (a.rank === 1) open *= 0.8;
          if (open < 0.03) continue;
          const s = 0.18 + 0.74 * ((j + hash(j, born)) / Math.max(1, n)), lift = j ? 0.28 + 0.22 * hash(born, j) : 0.08;
          along(a, Math.min(0.95, s), P);
          // The two sit side by side as seen by whoever is looking.
          const gap = 0.075 * a.big, w = 0.105 * a.big, y = P.y + lift, x = P.x + a.vel.x * -0.02, z = P.z + 0.04;
          sprites.ink(SOFT, x, y, z, 0.44 * a.big, 0.28 * a.big, BLACK, 0.92 * open);
          for (let e = -1; e <= 1; e += 2) {
            sprites.glow(EYE, x + e * gap, y, z + 0.01, e * -w, w * 0.62 * open, c.core, 1, e * 0.22, a.element ? 1 : 1.4);
            if (a.rank > 2) sprites.glow(SOFT, x + e * gap, y, z, w * 1.7, w * 1.2, c.edge, 0.6 * open);
          }
          if (a.rank > 2 && a.torn > 0.3) for (let e = -1; e <= 1; e += 2) sprites.raw(STREAK, x + e * gap - a.vel.x * 0.025, y - a.vel.y * 0.025, z - a.vel.z * 0.025, unit(a.vel).x, UNIT.y, UNIT.z, Math.min(0.35, a.vel.length() * 0.05), 0.04, c.core, a.torn, ALONG, 1, 0);
        }
        if (a.rank > 3) { lineSmoke(a, c.ink, 0.34, 0.5); feet(a, c.edge, 0.14, 1); }
      },
    },
    // A small light that will not be left behind.
    lantern: {
      count: () => 1,
      step(a, dt) {
        const s = a.state, c = a.tone, big = [0.45, 0.65, 1, 1.45][a.rank - 1];
        P.set(a.mid.x - 0.45 + Math.sin(a.t * 0.8) * 0.25, a.mid.y + 0.55 + Math.sin(a.t * 1.9) * 0.1, a.mid.z - 0.25 + Math.cos(a.t * 0.6) * 0.25);
        const drag = Math.exp(-2.6 * dt), pull = 9;
        s[3] = (s[3] + (P.x - s[0]) * pull * dt) * drag; s[4] = (s[4] + (P.y - s[1]) * pull * dt) * drag; s[5] = (s[5] + (P.z - s[2]) * pull * dt) * drag;
        if (a.torn > 0.5) { s[3] += jit(14) * dt; s[4] += 8 * dt; s[5] += jit(14) * dt; }
        s[0] += s[3] * dt; s[1] += s[4] * dt; s[2] += s[5] * dt;
        const x = s[0], y = s[1], z = s[2], flick = 0.85 + 0.15 * Math.sin(a.t * 11) * Math.sin(a.t * 7.3), speed = Math.hypot(s[3], s[4], s[5]);
        sprites.glow(SOFT, x, y, z, 0.8 * big, 0.8 * big, c.edge, 0.5 * flick);
        const lean = Math.min(1, speed * 0.35), turn = Math.PI / 2 + lean * Math.atan2(s[3], 1.5) + Math.sin(a.t * 5) * 0.12;
        sprites.glow(TONGUE, x, y + 0.1 * big, z, 0.42 * big, 0.2 * big, c.core, 0.75 * flick, turn, 0.6);
        sprites.glow(SPARK, x, y, z, 0.15 * big, 0.15 * big, c.core, flick);
        sprites.ink(SPARK, x, y - 0.005, z + 0.02, 0.035 * big, 0.05 * big, BLACK, 0.55);
        // Its tether: a faint thread back to the steel.
        for (let i = 0; i < 12; i++) {
          const q = i / 11, sag = Math.sin(Math.PI * q);
          L[i * 3] = a.mid.x + (x - a.mid.x) * q + Math.sin(a.t * 3 - q * 5) * 0.06 * sag;
          L[i * 3 + 1] = a.mid.y + (y - a.mid.y) * q - sag * 0.18;
          L[i * 3 + 2] = a.mid.z + (z - a.mid.z) * q;
        }
        ribbons.strip(12, 0.012, 0.05, c.edge, 0.15, 0.6, THREAD, 1);
        for (let n = due(a, 0, a.rank > 2 ? 9 : 3, dt); n > 0; n--) { const p = spawn(MOTE, SPARK, x + jit(0.08), y + jit(0.08), z + jit(0.08), c.core, 0.035 * big, rand(1.1, 0.5)); p.vy = -0.3; p.add = 1; }
        if (a.rank > 1) {
          const f = height(x, z), lit = Math.max(0, 1 - (y - f) / 3);
          sprites.raw(SOFT, x, f + 0.07, z, 0, 0, 0, 1.9 * big, 1.9 * big, c.edge, (a.rank > 2 ? 0.55 : 0.25) * lit * flick, FLAT, 1, 0);
        }
      },
    },
    // Long dark hair, moving as though the weapon lay under water.
    hair: {
      count: (r) => [3, 7, 18, 28][r - 1],
      length: (r) => [6, 8, 11, 15][r - 1],
      seg: 0.115,
      step(a, dt) {
        strands(a, dt, -0.5, Math.exp(-2.8 * dt), 1.5 + a.torn * 6, 0.04, 2.2);
        const s = a.state, tip = a.element ? a.tone.edge : STEEL;
        for (let j = 0; j < a.n * a.full; j += phone ? 2 : 1) {
          for (let i = 0; i < a.len; i++) { const o = (j * a.len + i) * 6, k = i * 3; L[k] = s[o]; L[k + 1] = s[o + 1]; L[k + 2] = s[o + 2]; }
          ribbons.strip(a.len, 0.028 * a.big, 0.006, BLACK, 0.95, 0.7, CORD, 0);
          // A cold gleam on some of them, or the dark would be lost in the mud.
          if (j % 4 === 0) ribbons.strip(a.len, 0.015, 0.004, tip, 0.2, 0.95, THREAD, a.element ? 1 : 0.2);
        }
        if (a.rank > 3) { lineSmoke(a, BLACK, 0.3, 0.35); feet(a, BLACK, 0.7, 0); lineSmoke(a, BLACK, 0.7, 0.4); }
      },
    },
  };

  const UNIT = new THREE.Vector3();
  const unit = (v) => UNIT.copy(v).normalize();

  /** A soft light lying along the whole weapon. */
  function lineGlow(a, color, width, alpha) {
    lineStrip(a, width * a.big, color, alpha, THREAD, 1);
  }
  function lineSmoke(a, color, width, alpha) {
    lineStrip(a, width, color, alpha, THREAD, 0);
  }
  function lineStrip(a, width, color, alpha, kind, add) {
    for (let i = 0; i < 6; i++) { along(a, i / 5 * 1.04 - 0.02, P); L[i * 3] = P.x; L[i * 3 + 1] = P.y; L[i * 3 + 2] = P.z; }
    ribbons.strip(6, width, width * 0.5, color, alpha, alpha * 0.6, kind, add);
  }
  /** The ground under the strongest ones is not left alone. */
  function feet(a, color, alpha, add) {
    if (a.mid.y - a.floor > 2.6) return;
    const x = a.mid.x, z = a.mid.z, e = 0.4, sx = (height(x + e, z) - height(x - e, z)) / (2 * e), sz = (height(x, z + e) - height(x, z - e)) / (2 * e);
    sprites.raw(BLOT, x, a.floor + 0.05, z, a.t * 0.17 + a.seed, sx, sz, 2.3, 2.3, color, alpha * 0.75 * a.full, FLAT, add, 1 - add);
    sprites.raw(BLOT, x, a.floor + 0.055, z, -a.t * 0.11, sx, sz, 1.5, 1.5, color, alpha * 0.55 * a.full, FLAT, add, 1 - add);
  }

  // ---------- attaching ----------

  function attach(mesh, { aura, el = null, rank = 2 } = {}) {
    const def = AURAS[aura];
    if (!def) throw new Error(`unknown aura: ${aura}`);
    mesh.geometry.computeBoundingBox();
    const { min, max } = mesh.geometry.boundingBox, gun = max.z - min.z > max.y - min.y;
    const length = gun ? max.z - min.z : max.y - min.y;
    // The working part: past the grip of a blade, past the stock of a gun.
    const lo = gun ? min.z + length * 0.22 : min.y + length * 0.24, hi = gun ? max.z : max.y;
    const r = Math.max(1, Math.min(4, rank | 0));
    const a = {
      mesh, name: aura, def, element: el, tone: TONES[el] ?? COLD, rank: r, gun,
      from: lo, to: hi, cy: gun ? (min.y + max.y) / 2 + (max.y - min.y) * 0.15 : 0, cz: gun ? 0 : (min.z + max.z) / 2,
      wide: gun ? 0.025 : (max.z - min.z) * 0.25,
      power: [0.12, 0.45, 1, 1.5][r - 1], big: [0.75, 1, 1.3, 1.65][r - 1], full: 1,
      seed: Math.random() * 100, t: rand(10), torn: 0, floor: 0, fresh: true, dead: false,
      root: new THREE.Vector3(), tip: new THREE.Vector3(), mid: new THREE.Vector3(), was: new THREE.Vector3(), wasTip: new THREE.Vector3(), vel: new THREE.Vector3(),
      acc: new Float32Array(3), n: 0, len: 0, seg: def.seg ?? 0, anchor: null, state: null,
    };
    a.n = def.count ? def.count(r) : 0;
    a.len = def.length ? def.length(r) : 0;
    if (a.len) {
      a.state = new Float32Array(a.n * a.len * 6);
      a.anchor = Float32Array.from({ length: a.n }, (_, j) => (aura === 'chain' ? (j ? 0.05 : 0.95) : 0.05 + 0.9 * hash(j, 17) ** 1.4));
    } else if (a.n) a.state = new Float32Array(a.n * 8);
    auras.push(a);
    return {
      dispose() {
        const i = auras.indexOf(a);
        if (i >= 0) auras.splice(i, 1);
      },
    };
  }

  // ---------- ravens ----------

  const birds = Array.from({ length: BIRDS }, () => ({
    on: false, gen: 0, state: 0, t: 0, age: 0, element: null, a: 0, flap: 0, amp: 0.8, scale: 0,
    pos: new THREE.Vector3(), vel: new THREE.Vector3(), goal: new THREE.Vector3(), prey: new THREE.Vector3(),
  }));
  const CIRCLE = 0, DIVE = 1, PECK = 2, GONE = 3;
  const M = new THREE.Matrix4(), E = new THREE.Euler(0, 0, 0, 'YXZ'), QT = new THREE.Quaternion(), S = new THREE.Vector3();

  function raven({ x, z, element = null } = {}) {
    const b = birds.find((q) => !q.on) ?? birds.reduce((o, q) => (q.age > o.age ? q : o));
    const gen = ++b.gen;
    Object.assign(b, { on: true, state: CIRCLE, t: 0, age: 0, element, a: rand(TAU), flap: rand(TAU), scale: 0 });
    b.goal.set(x, height(x, z), z);
    b.pos.set(x + jit(3), b.goal.y + 6, z - 4);
    b.vel.set(0, 0, 3);
    const mine = () => b.on && b.gen === gen;
    return {
      goal(gx, gy, gz) { if (mine()) b.goal.set(gx, gy, gz); },
      peck(px, py, pz) { if (mine() && b.state !== GONE) { b.prey.set(px, py, pz); b.state = DIVE; b.t = 0; } },
      leave() { if (mine()) { b.state = GONE; b.t = 0; } },
      dispose() { if (mine()) b.on = false; },
    };
  }

  function flock(dt) {
    let n = 0;
    for (let i = 0; i < BIRDS; i++) {
      const b = birds[i];
      if (!b.on) continue;
      b.t += dt; b.age += dt;
      b.scale = Math.min(1, b.scale + dt * 3);
      let tx, ty, tz, quick = 3.2, rate = 11, amp = 0.75;
      if (b.state === CIRCLE) {
        b.a += dt * 1.7;
        tx = b.goal.x + Math.cos(b.a) * 2.1; ty = b.goal.y + 2.7 + Math.sin(b.a * 0.7) * 0.4; tz = b.goal.z + Math.sin(b.a) * 1.7;
        // Beats in bursts, then glides.
        amp = 0.15 + 0.75 * smooth(-0.3, 0.3, Math.sin(b.age * 2.1 + i));
      } else if (b.state === DIVE) {
        tx = b.prey.x; ty = b.prey.y + 0.12; tz = b.prey.z; quick = 9; rate = 8; amp = 0.25;
        if (Math.hypot(tx - b.pos.x, ty - b.pos.y, tz - b.pos.z) < 0.35 || b.t > 1.2) { b.state = PECK; b.t = 0; feathersAt(b, 3); }
      } else if (b.state === PECK) {
        const jab = Math.abs(Math.sin(b.t * 14));
        tx = b.prey.x; ty = b.prey.y + 0.12 + (1 - jab) * 0.22; tz = b.prey.z; quick = 14; rate = 24; amp = 1.1;
        if (b.t > 0.65) { b.state = CIRCLE; b.a = Math.atan2(b.pos.z - b.goal.z, b.pos.x - b.goal.x); }
      } else {
        tx = b.pos.x + b.vel.x; ty = b.pos.y + 3; tz = b.pos.z - 4; quick = 2; rate = 13; amp = 1;
        if (b.t > 1.4) b.scale = Math.max(0, 1 - (b.t - 1.4) * 1.5);
        if (b.t > 2.1) { b.on = false; continue; }
      }
      const k = ease(quick, dt);
      const dx = tx - b.pos.x, dy = ty - b.pos.y, dz = tz - b.pos.z, gain = b.state === DIVE ? 2.2 : b.state === PECK ? 3 : 1.6;
      b.vel.x += (dx * gain - b.vel.x) * k; b.vel.y += (dy * gain - b.vel.y) * k; b.vel.z += (dz * gain - b.vel.z) * k;
      b.pos.addScaledVector(b.vel, b.state === PECK ? dt * 2 : dt);
      b.flap += dt * rate;
      b.amp += (amp - b.amp) * ease(8, dt);
      const flat = Math.hypot(b.vel.x, b.vel.z), yaw = Math.atan2(b.vel.x, b.vel.z);
      const pitch = b.state === PECK ? 0.7 * Math.abs(Math.sin(b.t * 14)) : -Math.atan2(b.vel.y, flat + 0.5) * 0.8;
      E.set(pitch, b.state === PECK ? Math.atan2(b.prey.x - b.pos.x + 0.001, b.prey.z - b.pos.z + 0.001) : yaw, b.state === CIRCLE ? -0.4 : 0);
      M.compose(b.pos, QT.setFromEuler(E), S.setScalar(b.scale * 1.12));
      M.toArray(birdMesh.mesh.instanceMatrix.array, n * 16);
      birdMesh.flap.array[n * 2] = b.flap; birdMesh.flap.array[n * 2 + 1] = b.amp;
      n++;
      // Its shadow, so that its height can be read.
      const f = height(b.pos.x, b.pos.z);
      sprites.raw(SOFT, b.pos.x, f + 0.06, b.pos.z, yaw, 0, 0, 0.95 * b.scale, 0.55 * b.scale, BLACK, 0.55 * Math.max(0.2, 1 - (b.pos.y - f) / 7), FLAT, 0, 1);
      const t = TONES[b.element] ?? COLD;
      for (let e = -1; e <= 1; e += 2) sprites.glow(SPARK, b.pos.x + Math.sin(yaw) * 0.27 + Math.cos(yaw) * 0.035 * e, b.pos.y + 0.09, b.pos.z + Math.cos(yaw) * 0.27 - Math.sin(yaw) * 0.035 * e, 0.05, 0.05, t.core, b.scale);
      if (b.element && Math.random() < dt * 14 * half) { const p = spawn(MOTE, LUMP, b.pos.x, b.pos.y, b.pos.z, t.edge, 0.18, 0.6); p.add = 0.8; p.alpha = 0.35; p.grow = 0.2; }
    }
    birdMesh.mesh.count = n;
    if (n) { birdMesh.mesh.instanceMatrix.needsUpdate = true; birdMesh.flap.needsUpdate = true; }
  }
  function feathersAt(b, k) {
    for (let i = 0; i < count(k); i++) {
      const p = spawn(PLUME, FEATHER, b.pos.x, b.pos.y, b.pos.z, BLACK, rand(0.2, 0.13), rand(2.5, 1.5));
      p.vx = jit(1.6); p.vy = rand(1.8, 0.4); p.vz = jit(1.6);
    }
  }

  // ---------- burning ground ----------

  const patches = Array.from({ length: FIELDS }, () => ({ on: false, x: 0, z: 0, r: 1, t: 0, life: 1, kind: 1, tone: TONES.fire, acc: 0 }));

  function field({ x, z, r = 1, time = 4, element = 'fire' } = {}) {
    const t = TONES[element] ?? TONES.fire, kind = KINDS[element] ?? 1;
    const n = marks.field(x, z, r, now, time, kind, t);
    Object.assign(patches[n], { on: true, x, z, r, t: 0, life: time, kind, tone: t, acc: 0 });
    const s = spawn(MOTE, SOFT, x, height(x, z) + 0.25, z, t.edge, r * 2.4, 0.3);
    s.add = 1; s.alpha = 0.55;
  }

  function burning(dt) {
    for (let i = 0; i < FIELDS; i++) {
      const f = patches[i];
      if (!f.on) continue;
      f.t += dt;
      if (f.t >= f.life) { f.on = false; continue; }
      const strength = Math.min(1, (f.life - f.t) / 1.4);
      f.acc += dt * f.r * f.r * [0, 12, 5, 9, 2.5][f.kind] * half * strength;
      for (; f.acc >= 1; f.acc--) {
        const a = rand(TAU), d = Math.sqrt(Math.random()) * f.r * 0.9, x = f.x + Math.cos(a) * d, z = f.z + Math.sin(a) * d, y = height(x, z) + 0.05, t = f.tone;
        if (f.kind === 1) {
          const p = spawn(FLAME, TONGUE, x, y + 0.08, z, t.core, rand(0.24, 0.12), rand(0.6, 0.3));
          p.vy = rand(1.1, 0.5); p.k = 0.55; p.alpha = 0.85;
          if (Math.random() < 0.3) { const s = spawn(MOTE, LUMP, x, y + 0.4, z, SOOT, 0.25, 1.3); s.vy = 1.3; s.grow = 0.35; s.alpha = 0.3; }
        } else if (f.kind === 2) {
          const p = spawn(MOTE, LUMP, x, y, z, t.edge, rand(0.35, 0.18), rand(1.6, 0.9));
          p.vy = rand(0.55, 0.25); p.grow = 0.25; p.alpha = 0.34; p.add = 0.25;
        } else if (f.kind === 3) {
          const p = spawn(BOLT, BAR, x, y + rand(0.35), z, t.core, rand(0.45, 0.2), rand(0.18, 0.08));
          p.add = 1;
        } else {
          const p = spawn(MOTE, SPARK, x, y, z, t.edge, rand(0.07, 0.04), rand(1.2, 0.6));
          p.vy = rand(0.7, 0.3); p.alpha = 0.85;
        }
      }
    }
  }

  // ---------- noose and echo ----------

  const nooses = Array.from({ length: 6 }, () => ({ on: false, x: 0, z: 0, r: 1, t: 0, a: 0 }));
  const echoes = Array.from({ length: 16 }, () => ({ on: false, x: 0, y: 0, z: 0, a: 0, size: 1, t: 0, tone: COLD, tilt: 0 }));
  let nextNoose = 0, nextEcho = 0;
  const TIGHT = 0.35, ROPED = 0.75;

  function noose({ x, z, r = 2 } = {}) {
    const n = nooses[nextNoose];
    nextNoose = (nextNoose + 1) % nooses.length;
    n.on = true; n.x = x; n.z = z; n.r = r; n.t = 0; n.a = rand(TAU);
  }

  function ropes(dt) {
    for (let i = 0; i < nooses.length; i++) {
      const n = nooses[i];
      if (!n.on) continue;
      n.t += dt;
      if (n.t >= ROPED) { n.on = false; continue; }
      // Lies wide for a moment, then snaps shut.
      const u = clamp01(n.t / TIGHT), r = n.r * (1 - 0.95 * u * u * u), fade = Math.min(1, n.t * 20) * Math.min(1, (ROPED - n.t) * 4);
      const pts = 41;
      for (let k = 0; k < pts; k++) {
        const a = n.a + (k / (pts - 1)) * TAU, rr = r * (1 + 0.035 * Math.sin(a * 5 + n.a) * (1 - u));
        const x = n.x + Math.cos(a) * rr, z = n.z + Math.sin(a) * rr;
        L[k * 3] = x; L[k * 3 + 1] = height(x, z) + 0.09; L[k * 3 + 2] = z;
      }
      ribbons.strip(pts, 0.21, 0.21, BLACK, 0.6 * fade, 0.6 * fade, THREAD, 0);
      ribbons.strip(pts, 0.11, 0.11, ROPE, fade, fade, CORD, 0);
      // The knot, and the tail it is pulled by.
      const kx = n.x + Math.cos(n.a) * r, kz = n.z + Math.sin(n.a) * r;
      for (let k = 0; k < 12; k++) {
        const q = k / 11, d = r + q * (0.6 + n.r * 0.5), a = n.a + Math.sin(q * 4) * 0.16 * (1 - u);
        const x = n.x + Math.cos(a) * d, z = n.z + Math.sin(a) * d;
        L[k * 3] = x; L[k * 3 + 1] = height(x, z) + 0.1 + u * q * 0.7; L[k * 3 + 2] = z;
      }
      ribbons.strip(12, 0.11, 0.08, ROPE, fade, fade * 0.4, CORD, 0);
      sprites.raw(BLOT, kx, height(kx, kz) + 0.11, kz, n.a, 0, 0, 0.24, 0.2, ROPE, fade, FLAT, 0, 1);
      if (n.t < TIGHT) for (let k = 0, m = count(Math.ceil(n.r * 3 * u)); k < m; k++) {
        const a = rand(TAU), x = n.x + Math.cos(a) * r, z = n.z + Math.sin(a) * r;
        const p = spawn(BREATH, LUMP, x, height(x, z) + 0.1, z, DUST, rand(0.3, 0.18), rand(0.7, 0.4));
        p.vx = -Math.cos(a) * n.r * 1.8 * u; p.vz = -Math.sin(a) * n.r * 1.8 * u; p.vy = rand(0.7, 0.2); p.grow = 0.5; p.alpha = 0.34;
      }
    }
  }

  function echo({ x, y, z, dx = 0, dz = 1, size = 1, element = null } = {}) {
    const e = echoes[nextEcho];
    nextEcho = (nextEcho + 1) % echoes.length;
    e.on = true; e.x = x; e.y = y; e.z = z; e.a = Math.atan2(dz, dx); e.size = size; e.t = 0; e.tone = TONES[element] ?? COLD; e.tilt = rand(0.45, 0.15) * (Math.random() < 0.5 ? -1 : 1);
  }

  function strokes(dt) {
    for (let i = 0; i < echoes.length; i++) {
      const e = echoes[i];
      if (!e.on) continue;
      e.t += dt;
      if (e.t >= 0.25) { e.on = false; continue; }
      const front = smooth(0, 0.11, e.t), back = smooth(0.04, 0.25, e.t), fade = 1 - smooth(0.12, 0.25, e.t), pts = 20, side = e.tilt < 0 ? -1 : 1;
      for (let k = 0; k < pts; k++) {
        const q = back * 0.85 + (front - back * 0.85) * (k / (pts - 1)), a = e.a + side * (q - 0.5) * 2.7;
        L[k * 3] = e.x + Math.cos(a) * e.size; L[k * 3 + 1] = e.y + (q - 0.5) * e.tilt * e.size; L[k * 3 + 2] = e.z + Math.sin(a) * e.size;
      }
      // The cutting edge is the outer one, whichever way the stroke runs.
      ribbons.strip(pts, 0.04, 0.5 * e.size, e.tone.edge, 0.3 * fade, 0.8 * fade, THREAD, 0.7);
      for (let k = 0; k < pts; k++) {
        const q = back * 0.85 + (front - back * 0.85) * (k / (pts - 1)), a = e.a + side * (q - 0.5) * 2.7;
        L[k * 3] = e.x + Math.cos(a) * e.size * 1.14; L[k * 3 + 2] = e.z + Math.sin(a) * e.size * 1.14;
      }
      ribbons.strip(pts, 0.01, 0.075, e.tone.core, 0.35 * fade, 0.95 * fade, THREAD, 1);
    }
  }

  // ---------- every frame ----------

  function update(dt, time, night = 0, focus = null) {
    dt = Math.min(dt, 0.05);
    now = time;
    uniforms.uTime.value = time;
    uniforms.uLight.value = 1 - night * 0.62;
    if (scene.fog) { uniforms.uFog.value.copy(scene.fog.color); uniforms.uDensity.value = scene.fog.density ?? 0; }
    for (let i = 0; i < auras.length; i++) {
      const a = auras[i];
      if (!seen(a)) { a.fresh = true; continue; }
      // Far beyond the screen nothing is worked out.
      if (focus) {
        const m = a.mesh.matrixWorld.elements;
        if (Math.abs(m[12] - focus.x) > 34 || Math.abs(m[14] - focus.z) > 30) { a.fresh = true; continue; }
      }
      measure(a, dt);
      a.def.step(a, dt);
    }
    burning(dt);
    ropes(dt);
    strokes(dt);
    flock(dt);
    particles(dt);
    sprites.flush();
    ribbons.flush();
  }

  function clear() {
    for (let i = 0; i < pool.length; i++) pool[i].on = false;
    for (const b of birds) b.on = false;
    for (const f of patches) f.on = false;
    for (const n of nooses) n.on = false;
    for (const e of echoes) e.on = false;
    for (const a of auras) a.fresh = true;
    marks.clear();
    birdMesh.mesh.count = 0;
    sprites.flush();
    ribbons.flush();
  }

  function dispose() {
    clear();
    auras.length = 0;
    scene.remove(group);
    for (const m of group.children) { m.geometry.dispose(); m.material.dispose(); }
    uniforms.uMap.value.dispose();
    birdMesh.mesh.dispose();
  }

  return { attach, raven, field, noose, echo, update, clear, dispose };
}
