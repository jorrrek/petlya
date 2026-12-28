// Blood, fire, powder and steel. Five draw calls: stains, shards, smoke, flame, blade trails.
import * as THREE from 'three';

const rgb = (r, g, b) => new THREE.Color(r, g, b); // linear, values above 1 burn
const pair = (core, edge) => ({ core, edge });
export const ELEMENTS = {
  fire: pair(rgb(4, 2.1, 0.7), rgb(1.7, 0.3, 0.02)),
  rot: pair(rgb(1.5, 2.1, 0.16), rgb(0.36, 0.5, 0.015)),
  storm: pair(rgb(2.6, 3.2, 3.8), rgb(0.35, 0.7, 1.35)),
  blood: pair(rgb(0.8, 0.012, 0.006), rgb(0.22, 0.002, 0.001)),
  plain: pair(rgb(3.4, 2.5, 1.2), rgb(1.3, 0.7, 0.2)),
};

const BLOOD = rgb(0.42, 0.006, 0.004), BLOOD_WET = rgb(0.56, 0.01, 0.006), BLOOD_DARK = rgb(0.13, 0.002, 0.002), STAIN = rgb(0.17, 0.003, 0.002);
const DUST = rgb(0.23, 0.19, 0.14), SMOKE = rgb(0.24, 0.22, 0.19), SOOT = rgb(0.035, 0.03, 0.026), PALE = rgb(0.5, 0.47, 0.42);
const FUME = rgb(0.16, 0.2, 0.035), FLY = rgb(0.008, 0.01, 0.006), SCUFF = rgb(0.035, 0.028, 0.02);
const DEBRIS = {
  dirt: { color: rgb(0.075, 0.055, 0.036), w: 0.105, len: 1.1 },
  wood: { color: rgb(0.3, 0.19, 0.09), w: 0.042, len: 5 },
  stone: { color: rgb(0.2, 0.2, 0.21), w: 0.095, len: 1.2 },
  bone: { color: rgb(0.66, 0.61, 0.47), w: 0.048, len: 3.4 },
};

const TAU = Math.PI * 2;
const rand = (a = 1, b = 0) => b + Math.random() * (a - b);
const jitter = (s) => (Math.random() - 0.5) * 2 * s;
const hash = (n) => { const v = Math.sin(n * 127.1 + 311.7) * 43758.5453; return v - Math.floor(v); };

// ---------- pictures, drawn in code ----------

function noise2(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y), u = x - xi, v = y - yi, s = u * u * (3 - 2 * u), t = v * v * (3 - 2 * v);
  const n = (i, j) => hash(i * 57 + j * 131);
  return (n(xi, yi) * (1 - s) + n(xi + 1, yi) * s) * (1 - t) + (n(xi, yi + 1) * (1 - s) + n(xi + 1, yi + 1) * s) * t;
}

const CELL = 128;
/** A 4 x 4 sheet. paint(g, i) draws cell i inside 0..128. */
function atlas(paint) {
  const canvas = Object.assign(document.createElement('canvas'), { width: CELL * 4, height: CELL * 4 }), g = canvas.getContext('2d');
  for (let i = 0; i < 16; i++) {
    g.save();
    g.translate((i % 4) * CELL, Math.floor(i / 4) * CELL);
    paint(g, i);
    g.restore();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.flipY = false;
  texture.anisotropy = 4;
  return texture;
}

/** Fills a cell pixel by pixel: shade(x, y) with x, y in -1..1 returns [brightness, alpha]. */
function pixels(g, i, shade) {
  const img = g.createImageData(CELL, CELL);
  for (let y = 0; y < CELL; y++) for (let x = 0; x < CELL; x++) {
    const [v, a] = shade((x + 0.5) / 64 - 1, (y + 0.5) / 64 - 1), k = (y * CELL + x) * 4;
    img.data[k] = img.data[k + 1] = img.data[k + 2] = v * 255;
    img.data[k + 3] = Math.max(0, Math.min(1, a)) * 255;
  }
  g.putImageData(img, (i % 4) * CELL, Math.floor(i / 4) * CELL);
}

function polygon(g, points, alpha = 1) {
  g.fillStyle = `rgba(255,255,255,${alpha})`;
  g.beginPath();
  points.forEach(([x, y], k) => (k ? g.lineTo(x, y) : g.moveTo(x, y)));
  g.fill();
}

/** An uneven many-cornered blot, never a circle. */
function blot(g, x, y, rx, ry, corners, rough, alpha = 1) {
  polygon(g, Array.from({ length: corners }, (_, k) => {
    const a = (k / corners) * TAU, r = 1 - rough + rand(rough * 2);
    return [x + Math.cos(a) * rx * r, y + Math.sin(a) * ry * r];
  }), alpha);
}

// Air cells: 0-3 ragged smoke, 4-7 flame tongues, 8 flash spike, 9 soft shine, 10 smoke thread, 11 flash core, 12-13 thrown liquid.
// Everything long points towards +x.
function airSheet() {
  return atlas((g, i) => {
    if (i < 4) {
      pixels(g, i, (x, y) => {
        const n = noise2(x * 2.6 + i * 9, y * 2.6) * 0.65 + noise2(x * 6 + i * 3, y * 6) * 0.35;
        const d = Math.hypot(x, y) + (n - 0.5) * 1.35;
        // Brightness comes in hard steps, like lumps of dirty cotton cut with a knife.
        const step = Math.floor(noise2(x * 3.2 + 20 - y, y * 3.2 + i) * 4) / 3;
        return [0.55 + 0.55 * step - y * 0.12, Math.min(1, (0.84 - d) * 6) * (0.5 + 0.65 * n)];
      });
    } else if (i < 8) {
      const bend = (i - 5.5) * 19, edge = (s, side) => {
        const half = 34 * Math.sin(Math.PI * Math.min(1, 0.18 + s * 0.82)) * (1 - s * 0.45);
        return [8 + s * 104, 64 + Math.sin(s * 4.6 + i) * bend * s + side * half * (0.75 + rand(0.5))];
      };
      const steps = [0, 0.16, 0.34, 0.5, 0.68, 0.84];
      polygon(g, [...steps.map((s) => edge(s, 1)), edge(1, 0), ...steps.reverse().map((s) => edge(s, -1))], 0.92);
      blot(g, 38, 64, 24, 18, 7, 0.25);
      blot(g, 115, 64 + jitter(26), 9, 4, 5, 0.4);
    } else if (i === 8) {
      polygon(g, [[4, 64], [24, 40], [52, 54], [126, 64], [52, 74], [24, 90]]);
      polygon(g, [[10, 64], [44, 30], [40, 58], [92, 40], [52, 66], [80, 92], [38, 72], [30, 98]], 0.75);
    } else if (i === 9) {
      pixels(g, i, (x, y) => [1, Math.pow(Math.max(0, 1 - Math.hypot(x, y) - noise2(x * 3, y * 3) * 0.25), 1.6) * 1.2]);
    } else if (i === 10) {
      pixels(g, i, (x, y) => {
        const wander = (noise2(x * 4, 3) - 0.5) * 0.7;
        return [1, (1 - Math.abs(y - wander) * 1.9) * (0.35 + noise2(x * 9, y * 3) * 0.9) * Math.min(1, (1 - Math.abs(x)) * 4)];
      });
    } else if (i === 11) {
      polygon(g, Array.from({ length: 14 }, (_, k) => {
        const a = (k / 14) * TAU, r = k % 2 ? rand(24, 14) : rand(62, 36);
        return [64 + Math.cos(a) * r, 64 + Math.sin(a) * r];
      }));
    } else if (i < 14) {
      // A torn sheet of liquid: a mass at the back, fingers and loose drops flying ahead.
      blot(g, 34, 64, 22, 19, 11, 0.45);
      for (let k = 0; k < 9; k++) {
        const a = (k / 8 - 0.5) * 1.7 + jitter(0.12), far = rand(88, 42), x = 28 + Math.cos(a) * far, y = 64 + Math.sin(a) * far * 0.8, w = rand(7, 3);
        polygon(g, [[30, 64 - w], [(30 + x) / 2, (64 + y) / 2 - w * 0.25], [x, y], [(30 + x) / 2, (64 + y) / 2 + w * 0.6], [30, 64 + w]]);
        if (k % 3 === 1) blot(g, x + Math.cos(a) * rand(14, 4), y + Math.sin(a) * rand(14, 4) + jitter(6), rand(4, 1.5), rand(3, 1.5), 5, 0.45);
      }
    }
  });
}

// Ground cells: 0-3 splats, 4-7 drags towards +x, 8-11 pools.
function stainSheet() {
  return atlas((g, i) => {
    if (i < 4) {
      blot(g, 64, 64, 27, 24, 15, 0.42);
      for (let k = 0; k < 9; k++) {
        const a = rand(TAU), far = rand(56, 30), r = rand(7, 2.5);
        blot(g, 64 + Math.cos(a) * far, 64 + Math.sin(a) * far, r, r, 6, 0.4);
        if (k < 4) polygon(g, [[64 + Math.cos(a + 0.25) * 20, 64 + Math.sin(a + 0.25) * 20], [64 + Math.cos(a) * far, 64 + Math.sin(a) * far], [64 + Math.cos(a - 0.25) * 20, 64 + Math.sin(a - 0.25) * 20]]);
      }
    } else if (i < 8) {
      blot(g, 32, 64 + jitter(6), 24, 17, 11, 0.4);
      for (let k = 0; k < 3; k++) {
        const y = 64 + (k - 1) * 11 + jitter(4), end = rand(120, 78);
        polygon(g, [[30, y - 7], [end * 0.7, y - 3 + jitter(3)], [end, y + jitter(5)], [end * 0.65, y + 3], [30, y + 7]]);
      }
      for (let k = 0; k < 5; k++) blot(g, rand(122, 70), 64 + jitter(26), rand(6, 2), rand(3, 1.5), 6, 0.3);
    } else if (i < 12) {
      blot(g, 64, 64, 46, 40, 22, 0.2, 0.55);
      blot(g, 60 + jitter(8), 64 + jitter(8), 40, 34, 18, 0.18);
      for (let k = 0; k < 3; k++) blot(g, 64 + jitter(28), 64 + jitter(28), rand(22, 12), rand(18, 10), 11, 0.3);
    }
  });
}

// ---------- stains: small grids laid over the slope ----------

const GRID = 4, VERTS = GRID * GRID;

class Stains {
  constructor(max, ground, texture) {
    this.max = max;
    this.ground = ground;
    this.next = 0;
    this.items = Array.from({ length: max }, () => ({ on: false, x: 0, z: 0, a: 0, l: 0, w: 0, age: 0, life: 0, from: 0, to: 0, alpha: 0, shown: 0, color: STAIN }));
    const g = (this.geometry = new THREE.BufferGeometry());
    const attr = (name, size) => { const a = new THREE.BufferAttribute(new Float32Array(max * VERTS * size), size).setUsage(THREE.DynamicDrawUsage); g.setAttribute(name, a); return a; };
    this.pos = attr('position', 3);
    this.normal = attr('normal', 3);
    this.uv = attr('uv', 2);
    this.color = attr('color', 4);
    const index = [];
    for (let n = 0; n < max; n++) for (let j = 0; j < GRID - 1; j++) for (let i = 0; i < GRID - 1; i++) {
      const k = n * VERTS + j * GRID + i;
      index.push(k, k + GRID, k + 1, k + 1, k + GRID, k + GRID + 1);
    }
    g.setIndex(index);
    const material = new THREE.MeshPhongMaterial({ map: texture, vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, shininess: 70, specular: 0x241c1c, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3, forceSinglePass: true });
    // Wet blood keeps a trace of its red in the dark.
    material.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', 'outgoingLight += diffuseColor.rgb * 0.16;\n#include <opaque_fragment>');
    };
    material.customProgramCacheKey = () => 'fx-stain';
    this.mesh = new THREE.Mesh(g, material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    this.dirty = { pos: false, color: false };
  }

  /** cell: atlas picture; (x, z) centre; a: heading; l, w: size; grow: seconds to reach full size. */
  add(cell, x, z, a, l, w, { color = STAIN, alpha = 0.94, life = 90, grow = 0 } = {}) {
    const n = this.next, s = this.items[n];
    this.next = (n + 1) % this.max;
    Object.assign(s, { on: true, x, z, a, l, w, age: 0, life, from: grow ? 0.25 : 1, to: grow, alpha, shown: -1, color });
    const e = 0.3, sx = (this.ground(x + e, z) - this.ground(x - e, z)) / (2 * e), sz = (this.ground(x, z + e) - this.ground(x, z - e)) / (2 * e), inv = 1 / Math.hypot(sx, 1, sz);
    const u0 = (cell % 4) / 4, v0 = Math.floor(cell / 4) / 4;
    for (let k = 0; k < VERTS; k++) {
      this.normal.setXYZ(n * VERTS + k, -sx * inv, inv, -sz * inv);
      this.uv.setXY(n * VERTS + k, u0 + (0.004 + ((k % GRID) / (GRID - 1)) * 0.992) / 4, v0 + (0.004 + (Math.floor(k / GRID) / (GRID - 1)) * 0.992) / 4);
    }
    this.normal.needsUpdate = this.uv.needsUpdate = true;
    this.shape(n, s, s.from);
  }

  shape(n, s, k) {
    const c = Math.cos(s.a), d = Math.sin(s.a), lift = 0.022 + (n % 7) * 0.0012, out = this.pos.array;
    let o = n * VERTS * 3;
    for (let j = 0; j < GRID; j++) for (let i = 0; i < GRID; i++) {
      const u = (i / (GRID - 1) - 0.5) * s.l * k, v = (j / (GRID - 1) - 0.5) * s.w * k;
      const x = s.x + c * u - d * v, z = s.z + d * u + c * v;
      out[o++] = x; out[o++] = this.ground(x, z) + lift; out[o++] = z;
    }
    this.dirty.pos = true;
  }

  update(dt) {
    for (let n = 0; n < this.max; n++) {
      const s = this.items[n];
      if (!s.on) continue;
      s.age += dt;
      if (s.to && s.age - dt < s.to) {
        const t = Math.min(1, s.age / s.to);
        this.shape(n, s, s.from + (1 - s.from) * (1 - (1 - t) * (1 - t)));
      }
      // Alpha only changes on the first frame and while fading out.
      const alpha = s.alpha * Math.max(0, Math.min(1, (s.life - s.age) / 10));
      if (alpha !== s.shown) {
        for (let k = 0; k < VERTS; k++) this.color.setXYZW(n * VERTS + k, s.color.r, s.color.g, s.color.b, alpha);
        s.shown = alpha;
        this.dirty.color = true;
        if (s.age >= s.life) s.on = false;
      }
    }
    if (this.dirty.pos) this.pos.needsUpdate = true;
    if (this.dirty.color) this.color.needsUpdate = true;
    this.dirty.pos = this.dirty.color = false;
  }

  clear() {
    for (const s of this.items) s.on = false;
    this.color.array.fill(0);
    this.color.needsUpdate = true;
  }
}

// ---------- shards: drops, splinters, sparks, flies ----------

const LAND = 1, BOUNCE = 2, COOL = 4, DRAG_STAIN = 8;

// A lopsided teardrop: heavy blunt nose along +z, thin tail behind.
function shardGeometry() {
  const nose = [0.04, 0, 0.5], tail = [0, 0, -0.5], v = [];
  const front = [[0.46, 0.04, 0.32], [-0.04, 0.4, 0.36], [-0.4, -0.08, 0.3], [0.06, -0.42, 0.38]];
  const belly = [[0.56, 0.12, 0.04], [-0.14, 0.52, 0.1], [-0.48, -0.14, 0], [0.14, -0.5, 0.12]];
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4, [a, b, c, d] = [front[i], front[j], belly[i], belly[j]];
    v.push(...nose, ...a, ...b, ...a, ...c, ...b, ...b, ...c, ...d, ...tail, ...d, ...c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  g.computeVertexNormals();
  return g;
}

class Shards {
  constructor(max, ground, stains) {
    this.max = max;
    this.ground = ground;
    this.stains = stains;
    this.next = 0;
    this.items = Array.from({ length: max }, () => ({ on: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, dx: 0, dy: 0, dz: 1, age: 0, life: 1, w: 0, len: 1, stretch: 0, r: 0, g: 0, b: 0, glow: 0, fall: 0, drag: 0, spin: 0, flags: 0 }));
    const geometry = shardGeometry();
    this.glow = new THREE.InstancedBufferAttribute(new Float32Array(max), 1).setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('aGlow', this.glow);
    const material = new THREE.MeshLambertMaterial({ flatShading: true });
    material.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nattribute float aGlow; varying float vGlow;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvGlow = aGlow;');
      shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vGlow;').replace('#include <opaque_fragment>', 'outgoingLight = mix(outgoingLight, diffuseColor.rgb, vGlow);\n#include <opaque_fragment>');
    };
    material.customProgramCacheKey = () => 'fx-shard';
    const mesh = (this.mesh = new THREE.InstancedMesh(geometry, material, max));
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3).setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    mesh.count = 0;
    this.count = 0;
  }

  /** Returns a reset particle for the caller to fill in. */
  spawn(x, y, z, vx, vy, vz, color, w, len, life) {
    const p = this.items[this.next];
    this.next = (this.next + 1) % this.max;
    p.on = true; p.x = x; p.y = y; p.z = z; p.vx = vx; p.vy = vy; p.vz = vz;
    p.r = color.r; p.g = color.g; p.b = color.b; p.w = w; p.len = len; p.life = life;
    p.age = 0; p.stretch = 0; p.glow = 0; p.fall = 9.8; p.drag = 0.4; p.spin = 0; p.flags = 0;
    p.dx = 0; p.dy = 0; p.dz = 1;
    return p;
  }

  /** Writes one instance for this frame: centre, unit direction, width, length, colour. */
  put(x, y, z, dx, dy, dz, w, len, r, g, b, glow) {
    if (this.count >= this.max) return;
    const n = this.count++, m = this.mesh.instanceMatrix.array, o = n * 16, c = this.mesh.instanceColor.array;
    const h = Math.hypot(dx, dz), sx = h > 1e-4 ? dz / h : 1, sz = h > 1e-4 ? -dx / h : 0;
    m[o] = sx * w; m[o + 1] = 0; m[o + 2] = sz * w; m[o + 3] = 0;
    m[o + 4] = dy * sz * w; m[o + 5] = (dz * sx - dx * sz) * w; m[o + 6] = -dy * sx * w; m[o + 7] = 0;
    m[o + 8] = dx * len; m[o + 9] = dy * len; m[o + 10] = dz * len; m[o + 11] = 0;
    m[o + 12] = x; m[o + 13] = y; m[o + 14] = z; m[o + 15] = 1;
    c[n * 3] = r; c[n * 3 + 1] = g; c[n * 3 + 2] = b;
    this.glow.array[n] = glow;
  }

  update(dt) {
    this.count = 0;
    for (const p of this.items) {
      if (!p.on) continue;
      p.age += dt;
      if (p.age >= p.life) { p.on = false; continue; }
      const slow = Math.exp(-p.drag * dt);
      p.vx *= slow; p.vz *= slow; p.vy = p.vy * slow - p.fall * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      const floor = p.vy < 0 ? this.ground(p.x, p.z) : -1e9;
      if (p.y < floor + p.w * 0.4) {
        p.y = floor + p.w * 0.4;
        if (p.flags & LAND) { p.on = false; this.land(p); continue; }
        if (p.flags & BOUNCE) { p.flags &= ~BOUNCE; p.vy *= -0.38; p.vx *= 0.55; p.vz *= 0.55; p.spin *= 0.5; } else { p.vx = p.vy = p.vz = 0; p.fall = 0; p.spin = 0; p.stretch = 0; }
      }
      const speed = Math.hypot(p.vx, p.vy, p.vz);
      if (p.spin) {
        const a = p.age * p.spin;
        p.dx = Math.cos(a) * 0.8; p.dy = Math.sin(a * 0.7) * 0.6; p.dz = Math.sqrt(Math.max(0, 1 - p.dx * p.dx - p.dy * p.dy));
      } else if (speed > 0.3) {
        p.dx = p.vx / speed; p.dy = p.vy / speed; p.dz = p.vz / speed;
      }
      const left = 1 - p.age / p.life, fade = Math.min(1, left * 4), heat = p.flags & COOL ? left : 1;
      this.put(p.x, p.y, p.z, p.dx, p.dy, p.dz, p.w * fade, (p.len + speed * p.stretch) * (p.spin || speed > 0.3 ? 1 : 0.6) * fade, p.r * Math.min(1, heat * 1.6), p.g * heat, p.b * heat * heat, p.glow);
    }
  }

  land(p) {
    if (p.flags & DRAG_STAIN) {
      const l = rand(0.75, 0.35) + p.w * 4;
      this.stains.add(4 + (Math.random() * 4 | 0), p.x + p.dx * l * 0.25, p.z + p.dz * l * 0.25, Math.atan2(p.dz, p.dx), l, l * rand(0.55, 0.35));
    } else if (Math.random() < 0.5) {
      const s = p.w * rand(5.5, 3);
      this.stains.add(Math.random() * 4 | 0, p.x, p.z, rand(TAU), s, s);
    }
  }

  /** Call after every put() of the frame. */
  flush() {
    this.mesh.count = this.count;
    for (const a of [this.mesh.instanceMatrix, this.mesh.instanceColor, this.glow]) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, this.count * a.itemSize);
      a.needsUpdate = true;
    }
  }

  clear() { for (const p of this.items) p.on = false; }
}

// ---------- billboards: smoke and flame ----------

const FACE = 0, ALONG = 1, FLAT = 2, STRIDE = 16;

const PUFF_VERTEX = `
attribute vec3 iPos; attribute vec3 iAxis; attribute vec2 iSize; attribute vec4 iColor; attribute vec4 iFx;
uniform vec3 uFlashPos[2]; uniform vec3 uFlashColor[2]; uniform float uLight;
varying vec2 vUv; varying vec4 vColor; varying vec3 vLight; varying float vDepth; varying float vAdd;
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
  vUv = (vec2(mod(iFx.x, 4.0), floor(iFx.x / 4.0)) + 0.004 + (q + 0.5) * 0.992) * 0.25;
  vColor = iColor;
  vAdd = iFx.z;
  vLight = vec3(1.0);
  if (iFx.w > 0.5) {
    // Smoke: the sky lights its top, a flash lights all of it from inside.
    vLight = vec3(uLight * (1.0 + q.y * 0.55));
    for (int i = 0; i < 2; i++) {
      vec3 d = uFlashPos[i] - iPos;
      vLight += uFlashColor[i] / (1.0 + dot(d, d) * 1.6);
    }
  }
  vDepth = -mv.z;
  gl_Position = projectionMatrix * mv;
}`;

const PUFF_FRAGMENT = `
uniform sampler2D uMap; uniform vec3 uFog; uniform float uDensity;
varying vec2 vUv; varying vec4 vColor; varying vec3 vLight; varying float vDepth; varying float vAdd;
void main() {
  vec4 t = texture2D(uMap, vUv);
  t.rgb = vec3(dot(t.rgb, vec3(0.3333))); // the sheet is grey; whatever colour a browser has stirred into it is noise
  float a = t.a * vColor.a;
  if (a < 0.008) discard;
  float f = (1.0 - exp(-uDensity * uDensity * vDepth * vDepth)) * (1.0 - 0.6 * vAdd);
  gl_FragColor = vec4(mix(vColor.rgb * t.r * vLight, uFog, f), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  gl_FragColor = vec4(gl_FragColor.rgb * a, a * (1.0 - vAdd));
}`;

class Puffs {
  constructor(max, uniforms, order) {
    this.max = max;
    this.next = 0;
    this.count = 0;
    this.items = Array.from({ length: max }, () => ({ on: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, ax: 0, ay: 0, az: 0, age: 0, life: 1, w: 1, h: 1, grow: 0, color: SMOKE, alpha: 1, cell: 0, mode: 0, add: 0, lit: 0, drag: 0, rise: 0, spin: 0, attack: 0 }));
    const g = (this.geometry = new THREE.InstancedBufferGeometry());
    g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    this.buffer = new THREE.InstancedInterleavedBuffer(new Float32Array(max * STRIDE), STRIDE).setUsage(THREE.DynamicDrawUsage);
    [['iPos', 3, 0], ['iAxis', 3, 3], ['iSize', 2, 6], ['iColor', 4, 8], ['iFx', 4, 12]].forEach(([name, size, at]) => g.setAttribute(name, new THREE.InterleavedBufferAttribute(this.buffer, size, at)));
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      uniforms, vertexShader: PUFF_VERTEX, fragmentShader: PUFF_FRAGMENT, transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = order;
  }

  /** A short lived billboard. Returns it so the caller can set motion and looks. */
  spawn(cell, x, y, z, color, alpha, size, life) {
    const p = this.items[this.next];
    this.next = (this.next + 1) % this.max;
    p.on = true; p.cell = cell; p.x = x; p.y = y; p.z = z; p.color = color; p.alpha = alpha; p.w = p.h = size; p.life = life;
    p.vx = p.vy = p.vz = p.ay = p.az = 0; p.ax = rand(TAU);
    p.age = 0; p.grow = 0; p.mode = FACE; p.add = 0; p.lit = 0; p.drag = 0; p.rise = 0; p.spin = 0; p.attack = 0;
    return p;
  }

  put(cell, x, y, z, ax, ay, az, w, h, color, alpha, mode, add, lit) {
    if (this.count >= this.max) return;
    const a = this.buffer.array, o = this.count++ * STRIDE;
    a[o] = x; a[o + 1] = y; a[o + 2] = z; a[o + 3] = ax; a[o + 4] = ay; a[o + 5] = az; a[o + 6] = w; a[o + 7] = h;
    a[o + 8] = color.r; a[o + 9] = color.g; a[o + 10] = color.b; a[o + 11] = alpha;
    a[o + 12] = cell; a[o + 13] = mode; a[o + 14] = add; a[o + 15] = lit;
  }

  update(dt, windX, windZ) {
    this.count = 0;
    // Oldest first, so fresh smoke and flame lie over old.
    for (let i = 0; i < this.max; i++) {
      const p = this.items[(this.next + i) % this.max];
      if (!p.on) continue;
      p.age += dt;
      if (p.age >= p.life) { p.on = false; continue; }
      const slow = Math.exp(-p.drag * dt), t = p.age / p.life;
      p.vx = p.vx * slow + windX * p.lit * dt; p.vy = p.vy * slow + p.rise * dt; p.vz = p.vz * slow + windZ * p.lit * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      p.w += p.grow * dt * (1 - t);
      p.h += p.grow * dt * (1 - t);
      p.ax += p.spin * dt;
      const alpha = p.alpha * (p.lit ? (1 - t) * (1 - t * 0.3) : 1 - t * t) * (p.attack ? Math.min(1, p.age / p.attack) : 1);
      this.put(p.cell, p.x, p.y, p.z, p.ax, p.ay, p.az, p.w, p.h, p.color, alpha, p.mode, p.add, p.lit);
    }
  }

  flush() {
    this.geometry.instanceCount = this.count;
    this.buffer.clearUpdateRanges();
    this.buffer.addUpdateRange(0, this.count * STRIDE);
    this.buffer.needsUpdate = true;
  }

  clear() { for (const p of this.items) p.on = false; }
}

// ---------- blade trails ----------

const SAMPLES = 40, KEEP = 0.16, ROWS = 5;
// Rows across the blade, from the hilt side to the tip: how far in from the tip, and how solid.
const BAND = [1, 0.66, 0.46, 0.14, 0], SOLID = [0, 0.4, 0.07, 0.5, 0.95];

const BETWEEN = 4; // samples per frame
/** Between two points along the circle around a pivot. */
function arc(from, to, i, { x, y, z }, u) {
  const ax = from[i] - x, ay = from[i + 1] - y, az = from[i + 2] - z, bx = to[i] - x, by = to[i + 1] - y, bz = to[i + 2] - z;
  const a = Math.hypot(ax, ay, az) || 1, b = Math.hypot(bx, by, bz) || 1, angle = Math.acos(Math.max(-1, Math.min(1, (ax * bx + ay * by + az * bz) / (a * b)))), sin = Math.sin(angle);
  const p = sin > 0.01 ? Math.sin((1 - u) * angle) / sin : 1 - u, q = sin > 0.01 ? Math.sin(u * angle) / sin : u, r = a + (b - a) * u;
  return [x + (ax / a * p + bx / b * q) * r, y + (ay / a * p + by / b * q) * r, z + (az / a * p + bz / b * q) * r];
}

class Trails {
  constructor(max, light) {
    this.light = light;
    this.items = Array.from({ length: max }, () => ({ used: false, open: false, head: 0, n: 0, plain: true, core: null, edge: null, width: 1, s: new Float32Array(SAMPLES * 7), born: 0, pushes: 0, last: new Float32Array(6) }));
    const g = (this.geometry = new THREE.BufferGeometry());
    const attr = (name, size) => { const a = new THREE.BufferAttribute(new Float32Array(max * SAMPLES * ROWS * size), size).setUsage(THREE.DynamicDrawUsage); g.setAttribute(name, a); return a; };
    this.pos = attr('position', 3);
    this.color = attr('color', 4);
    const index = [];
    for (let n = 0; n < max; n++) for (let i = 0; i < SAMPLES - 1; i++) for (let r = 0; r < ROWS - 1; r++) {
      const k = (n * SAMPLES + i) * ROWS + r;
      index.push(k, k + 1, k + ROWS, k + 1, k + ROWS + 1, k + ROWS);
    }
    g.setIndex(index);
    this.mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 9;
    this.time = 0;
  }

  open({ element = 'plain', width = 1 } = {}) {
    const t = this.items.find((i) => !i.used) ?? this.items.reduce((a, b) => (a.born < b.born ? a : b));
    Object.assign(t, { used: true, open: true, head: 0, n: 0, pushes: 0, born: this.time, width, plain: element === 'plain', core: ELEMENTS[element].core, edge: ELEMENTS[element].edge });
    const serial = (t.serial = (t.serial ?? 0) + 1), mine = () => t.serial === serial;
    return {
      /** The inner and the outer point of the edge now, and the point it is swung around. */
      push: (root, tip, pivot) => { if (mine() && t.open) this.push(t, root, tip, pivot); },
      end: () => { if (mine()) t.open = false; },
    };
  }

  sample(t, ax, ay, az, bx, by, bz, time) {
    const o = t.head * 7, s = t.s;
    s[o] = ax; s[o + 1] = ay; s[o + 2] = az; s[o + 3] = bx; s[o + 4] = by; s[o + 5] = bz; s[o + 6] = time;
    t.head = (t.head + 1) % SAMPLES;
    t.n = Math.min(SAMPLES, t.n + 1);
  }

  push(t, root, tip, pivot) {
    const l = t.last, now = [root.x, root.y, root.z, tip.x, tip.y, tip.z];
    // A fast swing turns by a quarter of a circle between two frames: fill the arc around the shoulder.
    if (t.pushes++) for (let k = 1; k < BETWEEN; k++) {
      const u = k / BETWEEN;
      this.sample(t, ...arc(l, now, 0, pivot, u), ...arc(l, now, 3, pivot, u), this.time - (1 - u) / 60);
    }
    this.sample(t, ...now, this.time);
    l.set(now);
  }

  update(dt) {
    this.time += dt;
    const pos = this.pos.array, col = this.color.array, light = this.light.value;
    this.items.forEach((t, n) => {
      let o = n * SAMPLES * ROWS, shown = 0, x = 0, y = 0, z = 0;
      for (let i = 0; t.used && i < t.n; i++) {
        const at = (t.head - 1 - i + SAMPLES * 2) % SAMPLES, k = at * 7, s = t.s, age = Math.max(0, (this.time - s[k + 6]) / KEEP);
        if (age >= 1) break;
        const left = 1 - age, torn = hash(at * 3.7) * age;
        // The ribbon thins towards the tip line as it ages and frays at the tail.
        const reach = Math.min(1, left * (0.4 + t.width * 0.5)) * (1 - torn * 0.6), over = (hash(at * 9.1) - 0.5) * age * age * 0.2;
        for (let r = 0; r < ROWS; r++, o++) {
          const u = 1 - reach * BAND[r] + over;
          x = s[k] + (s[k + 3] - s[k]) * u; y = s[k + 1] + (s[k + 4] - s[k + 1]) * u; z = s[k + 2] + (s[k + 5] - s[k + 2]) * u;
          pos[o * 3] = x; pos[o * 3 + 1] = y; pos[o * 3 + 2] = z;
          const tip = r === ROWS - 1;
          if (t.plain) {
            const v = (tip ? 0.7 : r === 3 ? 0.34 : 0.17) * light;
            col[o * 4] = v * 0.93; col[o * 4 + 1] = v * 0.97; col[o * 4 + 2] = v;
          } else {
            const c = tip ? t.core : t.edge;
            col[o * 4] = c.r; col[o * 4 + 1] = c.g; col[o * 4 + 2] = c.b;
          }
          col[o * 4 + 3] = SOLID[r] * (t.plain ? 0.85 : 1.1) * Math.min(1, left * 1.5) * (torn > 0.5 ? 0.25 : 1);
        }
        shown++;
      }
      if (t.used && !t.open && !shown) t.used = false;
      // Unused rows collapse onto the last point and are fully clear.
      for (const end = (n + 1) * SAMPLES * ROWS; o < end; o++) {
        pos[o * 3] = x; pos[o * 3 + 1] = y; pos[o * 3 + 2] = z; col[o * 4 + 3] = 0;
      }
    });
    this.pos.needsUpdate = this.color.needsUpdate = true;
  }

  clear() { for (const t of this.items) t.used = t.open = false; }
}

// ---------- the whole thing ----------

export function createFx(scene, { ground, phone = false }) {
  const cap = (n) => (phone ? n >> 1 : n);
  const many = (n) => Math.round(phone ? n * 0.65 : n);
  const uniforms = {
    uMap: { value: airSheet() }, uFog: { value: new THREE.Color() }, uDensity: { value: 0 }, uLight: { value: 1 },
    uFlashPos: { value: [new THREE.Vector3(), new THREE.Vector3()] }, uFlashColor: { value: [new THREE.Color(0), new THREE.Color(0)] },
  };
  const stains = new Stains(cap(480), ground, stainSheet());
  const shards = new Shards(cap(1400), ground, stains);
  const smoke = new Puffs(cap(440), uniforms, 7);
  const fire = new Puffs(cap(440), uniforms, 8);
  const trails = new Trails(cap(8), uniforms.uLight);
  const lights = [0, 1].map(() => ({ light: new THREE.PointLight(0xffffff, 0, 12, 1.7), age: 0, life: 0, peak: 0 }));
  scene.add(stains.mesh, shards.mesh, smoke.mesh, fire.mesh, trails.mesh, ...lights.map((l) => l.light));

  const campfires = new Set(), loot = new Set(), bullets = [];
  for (let i = 0; i < cap(32); i++) bullets.push({ on: false, x: 0, y: 0, z: 0, dx: 0, dy: 0, dz: 0, far: 0, gone: 0, width: 1, speed: 90, core: null, edge: null });
  let nextBullet = 0, time = 0, marked = null;

  function flash(x, y, z, color, intensity, life, reach) {
    const spent = (l) => (l.life ? l.age / l.life : 1);
    const slot = spent(lights[0]) >= spent(lights[1]) ? lights[0] : lights[1];
    slot.age = 0; slot.life = life; slot.peak = intensity;
    slot.light.position.set(x, y, z);
    slot.light.color.copy(color).multiplyScalar(1 / Math.max(color.r, color.g, color.b));
    slot.light.distance = reach;
    slot.light.intensity = intensity;
  }

  // ----- building blocks -----

  /** A rolling lump of smoke or dust. */
  function puff(x, y, z, vx, vy, vz, color, alpha, size, grow, life, drag = 2.5) {
    const p = smoke.spawn(Math.random() * 4 | 0, x, y, z, color, alpha, size, life);
    p.vx = vx; p.vy = vy; p.vz = vz; p.grow = grow; p.drag = drag; p.lit = 1; p.spin = jitter(0.7); p.rise = 0.12; p.attack = 0.03;
    return p;
  }

  /** A flame tongue that leaps along its velocity. */
  function lick(x, y, z, vx, vy, vz, element, size, life, delay = 0) {
    const e = ELEMENTS[element], speed = Math.hypot(vx, vy, vz) || 1;
    for (let layer = 0; layer < 2; layer++) {
      const p = fire.spawn(4 + (Math.random() * 4 | 0), x, y, z, layer ? e.core : e.edge, layer ? 0.9 : 0.85, size, life * (layer ? 0.7 : 1));
      p.mode = ALONG; p.ax = vx / speed; p.ay = vy / speed; p.az = vz / speed;
      p.vx = vx; p.vy = vy; p.vz = vz; p.drag = 4; p.rise = 1.5; p.grow = size * 1.4;
      p.attack = delay; p.w = size * (layer ? 1.2 : 2.1); p.h = size * (layer ? 0.55 : 1.15); p.add = layer ? 0.5 : 0.15;
    }
  }

  /** A hard star of light. */
  function star(x, y, z, color, size, life = 0.05) {
    const p = fire.spawn(11, x, y, z, color, 1, size, life);
    p.add = 0.7;
    return p;
  }

  /** One thrown ray of flash, pointing along (dx, dy, dz) from the point. */
  function ray(x, y, z, dx, dy, dz, length, width, color, life = 0.055) {
    const p = fire.spawn(8, x + dx * length * 0.45, y + dy * length * 0.45, z + dz * length * 0.45, color, 1, 1, life);
    p.mode = ALONG; p.ax = dx; p.ay = dy; p.az = dz; p.w = length; p.h = width; p.add = 0.55;
  }

  function spark(x, y, z, vx, vy, vz, color, life = rand(0.45, 0.15), w = rand(0.028, 0.016)) {
    const p = shards.spawn(x, y, z, vx, vy, vz, color, w, 0.04, life);
    p.glow = 1; p.stretch = 0.035; p.drag = 1.5; p.flags = BOUNCE | COOL;
    return p;
  }

  /** Sparks thrown in a cone about (dx, dz). */
  function sparkFan(x, y, z, dx, dz, n, speed, spread, color) {
    for (let i = 0; i < n; i++) {
      const v = rand(speed, speed * 0.3);
      spark(x, y, z, (dx + jitter(spread)) * v, jitter(spread) * v * 0.6 + rand(2.2, 0.3), (dz + jitter(spread)) * v, color);
    }
  }

  /** A jagged crackle from one point to another, alive for a moment. */
  function zap(x, y, z, tx, ty, tz, color, w = 0.022, life = 0.07) {
    const steps = 4;
    let px = x, py = y, pz = z;
    for (let i = 1; i <= steps; i++) {
      const u = i / steps, j = i < steps ? 0.16 : 0;
      const nx = x + (tx - x) * u + jitter(j), ny = y + (ty - y) * u + jitter(j), nz = z + (tz - z) * u + jitter(j);
      const len = Math.hypot(nx - px, ny - py, nz - pz) || 1;
      const p = shards.spawn((px + nx) / 2, (py + ny) / 2, (pz + nz) / 2, 0, 0, 0, color, w, len * 1.7, life);
      p.glow = 1; p.fall = 0; p.dx = (nx - px) / len; p.dy = (ny - py) / len; p.dz = (nz - pz) / len;
      px = nx; py = ny; pz = nz;
    }
  }

  function drop(x, y, z, vx, vy, vz, w, color = BLOOD, flags = LAND, glow = 0.22) {
    const p = shards.spawn(x, y, z, vx, vy, vz, color, w, w * 2, 2.5);
    p.fall = 13; p.drag = 0.7; p.stretch = 0.03; p.glow = glow; p.flags = flags;
    return p;
  }

  function chunk(x, y, z, vx, vy, vz, kind) {
    const k = DEBRIS[kind], w = k.w * rand(1.45, 0.6);
    const p = shards.spawn(x, y, z, vx, vy, vz, k.color, w, w * k.len * rand(1.3, 0.7), rand(2.2, 1.1));
    p.fall = 12; p.spin = jitter(16); p.flags = BOUNCE;
  }

  function debris(x, y, z, dx, dz, kind, n, speed) {
    for (let i = 0; i < n; i++) {
      const v = rand(speed, speed * 0.35);
      chunk(x, y, z, (dx + jitter(0.7)) * v, rand(speed * 0.9, 1), (dz + jitter(0.7)) * v, kind);
    }
  }

  // ----- hits -----

  function blood({ x, y, z, dx, dz, power = 1 }) {
    const p = Math.min(1.5, Math.max(0, power)), side = () => jitter(0.34);
    // The heart of the spray: thick wet drops going the way the blow went.
    for (let i = many(22 + p * 46); i--;) {
      const v = rand(5 + p * 4, 0.8), s = side(), big = Math.random() * Math.random();
      const q = drop(x + jitter(0.08), y + jitter(0.14), z + jitter(0.08), (dx - dz * s) * v, rand(3.4, -0.8), (dz + dx * s) * v, 0.028 + big * 0.085, i % 3 ? BLOOD : BLOOD_WET, LAND, i % 3 ? 0.12 : 0.25);
      q.stretch = rand(0.045, 0.008);
    }
    // A few long ropes that arc out and drag a mark where they land.
    for (let i = many(3 + p * 5); i--;) {
      const v = rand(5.5 + p * 3, 2.5), s = side() * 0.8;
      const q = drop(x, y + jitter(0.1), z, (dx - dz * s) * v, rand(3.6, 1), (dz + dx * s) * v, rand(0.065, 0.042), BLOOD_WET, LAND | DRAG_STAIN);
      q.stretch = 0.11; q.fall = 12;
    }
    // Clots, and the back splash towards the blade.
    for (let i = many(2 + p * 5); i--;) drop(x, y, z, dx * rand(3, 0.5) + jitter(1), rand(2.5), dz * rand(3, 0.5) + jitter(1), rand(0.11, 0.075), BLOOD_DARK);
    for (let i = many(4 + p * 6); i--;) drop(x, y, z, -dx * rand(3) + jitter(1.8), rand(2.6), -dz * rand(3) + jitter(1.8), rand(0.05, 0.025));
    // Torn sheets of it, thrown out and gone in a blink.
    for (let i = 0; i < 2 + p * 3; i++) {
      const s = i ? jitter(0.5) : 0, v = rand(3.5 + p * 3, 1.5), size = (0.45 + p * 0.55) * rand(1.15, 0.6);
      const m = smoke.spawn(12 + (i & 1), x + (dx - dz * s) * size * 0.35, y + jitter(0.1), z + (dz + dx * s) * size * 0.35, i % 2 ? BLOOD_WET : BLOOD, 1, size, rand(0.22, 0.13));
      m.mode = ALONG; m.ax = dx - dz * s; m.ay = jitter(0.25); m.az = dz + dx * s; m.lit = 1;
      const n = Math.hypot(m.ax, m.ay, m.az);
      m.ax /= n; m.ay /= n; m.az /= n; m.vx = m.ax * v; m.vy = m.ay * v; m.vz = m.az * v; m.drag = 5; m.grow = size * 3;
    }
    for (let i = 0; i < 1 + p * 3; i++) {
      const v = rand(4.5, 0.8), m = puff(x + dx * 0.1, y + jitter(0.1), z + dz * 0.1, dx * v + jitter(0.7), jitter(0.8), dz * v + jitter(0.7), BLOOD_DARK, 0.7, 0.22 + p * 0.16, 2.4 + p, rand(0.3, 0.16), 6);
      m.rise = -1;
    }
    // Lands at once: a smear on the ground along the blow.
    const reach = 0.5 + p * 0.7;
    stains.add(4 + (Math.random() * 4 | 0), x + dx * reach, z + dz * reach, Math.atan2(dz, dx) + jitter(0.2), 0.9 + p * 0.9, 0.5 + p * 0.35, { grow: 0.3 });
    if (p > 0.6) stains.add(Math.random() * 4 | 0, x + dx * 0.3 + jitter(0.2), z + dz * 0.3 + jitter(0.2), rand(TAU), 0.5 + p * 0.4, 0.5 + p * 0.4);
  }

  function pool({ x, z, size = 1 }) {
    stains.add(8 + (Math.random() * 4 | 0), x, z, rand(TAU), size * 1.8, size * 1.45, { grow: 7 });
    stains.add(Math.random() * 4 | 0, x + jitter(size * 0.3), z + jitter(size * 0.3), rand(TAU), size * 1.3, size * 1.3, { grow: 3.5 });
  }

  function sparks({ x, y, z, dx, dz, power = 1 }) {
    sparkFan(x, y, z, dx, dz, many(8 + power * 18), 6 + power * 4, 0.7, ELEMENTS.plain.core);
    star(x, y, z, ELEMENTS.plain.core, 0.25 + power * 0.25);
    puff(x, y, z, dx * 0.8, 0.5, dz * 0.8, SMOKE, 0.35, 0.18, 1, 0.5);
  }

  function chips({ x, y, z, dx, dz, kind = 'dirt' }) {
    debris(x, y, z, dx, dz, kind, many(12), 4);
    for (let i = 0; i < 3; i++) puff(x, y + 0.05, z, dx * rand(1.5) + jitter(0.4), rand(0.7, 0.1), dz * rand(1.5) + jitter(0.4), kind === 'dirt' ? DUST : SMOKE, 0.4, 0.22, 1.1, rand(0.7, 0.4));
  }

  function slam({ x, z, power = 1 }) {
    const y = ground(x, z), p = power;
    for (let i = many(10 + p * 22); i--;) {
      const a = rand(TAU), v = rand(2.5 + p * 2, 0.5);
      chunk(x + Math.cos(a) * 0.3, y + 0.1, z + Math.sin(a) * 0.3, Math.cos(a) * v, rand(3.5 + p * 2, 1), Math.sin(a) * v, Math.random() < 0.72 ? 'dirt' : 'stone');
    }
    // Dust rolls out in uneven tongues.
    for (let i = many(7 + p * 8); i--;) {
      const a = rand(TAU), v = rand(3 + p * 3, 0.6), near = rand(0.45, 0.1);
      puff(x + Math.cos(a) * near, y + 0.15, z + Math.sin(a) * near, Math.cos(a) * v, rand(1.3, 0.1), Math.sin(a) * v, DUST, rand(0.75, 0.45), 0.35 + p * 0.25, 1.4 + p, rand(1.4, 0.7), 3.2);
    }
    for (let i = 0; i < 3 + p * 3; i++) {
      const a = rand(TAU), far = rand(0.7 * p);
      stains.add(Math.random() * 4 | 0, x + Math.cos(a) * far, z + Math.sin(a) * far, a, 0.4 + p * rand(0.7, 0.2), 0.3 + p * rand(0.5, 0.15), { color: SCUFF, alpha: 0.6, life: 25 });
    }
  }

  function muzzle({ x, y, z, dx, dz, size = 1, element = 'plain' }) {
    const e = ELEMENTS[element], s = size, big = Math.sqrt(s);
    // The flash: one long tongue forward, two at the sides, short ragged ones, a hard core.
    ray(x, y, z, dx, 0, dz, 0.55 + s * 0.75, 0.3 + s * 0.2, e.core);
    ray(x, y, z, dx, 0, dz, 0.75 + s * 0.95, 0.5 + s * 0.35, e.edge, 0.065);
    for (let side = -1; side <= 1; side += 2) {
      const c = Math.cos(1.25), n = Math.sin(1.25) * side;
      ray(x, y, z, dx * c - dz * n, jitter(0.15), dz * c + dx * n, 0.28 + s * 0.32, 0.2 + s * 0.12, e.core, 0.045);
    }
    for (let i = 0; i < 3; i++) ray(x, y, z, dx + jitter(0.5), jitter(0.7), dz + jitter(0.5), (0.3 + s * 0.3) * rand(1.2, 0.6), 0.14 + s * 0.08, e.edge, 0.06);
    star(x + dx * 0.08, y, z + dz * 0.08, e.core, 0.35 + s * 0.35);
    const halo = fire.spawn(9, x + dx * 0.3, y, z + dz * 0.3, e.edge, 0.55, 1.1 + s, 0.08);
    halo.add = 1;
    sparkFan(x + dx * 0.2, y, z + dz * 0.2, dx, dz, many(5 + s * 11), 8 + s * 4, 0.28, e.core);
    // Black powder: a dirty cloud that shoots out, stalls and hangs.
    for (let i = many(8 + s * 10); i--;) {
      const v = rand(5 + s * 4.5, 0.5), dirty = Math.random();
      puff(x + dx * 0.15, y + jitter(0.05), z + dz * 0.15, (dx + jitter(0.2)) * v, jitter(0.5) + 0.15, (dz + jitter(0.2)) * v, dirty < 0.35 ? SOOT : dirty < 0.8 ? SMOKE : PALE, rand(0.9, 0.55), (0.14 + rand(0.14)) * big, (0.8 + rand(0.7)) * big, rand(1.9, 1.3) * (0.75 + s * 0.15), 3.4);
    }
    // The pan blows a little smoke sideways.
    for (let i = 0; i < 3; i++) puff(x - dx * 0.25, y + 0.05, z - dz * 0.25, -dz * jitter(0.8), rand(1, 0.3), dx * jitter(0.8), SMOKE, 0.45, 0.12, 0.7 * big, 0.9);
    flash(x + dx * 0.4, y + 0.3, z + dz * 0.4, e.core, 25 + s * 35, 0.11 + s * 0.03, 8 + s * 4);
  }

  /** speed: real metres per second. A slow bullet can be seen coming and dodged; it leaves no line behind. */
  function tracer({ x, y, z, tx, ty, tz, width = 1, element = 'plain', speed = 90 }) {
    const far = Math.hypot(tx - x, ty - y, tz - z) || 1, b = bullets[nextBullet];
    nextBullet = (nextBullet + 1) % bullets.length;
    b.on = true; b.x = x; b.y = y; b.z = z; b.dx = (tx - x) / far; b.dy = (ty - y) / far; b.dz = (tz - z) / far;
    b.far = far; b.gone = 0; b.width = width; b.speed = speed; b.core = ELEMENTS[element].core; b.edge = ELEMENTS[element].edge;
    const stop = () => { b.on = false; };
    if (speed < 60) return stop;
    const line = smoke.spawn(10, (x + tx) / 2, (y + ty) / 2, (z + tz) / 2, PALE, 0.6, 1, 0.35);
    line.mode = ALONG; line.ax = b.dx; line.ay = b.dy; line.az = b.dz; line.w = far; line.h = 0.11 * width + 0.05; line.lit = 1; line.attack = 0.04;
    return stop;
  }

  function impact({ x, y, z, dx, dz, element = 'plain', power = 1 }) {
    const e = ELEMENTS[element], p = power;
    star(x, y, z, element === 'blood' ? e.edge : e.core, 0.3 + p * 0.4, 0.06);
    if (element === 'fire') {
      for (let i = many(5 + p * 6); i--;) lick(x, y + jitter(0.2), z, dx * rand(3) + jitter(1.4), rand(2.6, 0.3), dz * rand(3) + jitter(1.4), 'fire', 0.16 + p * 0.14, rand(0.35, 0.18));
      sparkFan(x, y, z, dx, dz, many(8 + p * 8), 5, 0.9, e.core);
      puff(x, y + 0.3, z, dx, 0.8, dz, SOOT, 0.55, 0.3, 1.1, 0.9);
      flash(x, y + 0.3, z, e.edge, 20 * p, 0.18, 7);
    } else if (element === 'rot') {
      for (let i = many(10 + p * 14); i--;) drop(x, y, z, dx * rand(3.5) + jitter(1.6), rand(2.8), dz * rand(3.5) + jitter(1.6), rand(0.07, 0.03), e.edge, 0, 0.35).life = 0.7;
      for (let i = 0; i < 4; i++) puff(x, y, z, dx * rand(1.6) + jitter(0.5), jitter(0.4), dz * rand(1.6) + jitter(0.5), FUME, 0.65, 0.25, 0.9, rand(0.9, 0.5));
    } else if (element === 'storm') {
      for (let i = many(4 + p * 4); i--;) zap(x, y, z, x + jitter(0.5 + p * 0.3), y + jitter(0.6), z + jitter(0.5 + p * 0.3), Math.random() < 0.5 ? e.core : e.edge, 0.028, rand(0.14, 0.06));
      sparkFan(x, y, z, dx, dz, many(6 + p * 8), 6, 0.9, e.core);
      flash(x, y + 0.2, z, e.edge, 22 * p, 0.12, 7);
    } else if (element === 'blood') {
      blood({ x, y, z, dx, dz, power: p * 0.6 });
    } else {
      sparkFan(x, y, z, dx, dz, many(4 + p * 5), 5, 0.8, e.core);
      puff(x, y, z, dx * 1.2, 0.3, dz * 1.2, SMOKE, 0.45, 0.2, 1, 0.55);
    }
  }

  // ----- weapon reactions -----

  const around = (n, fn) => {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU + jitter(0.45);
      fn(Math.cos(a), Math.sin(a), i);
    }
  };

  const BURSTS = {
    explosion(x, y, z, r) {
      const f = ELEMENTS.fire, k = ELEMENTS.rot;
      star(x, y, z, f.core, r * 1.4, 0.08);
      around(many(9), (c, s) => ray(x, y, z, c, rand(0.7, -0.1), s, r * rand(1, 0.6), 0.45, f.core, 0.08));
      around(many(18), (c, s, i) => {
        const v = r * rand(5.5, 2);
        lick(x, y, z, c * v, rand(r * 3.2, 0.3), s * v, i % 4 === 1 ? 'rot' : 'fire', r * rand(0.34, 0.2), rand(0.45, 0.22));
      });
      for (let i = many(30); i--;) spark(x, y, z, jitter(r * 6), rand(r * 4.5), jitter(r * 6), i % 4 ? f.core : k.core, rand(0.8, 0.3));
      around(many(11), (c, s, i) => puff(x + c * 0.2, y, z + s * 0.2, c * r * rand(2.6, 1), rand(1.8, 0.4), s * r * rand(2.6, 1), i % 4 ? SOOT : FUME, 0.75, r * 0.35, r * 1.1, rand(1.7, 1)));
      debris(x, ground(x, z) + 0.1, z, 0, 0, 'dirt', many(14), 3 + r);
      stains.add(8 + (Math.random() * 4 | 0), x, z, rand(TAU), r * 1.3, r * 1.1, { color: SCUFF, alpha: 0.7, life: 30 });
      for (let i = 0; i < 6; i++) stains.add(Math.random() * 4 | 0, x + jitter(r * 0.7), z + jitter(r * 0.7), rand(TAU), r * 0.4, r * 0.3, { color: SCUFF, alpha: 0.6, life: 30 });
      flash(x, y + 0.6, z, f.edge, 110, 0.35, r * 6);
    },
    spread(x, y, z, r) {
      const f = ELEMENTS.fire, w = ELEMENTS.storm;
      star(x, y, z, w.core, r * 0.7, 0.07);
      around(many(7), (c, s) => {
        // A burning streak that jumps out and leaves flame where it went.
        const p = spark(x, y, z, c * r * 4.2, rand(2.8, 1.2), s * r * 4.2, f.edge, 0.45, 0.07);
        p.stretch = 0.09;
        zap(x, y, z, x + c * r * 0.8, y + jitter(0.3), z + s * r * 0.8, w.core, 0.025, 0.12);
        for (let j = 1; j <= 4; j++) {
          const far = (r * j) / 4.3;
          const gx = x + c * far + jitter(0.12), gz = z + s * far + jitter(0.12);
          lick(gx, ground(gx, gz) + 0.15, gz, c * 0.8, rand(2.4, 1.2), s * 0.8, 'fire', rand(0.34, 0.22), 0.25 + j * 0.11, j * 0.05);
          if (j % 2) stains.add(Math.random() * 4 | 0, gx, gz, rand(TAU), 0.5, 0.35, { color: SCUFF, alpha: 0.6, life: 20 });
        }
      });
      flash(x, y + 0.5, z, f.edge, 60, 0.3, r * 5);
    },
    cauterize(x, y, z, r) {
      const f = ELEMENTS.fire;
      star(x, y, z, f.core, r * 0.6, 0.07);
      for (let i = many(16); i--;) puff(x + jitter(r * 0.3), y + jitter(0.3), z + jitter(r * 0.3), jitter(r * 1.4), rand(3.4, 0.8), jitter(r * 1.4), i % 3 ? SOOT : PALE, 0.7, 0.18, r * 0.8, rand(1.3, 0.6), 2.8);
      for (let i = many(26); i--;) {
        const p = spark(x + jitter(r * 0.3), y, z + jitter(r * 0.3), jitter(r * 2), rand(3.5, 0.5), jitter(r * 2), f.edge, rand(1.3, 0.4), rand(0.04, 0.02));
        p.fall = 2.5; p.stretch = 0.01;
      }
      for (let i = many(14); i--;) drop(x, y, z, jitter(r * 2.5), rand(2.5), jitter(r * 2.5), rand(0.07, 0.035), BLOOD_DARK);
      flash(x, y + 0.3, z, f.edge, 40, 0.3, r * 5);
    },
    collapse(x, y, z, r) {
      const k = ELEMENTS.rot, w = ELEMENTS.storm;
      // Everything is snatched inwards, then cracks.
      around(many(26), (c, s, i) => {
        const far = r * rand(1.15, 0.7), h = jitter(0.5);
        const p = shards.spawn(x + c * far, y + h, z + s * far, -c * far * 6, -h * 6, -s * far * 6, i % 2 ? k.core : w.core, 0.04, 0.05, 0.17);
        p.glow = 1; p.fall = 0; p.drag = 0; p.stretch = 0.045;
      });
      around(many(10), (c, s) => puff(x + c * r, y, z + s * r, -c * r * 4, 0, -s * r * 4, FUME, 0.6, r * 0.45, -0.4, 0.4, 3));
      around(many(6), (c, s) => zap(x + c * r, y + jitter(0.4), z + s * r, x, y, z, w.core, 0.03, 0.2));
      star(x, y, z, w.core, r * 0.9, 0.12);
      star(x, y, z, k.core, r * 0.55, 0.18);
      flash(x, y + 0.4, z, k.core, 45, 0.25, r * 5);
    },
    wither(x, y, z, r) {
      const k = ELEMENTS.rot;
      star(x, y, z, k.edge, r * 0.6, 0.07);
      for (let i = many(36); i--;) drop(x, y + jitter(0.3), z, jitter(r * 3.2), rand(3, -0.3), jitter(r * 3.2), rand(0.09, 0.035), i % 3 ? BLOOD_DARK : k.edge, LAND, i % 3 ? 0.1 : 0.45);
      around(many(10), (c, s) => {
        const p = puff(x, y + jitter(0.3), z, c * r * rand(1.8, 0.6), rand(0.8), s * r * rand(1.8, 0.6), FUME, 0.75, r * 0.3, r * 0.6, rand(1.6, 0.9));
        p.rise = -0.35;
      });
      for (let i = many(14); i--;) {
        const p = shards.spawn(x + jitter(r * 0.5), y + jitter(0.6), z + jitter(r * 0.5), jitter(2.5), jitter(1.5), jitter(2.5), FLY, 0.05, 0.07, rand(1.3, 0.6));
        p.fall = 0; p.spin = rand(40, 20);
      }
      for (let i = 0; i < 4; i++) stains.add(Math.random() * 4 | 0, x + jitter(r * 0.5), z + jitter(r * 0.5), rand(TAU), r * 0.6, r * 0.5, { color: BLOOD_DARK, alpha: 0.85 });
    },
    rupture(x, y, z, r) {
      const w = ELEMENTS.storm;
      star(x, y, z, w.core, r * 0.9, 0.06);
      around(many(5), (c, s) => blood({ x, y, z, dx: c, dz: s, power: 0.55 }));
      for (let i = many(5); i--;) puff(x, y, z, jitter(r * 3), rand(r), jitter(r * 3), BLOOD, 0.9, r * 0.35, r * 1.8, rand(0.35, 0.2), 6);
      around(many(7), (c, s) => zap(x, y, z, x + c * r, y + jitter(0.7), z + s * r, w.core, 0.028, 0.13));
      for (let i = many(20); i--;) spark(x, y, z, jitter(r * 6), rand(r * 3.5), jitter(r * 6), w.core);
      flash(x, y + 0.4, z, rgb(1.5, 0.35, 0.4), 45, 0.2, r * 5);
    },
  };

  // ----- things that keep going -----

  /** Light spilled on the ground, laid along the slope. */
  function shine(x, z, angle, w, h, color, alpha, add = 1) {
    const e = 0.4, sx = (ground(x + e, z) - ground(x - e, z)) / (2 * e), sz = (ground(x, z + e) - ground(x, z - e)) / (2 * e);
    fire.put(9, x, ground(x, z) + 0.08, z, angle, sx, sz, w, h, color, alpha, FLAT, add, 0);
  }

  /** Flames, drips, flies and crackle on a marked body. All on its outline, so the figure stays readable. */
  function mark({ x, y, z, h, r, element, n }, id, dt) {
    const e = ELEMENTS[element];
    if (element === 'fire') {
      for (let i = 0; i < 2 + n * 3; i++) {
        const seed = id * 17 + i, cycle = time * (1.7 + hash(seed) * 1.1) + hash(seed + 5), t = cycle % 1, turn = hash(seed * 3 + Math.floor(cycle)) * TAU;
        const at = h * (0.22 + 0.72 * hash(seed + 9 + Math.floor(cycle))), size = (0.19 + n * 0.055) * Math.sin(Math.PI * Math.min(1, t * 0.85 + 0.1));
        const fx = x + Math.cos(turn) * r * 1.1, fz = z + Math.sin(turn) * r * 1.1, fy = y + at + t * 0.3 + size * 0.7;
        fire.put(4 + (seed & 3), fx, fy, fz, Math.cos(turn) * 0.12, 0.98, Math.sin(turn) * 0.12, size * 2.6, size * 1.15, e.edge, 0.92, ALONG, 0.15, 0);
        fire.put(4 + ((seed + 1) & 3), fx, fy - size * 0.35, fz, 0, 1, 0, size * 1.5, size * 0.6, e.core, 0.9, ALONG, 0.45, 0);
      }
      if (Math.random() < n * 4 * dt) spark(x + jitter(r), y + rand(h), z + jitter(r), jitter(0.4), rand(1.6, 0.6), jitter(0.4), e.core, 0.6, 0.018).fall = -0.5;
      if (Math.random() < n * 1.5 * dt) puff(x, y + h, z, 0, 0.6, 0, SOOT, 0.3, 0.2, 0.5, 1.1);
    } else if (element === 'rot') {
      if (Math.random() < n * 11 * dt) {
        const a = rand(TAU);
        const p = drop(x + Math.cos(a) * r, y + h * rand(0.85, 0.35), z + Math.sin(a) * r, 0, 0, 0, rand(0.055, 0.035), e.edge, 0, 0.7);
        p.fall = 6; p.stretch = 0.1; p.life = 0.55;
      }
      if (Math.random() < n * 4 * dt) puff(x + jitter(r * 1.6), y + h * rand(1.05, 0.5), z + jitter(r * 1.6), 0, 0.45, 0, FUME, 0.7, 0.28, 0.55, rand(1.1, 0.7));
      // Slime hangs and stretches from the outline.
      for (let i = 0; i < 1 + n * 3; i++) {
        const seed = id * 29 + i, a = hash(seed) * TAU, t = (time * (0.5 + hash(seed + 5) * 0.4) + hash(seed + 1)) % 1;
        const c = i & 1 ? e.core : e.edge;
        shards.put(x + Math.cos(a) * r * 1.08, y + h * (0.4 + 0.5 * hash(seed + 2)) - t * t * 0.4, z + Math.sin(a) * r * 1.08, 0, -1, 0, 0.075 * (1 - t * 0.6), 0.1 + t * 0.3, c.r * 0.7, c.g * 0.7, c.b * 0.7, 0.75);
      }
      // Flies circle the head.
      for (let i = 0; i < n * 5; i++) {
        const seed = id * 31 + i, a = time * (3 + hash(seed) * 4) * (i & 1 ? -1 : 1) + hash(seed + 2) * TAU, far = r * (1.1 + 0.8 * hash(seed + 3)) + Math.sin(time * 11 + seed) * 0.07;
        shards.put(x + Math.cos(a) * far, y + h * (0.8 + 0.35 * hash(seed + 4)) + Math.sin(time * 9 + seed * 2) * 0.11, z + Math.sin(a) * far, -Math.sin(a), 0, Math.cos(a), 0.06, 0.075, FLY.r, FLY.g, FLY.b, 0);
      }
    } else if (element === 'storm') {
      // Crackle that jumps to a new place a dozen times a second.
      for (let i = 0; i < n * 2; i++) {
        const seed = id * 13 + i * 7 + Math.floor(time * 13 + i * 0.37) * 101;
        let a = hash(seed) * TAU, ht = h * (0.15 + 0.8 * hash(seed + 1)), px = x + Math.cos(a) * r * 1.12, py = y + ht, pz = z + Math.sin(a) * r * 1.12;
        for (let k = 1; k <= 3; k++) {
          a += (hash(seed + k * 3) - 0.5) * 1.6;
          const nx = x + Math.cos(a) * r * (1 + hash(seed + k) * 0.55), ny = py + (hash(seed + k * 5) - 0.5) * 0.55, nz = z + Math.sin(a) * r * (1 + hash(seed + k) * 0.55);
          const len = Math.hypot(nx - px, ny - py, nz - pz) || 1, c = k === 2 ? e.edge : e.core;
          shards.put((px + nx) / 2, (py + ny) / 2, (pz + nz) / 2, (nx - px) / len, (ny - py) / len, (nz - pz) / len, 0.03, len * 1.25, c.r, c.g, c.b, 1);
          px = nx; py = ny; pz = nz;
        }
        if (i === 0) fire.put(9, px, py, pz, 0, 0, 0, 0.6, 0.6, e.edge, 0.35, FACE, 1, 0);
      }
      if (Math.random() < n * 3 * dt) spark(x + jitter(r), y + rand(h), z + jitter(r), jitter(2), rand(1.5), jitter(2), e.core, 0.3, 0.018);
    } else if (element === 'blood') {
      if (Math.random() < n * 13 * dt) {
        const a = rand(TAU);
        const p = drop(x + Math.cos(a) * r * 1.05, y + h * rand(0.8, 0.4), z + Math.sin(a) * r * 1.05, Math.cos(a) * 0.25, 0, Math.sin(a) * 0.25, rand(0.06, 0.038), BLOOD_WET, Math.random() < 0.4 ? LAND : 0, 0.4);
        p.fall = 7; p.stretch = 0.09; p.life = 0.7;
      }
      // Dark red clots hang on the outline.
      for (let i = 0; i < n * 3; i++) {
        const seed = id * 23 + i, a = hash(seed) * TAU, t = (time * 0.7 + hash(seed + 1)) % 1;
        shards.put(x + Math.cos(a) * r * 1.04, y + h * (0.45 + 0.4 * hash(seed + 2)) - t * 0.25, z + Math.sin(a) * r * 1.04, 0, -1, 0, 0.055 * (1 - t * 0.5), 0.1 + t * 0.22, BLOOD_WET.r, BLOOD_WET.g, BLOOD_WET.b, 0.45);
      }
    }
    // What gathers at the feet names the element from straight above.
    for (let i = 0; i < n; i++) {
      const a = hash(id * 7 + i) * TAU + i * 2.1, c = element === 'blood' ? e.core : e.edge;
      shine(x + Math.cos(a) * r, z + Math.sin(a) * r, a, r * 3.2, r * 2.2, c, element === 'blood' ? 0.3 : 0.2 + 0.05 * Math.sin(time * 9 + i * 2), element === 'blood' ? 0 : 0.85);
    }
  }

  function burning(f, dt) {
    const { x, y, z, s, seed } = f, e = ELEMENTS.fire, beat = 0.9 + 0.1 * Math.sin(time * 13 + seed) * Math.sin(time * 7.7);
    shine(x, z, 0, 3.6 * s * beat, 3.2 * s * beat, e.edge, 0.3);
    // Three layers of tongues: deep red outside, orange, a white heart.
    for (let i = 0; i < 16; i++) {
      const layer = i < 7 ? 0 : i < 12 ? 1 : 2, k = seed + i;
      const cycle = time * (1.3 + hash(k) * 0.9 + layer * 0.35) + hash(k + 1), t = cycle % 1, turn = hash(k + Math.floor(cycle) * 3) * TAU;
      const out = (layer === 0 ? 0.3 : layer === 1 ? 0.17 : 0.07) * s, swell = Math.sin(Math.PI * Math.min(1, 0.18 + t * 0.82));
      const size = (layer === 0 ? 0.4 : layer === 1 ? 0.31 : 0.2) * s * swell * (0.7 + 0.6 * hash(k + Math.floor(cycle))), tall = size * 3.2;
      const lean = 0.2 * Math.sin(time * 3 + k);
      fire.put(4 + (i & 3), x + Math.cos(turn) * out * (1 - t * 0.6), y + tall * 0.42 + t * t * (layer ? 0.35 : 0.8) * s, z + Math.sin(turn) * out * (1 - t * 0.6),
        lean * 0.6, 1, lean * 0.3, tall, size * 1.5, layer === 0 ? f.deep : layer === 1 ? e.edge : e.core, 0.92, ALONG, layer === 2 ? 0.45 : 0.18, 0);
    }
    // A bed of coals breathing under it.
    for (let i = 0; i < 9; i++) {
      const k = seed + 40 + i, a = hash(k) * TAU, far = (0.08 + 0.34 * hash(k + 1)) * s, heat = 0.45 + 0.55 * Math.max(0, Math.sin(time * (1.5 + hash(k + 2) * 2) + k));
      shards.put(x + Math.cos(a) * far, y + 0.05 * s, z + Math.sin(a) * far, Math.cos(a + 1.4), 0.1, Math.sin(a + 1.4), 0.1 * s, 0.2 * s, e.edge.r * heat * 0.6, e.edge.g * heat * 0.35, 0, 0.9);
    }
    if (Math.random() < 9 * dt) {
      const p = spark(x + jitter(0.25 * s), y + 0.4 * s, z + jitter(0.25 * s), jitter(0.5), rand(2.4, 0.8), jitter(0.5), e.core, rand(1.6, 0.7), 0.018);
      p.fall = -0.3; p.stretch = 0.02;
    }
    if (Math.random() < 3.5 * dt) puff(x + jitter(0.15), y + 1.1 * s, z + jitter(0.15), jitter(0.2), rand(1, 0.6), jitter(0.2), SOOT, 0.24, 0.3 * s, 0.6 * s, rand(3, 2), 0.5).attack = 0.4;
  }

  function shining(g, dt) {
    const { x, y, z, seed, element } = g, e = ELEMENTS[element], hot = element === 'blood' ? e.core : e.edge, beat = 0.8 + 0.2 * Math.sin(time * 3.2 + seed);
    shine(x, z, 0, 1.8 * beat, 1.8 * beat, hot, 0.5, 0.8);
    fire.put(9, x, y + 0.45, z, 0, 0, 0, 0.9 * beat, 0.9 * beat, hot, 0.38, FACE, 0.9, 0);
    // A crooked little column of motes, climbing (or, for blood, falling).
    for (let i = 0; i < 16; i++) {
      const k = seed + i * 3, fall = element === 'blood', t = (time * (0.34 + hash(k) * 0.2) + hash(k + 1)) % 1, a = hash(k + 2) * TAU + time * 0.8;
      const far = 0.08 + 0.22 * hash(k + 3) * (1 - t * 0.5), up = 0.08 + (fall ? 1 - t * t : t) * 2;
      const c = i % 3 ? e.core : hot, size = (fall ? 1 : 1 - t * 0.7) * (0.048 + 0.026 * hash(k + 4));
      shards.put(x + Math.cos(a) * far, y + up, z + Math.sin(a) * far, 0, 1, 0, size, size * (fall ? 4.5 : 3.2), c.r, c.g, c.b, 0.95);
    }
    // The thing itself: a bright splinter turning above the ground.
    const turn = time * 1.6 + seed;
    shards.put(x, y + 0.32 + 0.05 * Math.sin(time * 2 + seed), z, Math.cos(turn) * 0.75, 0.66, Math.sin(turn) * 0.75, 0.1, 0.34, e.core.r, e.core.g, e.core.b, 0.9);
    if (element === 'storm' && Math.random() < 3 * dt) zap(x, y + 0.3, z, x + jitter(0.5), y + rand(1.2), z + jitter(0.5), e.core, 0.018);
  }

  function flying(b, dt) {
    b.gone += b.speed * dt;
    const head = Math.min(b.far, b.gone), tail = Math.max(0, b.gone - 2.6 * (0.6 + b.width * 0.4));
    if (tail >= b.far) { b.on = false; return; }
    const mid = (head + tail) / 2, len = Math.max(0.1, head - tail), x = b.x + b.dx * mid, y = b.y + b.dy * mid, z = b.z + b.dz * mid;
    shards.put(x, y, z, b.dx, b.dy, b.dz, 0.038 * b.width + 0.012, len, b.core.r, b.core.g, b.core.b, 1);
    fire.put(8, x, y, z, -b.dx, -b.dy, -b.dz, len * 1.2, 0.12 * b.width + 0.05, b.edge, 0.95, ALONG, 0.5, 0);
  }

  // ----- the engine's side -----

  const handle = (set, item) => {
    set.add(item);
    return item;
  };
  let serial = 0;
  const seedNext = () => ++serial * 97;

  return {
    blood, pool, sparks, chips, slam, muzzle, tracer, impact,
    trail: (options) => trails.open(options),
    burst(kind, { x, y, z, r = 2 }) { BURSTS[kind]?.(x, y, z, r); },
    marks(list) { marked = list; },
    flame({ x, y, z, s = 1 }) {
      const item = handle(campfires, { x, y, z, s, seed: seedNext(), on: true, deep: rgb(0.55, 0.045, 0.004) });
      return { set: (on) => { item.on = on; }, dispose: () => campfires.delete(item) };
    },
    glow({ x, y, z, element = 'plain' }) {
      const item = handle(loot, { x, y, z, element, seed: seedNext() });
      return { move: (nx, ny, nz) => Object.assign(item, { x: nx, y: ny, z: nz }), dispose: () => loot.delete(item) };
    },
    update(dt, night, camera) {
      time += dt;
      uniforms.uLight.value = 1 - 0.7 * night;
      if (scene.fog) {
        uniforms.uFog.value.copy(scene.fog.color);
        uniforms.uDensity.value = scene.fog.density;
      }
      lights.forEach((l, i) => {
        l.age += dt;
        const k = l.life ? Math.max(0, 1 - l.age / l.life) : 0;
        l.light.intensity = l.peak * k * k * (0.5 + 0.5 * night);
        uniforms.uFlashPos.value[i].copy(l.light.position);
        uniforms.uFlashColor.value[i].copy(l.light.color).multiplyScalar(l.light.intensity * 0.06);
      });
      smoke.update(dt, 0.14, 0.06);
      fire.update(dt, 0, 0);
      shards.update(dt);
      // Everything drawn anew each frame goes on top of the particles.
      for (const b of bullets) if (b.on) flying(b, dt);
      if (marked) {
        for (let i = 0; i < marked.length; i++) if (marked[i].n > 0) mark(marked[i], i + 1, dt);
        marked = null;
      }
      for (const f of campfires) if (f.on) burning(f, dt);
      for (const g of loot) shining(g, dt);
      stains.update(dt);
      trails.update(dt);
      smoke.flush();
      fire.flush();
      shards.flush();
    },
    clear() {
      stains.clear();
      shards.clear();
      smoke.clear();
      fire.clear();
      trails.clear();
      for (const b of bullets) b.on = false;
      for (const l of lights) l.life = l.peak = l.light.intensity = 0;
      marked = null;
    },
  };
}
