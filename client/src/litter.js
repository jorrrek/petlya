// What lies and grows at the hero's feet: a thick carpet of dead grass, weeds, fallen leaves, twigs and pebbles, and what the wind carries above it.
// Every layer is one draw call. Its pieces belong to the ground, yet only those around the hero exist: the shader folds an endless
// pattern into one square that travels with him, so nothing is computed here but the position of that square.
import * as THREE from 'three';
import { BUILDINGS, CURSED_Z, HALF, PLACES, PROPS, TREES, noise, rng, roadDistance, smooth } from '../../shared/world.js';
import { shared } from './look.js';

const SIZE = 52, MASK = 512, WIND = '0.86, 0.5';

/** Where things grow and gather. r: grass, g: leaves, b: twigs and stones, a: burnt earth of the north. */
function bake() {
  const data = new Uint8Array(MASK * MASK * 4), step = (HALF * 2) / MASK, under = new Float32Array(MASK * MASK);
  for (const t of PROPS) {
    if (!TREES.includes(t.kind)) continue;
    const i = (t.x + HALF) / step, j = (t.z + HALF) / step, r = 6.5 / step;
    for (let v = Math.max(0, Math.floor(j - r)); v <= Math.min(MASK - 1, j + r); v++) for (let u = Math.max(0, Math.floor(i - r)); u <= Math.min(MASK - 1, i + r); u++) under[v * MASK + u] = Math.max(under[v * MASK + u], 1 - Math.hypot(u - i, v - j) / r);
  }
  for (let j = 0, k = 0; j < MASK; j++) for (let i = 0; i < MASK; i++, k += 4) {
    const x = (i + 0.5) * step - HALF, z = (j + 0.5) * step - HALF, tree = under[k / 4];
    const off = smooth(1.6, 5, roadDistance(x, z)), town = 1 - smooth(20, 40, Math.hypot(x - PLACES.town.x, (z - PLACES.town.z) * 0.8)), burnt = 1 - smooth(CURSED_Z - 14, CURSED_Z + 20, z);
    const indoors = BUILDINGS.some((b) => { const c = Math.cos(b.rot), s = Math.sin(b.rot), dx = x - b.x, dz = z - b.z; return Math.abs(dx * c - dz * s) < b.w / 2 + 0.4 && Math.abs(dx * s + dz * c) < b.d / 2 + 0.4; });
    const patch = smooth(0.22, 0.66, noise(x / 13 + 3, z / 13 + 8)), drift = smooth(0.42, 0.8, noise(x / 9 - 14, z / 9 + 21));
    const clear = indoors ? 0 : 255;
    data[k] = clear * off * (1 - town * 0.88) * (0.2 + 0.8 * patch) * (1 - burnt * 0.62);
    data[k + 1] = clear * Math.min(1, (0.1 + drift * 0.55 + tree * 0.9) * (0.45 + 0.55 * off) * (1 - burnt * 0.7));
    data[k + 2] = clear * Math.min(1, 0.32 + tree * 0.6 + (1 - off) * 0.3 + burnt * 0.3);
    data[k + 3] = 255 * burnt;
  }
  const t = new THREE.DataTexture(data, MASK, MASK, THREE.RGBAFormat);
  t.magFilter = t.minFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

const flat = (verts, tips) => {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(verts.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3)); // lit like the ground below
  g.setAttribute('tip', new THREE.Float32BufferAttribute(tips, 1));
  return g;
};

function tuft(r, { blades, tall, lean, spread, w, head = 0 }) {
  const verts = [], tips = [];
  for (let b = 0; b < blades; b++) {
    const a = r() * 6.28, c = Math.cos(a), s = Math.sin(a), h = tall * (0.55 + r() * 0.6), l = lean * (0.4 + r()), x = (r() - 0.5) * spread, z = (r() - 0.5) * spread;
    const mx = x + c * l * 0.35, mz = z + s * l * 0.35, tx = x + c * l, tz = z + s * l;
    // Bent in the middle: a straight spike reads as a nail, not as grass.
    verts.push(x - s * w, 0, z + c * w, x + s * w, 0, z - c * w, mx + s * w * 0.7, h * 0.6, mz - c * w * 0.7);
    verts.push(x - s * w, 0, z + c * w, mx + s * w * 0.7, h * 0.6, mz - c * w * 0.7, mx - s * w * 0.7, h * 0.6, mz + c * w * 0.7);
    verts.push(mx - s * w * 0.7, h * 0.6, mz + c * w * 0.7, mx + s * w * 0.7, h * 0.6, mz - c * w * 0.7, tx, h, tz);
    tips.push(0, 0, 0.6, 0, 0.6, 0.6, 0.6, 0.6, 1);
    if (!head) continue;
    verts.push(tx - s * head, h - head, tz + c * head, tx + s * head, h - head, tz - c * head, tx + c * head * 0.6, h + head * 2.6, tz + s * head * 0.6);
    tips.push(1, 1, 1);
  }
  return flat(verts, tips);
}
/** A leaf folded along its vein. */
const leaf = () => flat([0, 0, -0.1, -0.052, 0.022, 0, 0, 0, 0.1, 0, 0, -0.1, 0, 0, 0.1, 0.052, 0.03, 0.01], [0.5, 0.75, 1, 0.5, 1, 0.8]);
const twig = () => flat([0, 0.012, -0.24, 0.014, 0.012, 0.02, -0.014, 0.012, 0.02, 0.014, 0.012, 0.02, 0.05, 0.03, 0.26, -0.014, 0.012, 0.02, 0.01, 0.014, -0.04, 0.15, 0.05, 0.09, -0.004, 0.014, -0.01], [0.6, 0.7, 0.7, 0.7, 1, 0.7, 0.7, 1, 0.7]);
function pebble() {
  const g = new THREE.OctahedronGeometry(0.055).scale(1.25, 0.65, 0.9), p = [...g.attributes.position.array], out = flat(p, p.filter((_, i) => i % 3 === 1).map((y) => 0.55 + y * 9));
  g.computeVertexNormals();
  out.setAttribute('normal', g.attributes.normal);
  return out;
}

const LAYERS = [
  { name: 'grass', n: [26000, 6500], shape: (r) => tuft(r, { blades: 7, tall: 0.34, lean: 0.22, spread: 0.44, w: 0.014 }), grow: 'soil.r * 1.1', scale: '0.7 + 0.75 * seed.w * (0.5 + soil.r * 0.7)', hues: [0x6f6757, 0x8d7c5d, 0x5c5f50], bends: 1 },
  { name: 'weed', n: [2000, 480], shape: (r) => tuft(r, { blades: 5, tall: 0.74, lean: 0.3, spread: 0.2, w: 0.011, head: 0.03 }), grow: 'soil.r * soil.r * 1.1', scale: '0.75 + 0.5 * seed.w', hues: [0x5b4c3b, 0x766247, 0x47423a], bends: 1.5 },
  { name: 'leaf', n: [15000, 4000], shape: leaf, grow: 'soil.g', scale: '0.7 + 0.8 * seed.w', hues: [0x6b4a2e, 0x86673f, 0x4d3c2e, 0x6a3c26, 0x5e5340], light: true },
  { name: 'twig', n: [2400, 600], shape: twig, grow: 'soil.b * 0.8', scale: '0.5 + 1.1 * seed.w', hues: [0x4a4035, 0x5d5244, 0x37322c] },
  { name: 'pebble', n: [2200, 600], shape: pebble, grow: 'soil.b * 0.9', scale: '0.35 + 1.3 * seed.w * seed.w', hues: [0x5d5a55, 0x716c64, 0x4a4845] },
  { name: 'falling', n: [460, 130], shape: leaf, grow: '0.1 + soil.g * 0.9', scale: '0.8 + 0.6 * seed.w', hues: [0x7a4b28, 0x96703f, 0x5a4230], falls: true },
];

const GROUND = `
  uniform sampler2D uHigh; uniform sampler2D uMask; uniform vec2 uMid; uniform vec2 uCarry; uniform vec4 uFeet; uniform float uTime;
  float high(vec2 p) {
    vec2 f = clamp((p + ${HALF.toFixed(1)}) / uStep, vec2(0.0), vec2(uCells - 0.001)); ivec2 i = ivec2(f) + 1; vec2 u = fract(f);
    float b = texelFetch(uHigh, i + ivec2(1, 0), 0).r, c = texelFetch(uHigh, i + ivec2(0, 1), 0).r;
    return u.x + u.y < 1.0 ? texelFetch(uHigh, i, 0).r * (1.0 - u.x - u.y) + b * u.x + c * u.y : texelFetch(uHigh, i + 1, 0).r * (u.x + u.y - 1.0) + b * (1.0 - u.y) + c * (1.0 - u.x);
  }
  vec2 fold(vec2 s) { return uMid + (fract(s - uMid / ${SIZE.toFixed(1)} + 0.5) - 0.5) * ${SIZE.toFixed(1)}; }`;

function material(layer, uniforms, surface) {
  const m = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide }), hues = layer.hues.map((h) => { const c = new THREE.Color(h); return `vec3(${c.r.toFixed(4)}, ${c.g.toFixed(4)}, ${c.b.toFixed(4)})`; });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec4 seed; attribute float tip; varying vec3 vHue;
        const float uStep = ${surface.step.toFixed(6)}; const float uCells = ${surface.cells.toFixed(1)};
        ${GROUND}`)
      .replace('#include <begin_vertex>', `
        vec2 wind = vec2(${WIND});
        ${layer.falls ? `float turn = uTime * (0.09 + 0.05 * seed.w) + seed.z * 7.0, life = fract(turn);
        vec2 p = fold(seed.xy + uCarry + wind * uTime * 0.016 + fract(floor(turn) * vec2(0.618, 0.414)));` : 'vec2 p = fold(seed.xy);'}
        vec4 soil = texture2D(uMask, (p + ${HALF.toFixed(1)}) / ${(HALF * 2).toFixed(1)});
        float luck = fract(seed.z + dot(floor(p / ${SIZE.toFixed(1)}), vec2(0.37, 0.61)));
        vec2 rim = abs(p - uMid) / ${(SIZE / 2).toFixed(1)};
        float grown = smoothstep(luck - 0.02, luck + 0.12, ${layer.grow}) * (1.0 - smoothstep(0.82, 1.0, max(rim.x, rim.y)));
        float ca = cos(seed.w * 97.0), sa = sin(seed.w * 97.0);
        vec3 transformed = position * (${layer.scale}) * grown;
        vec2 away = p - uFeet.xy; float far = length(away);
        // A gust is a front that rolls over the plain, not a shiver of everything at once.
        float front = smoothstep(0.35, 1.0, sin(dot(p, wind) * 0.16 - uTime * 0.9 + sin(p.y * 0.07) * 1.5));
        ${layer.light ? `float hop = (1.0 - smoothstep(0.1, uFeet.w * 1.25, far)) * min(1.0, uFeet.z / 6.0);
        float flip = hop * (4.0 + seed.w * 7.0) + front * 0.5 * sin(uTime * (5.0 + seed.w * 6.0) + seed.z * 40.0);
        transformed.yz = mat2(cos(flip), sin(flip), -sin(flip), cos(flip)) * transformed.yz;
        transformed.y += hop * (0.15 + 0.75 * fract(seed.w * 13.0)) + front * 0.03 + 0.012;` : ''}
        ${layer.falls ? `float spin = uTime * (2.0 + 3.0 * seed.w) + seed.z * 30.0;
        transformed.yz = mat2(cos(spin), sin(spin), -sin(spin), cos(spin)) * transformed.yz;
        transformed.y += (1.0 - life) * 5.2; p += vec2(sin(spin * 0.4), cos(spin * 0.31)) * 0.35;
        transformed *= mix(0.0, 1.0, step(0.0001, grown));` : ''}
        transformed.xz = mat2(ca, sa, -sa, ca) * transformed.xz;
        ${layer.light ? 'transformed.xz += normalize(away + 0.001) * hop * 0.55;' : ''}
        ${layer.bends ? `float press = 1.0 - smoothstep(0.15, uFeet.w, far), sway = 0.25 * sin(uTime * 2.1 + p.x * 0.6 + p.y * 0.4) + front * (0.8 + 0.3 * sin(uTime * 7.0 + seed.z * 20.0));
        transformed.xz += tip * tip * (wind * sway * ${(0.13 * layer.bends).toFixed(3)} + normalize(away + 0.001) * press * 0.4) * grown;
        transformed.y *= 1.0 - tip * press * 0.65;` : ''}
        float pick = fract(seed.w * 31.0 + 0.4 * sin(p.x * 0.11) * sin(p.y * 0.13)) * ${(hues.length - 0.01).toFixed(2)};
        vHue = ${hues.slice(0, -1).reduceRight((rest, h, i) => `(pick < ${i + 1}.0 ? ${h} : ${rest})`, hues.at(-1))} * (0.65 + 0.6 * fract(seed.z * 17.0)) * (0.42 + 0.72 * tip);
        vHue = mix(vHue, vec3(dot(vHue, vec3(0.4))) * vec3(0.72, 0.5, 0.46), soil.a * 0.85);
        transformed += vec3(p.x, high(p) - 0.015, p.y);`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vHue;')
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = vHue;')
      .replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;');
  };
  m.customProgramCacheKey = () => `litter-${layer.name}`;
  return m;
}

/** Dust, ash and seeds that never settle. Some drift close to the eye and are only a blur. */
function haze(n, uniforms, surface) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
  g.setAttribute('seed', new THREE.BufferAttribute(new Float32Array(n * 4).map(Math.random), 4));
  const points = new THREE.Points(g, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms,
    vertexShader: `attribute vec4 seed; uniform float uScale; uniform float uCurse; uniform float uNight; varying vec4 vTint; uniform vec3 uAir;
      const float uStep = ${surface.step.toFixed(6)}; const float uCells = ${surface.cells.toFixed(1)};
      ${GROUND}
      void main() {
        vec2 p = fold(seed.xy + uCarry + vec2(${WIND}) * uTime * (0.008 + 0.014 * seed.w));
        p += vec2(sin(uTime * 0.7 + seed.z * 40.0), cos(uTime * 0.5 + seed.w * 40.0)) * 0.5;
        // Over burnt earth ash comes down; elsewhere dust hangs and slowly rises.
        float level = fract(seed.z + uTime * mix(0.012, -0.05, uCurse) * (0.5 + seed.w));
        vec4 v = modelViewMatrix * vec4(p.x, high(p) + 0.1 + level * 8.0, p.y, 1.0);
        gl_Position = projectionMatrix * v;
        float ember = step(0.86, seed.w) * uCurse, wide = step(0.93, fract(seed.w * 7.0));
        gl_PointSize = min(46.0, (0.055 + 0.06 * fract(seed.w * 11.0) + wide * 0.16) * uScale / -v.z);
        vec3 dust = uAir * 1.9 + 0.05;
        vTint = vec4(mix(dust, vec3(1.0, 0.32, 0.1), ember), (0.5 - wide * 0.36) * sin(level * 3.14159) * (1.0 - uNight * 0.45) + ember * 0.35);
      }`,
    fragmentShader: `varying vec4 vTint;
      void main() { float a = vTint.a * (1.0 - smoothstep(0.3, 1.0, length(gl_PointCoord - 0.5) * 2.0)); if (a < 0.01) discard; gl_FragColor = vec4(vTint.rgb, a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  points.frustumCulled = false;
  points.renderOrder = 6;
  return points;
}

export function buildLitter({ surface, feet, phone }) {
  const high = new THREE.DataTexture(surface.h, surface.row, surface.row, THREE.RedFormat, THREE.FloatType), group = new THREE.Group(), r = rng(431);
  high.needsUpdate = true;
  const uniforms = { uHigh: { value: high }, uMask: { value: bake() }, uMid: { value: new THREE.Vector2() }, uCarry: { value: new THREE.Vector2() }, uFeet: { value: feet }, uTime: shared.time };
  const sky = { ...uniforms, uScale: { value: 1 }, uCurse: { value: 0 }, uNight: { value: 0 }, uAir: { value: new THREE.Color() } };
  for (const layer of LAYERS) {
    const n = layer.n[phone ? 1 : 0], g = layer.shape(r), seeds = new Float32Array(n * 4);
    for (let i = 0; i < seeds.length; i++) seeds[i] = r();
    g.setAttribute('seed', new THREE.InstancedBufferAttribute(seeds, 4));
    g.instanceCount = n;
    const mesh = new THREE.Mesh(g, material(layer, uniforms, surface));
    mesh.frustumCulled = false;
    mesh.receiveShadow = !phone;
    mesh.name = layer.name;
    group.add(mesh);
  }
  group.add(haze(phone ? 240 : 900, sky, surface));
  return {
    group,
    /** focus: where the hero stands; scale: pixels in a metre at a distance of one metre. */
    update(focus, air, scale) {
      // What hangs in the air is drawn along with the runner. Left to itself it would flash past at a gallop and seem to vanish.
      const { x, y } = uniforms.uMid.value, dx = focus.x - x, dz = focus.z - 5 - y, carry = uniforms.uCarry.value;
      if (Math.hypot(dx, dz) < 6) carry.set((carry.x + (dx * 0.78) / SIZE) % 1, (carry.y + (dz * 0.78) / SIZE) % 1);
      uniforms.uMid.value.set(focus.x, focus.z - 5); // the camera sees more of what lies ahead
      sky.uScale.value = scale;
      sky.uCurse.value = air.curse;
      sky.uNight.value = air.night;
      sky.uAir.value.copy(air.scene.fog.color);
    },
  };
}
