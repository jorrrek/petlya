// The town, the gallows hill and the graveyard (signs, fences and poles along the roads are in traces.js).
// All of it is generated here and merged into a handful of static meshes.
import * as THREE from 'three';
import { BUILDINGS, GRAVES, PLACES, height, rng, roadDistance } from '../../shared/world.js';
import {
  CAMPFIRE, GALLOWS, HILL_POSTS, HITCH, LANTERNS, NOTICE, SKULL_STAKE, TOWN_FENCE, TROUGH, WELL,
} from '../../shared/yard.js';
import { noir, shared } from './look.js';

const TEXTURE_METRES = 3.25; // the board texture holds 13 boards, so each is 0.25 m wide
const WOOD_GAIN = 1.9; // the board texture is very dark, so wood tints are pushed above 1

const WOOD = 0xaea191, PALE = 0xbdb3a4, DARK_WOOD = 0x776a5d, ROOF = 0x8a827a;
const STONE = 0x6e6a64, IRON = 0x2c2b2b, DIRT = 0x40372e, ROPE = 0x8d7d60, BONE = 0xb4ab97;
const VOID = 0x0c0a09, RUST = 0x54443a, CLOTH = 0x6a6358, PAPER = 0xa59c88, WARM = 0xffb060;

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0);

// ---------- geometry sink ----------

let random = rng(9001);
let frame = new THREE.Matrix4(); // local-to-world transform of whatever is being built
const rand = (lo, hi) => lo + random() * (hi - lo);
const chance = (p) => random() < p;

/** Runs `build` inside a local frame: position, yaw, then optional roll and lean (a shear, so footprints stay put). */
function at({ x = 0, y = 0, z = 0, ry = 0, rz = 0, leanX = 0, leanZ = 0 }, build) {
  const outer = frame;
  frame = outer.clone().multiply(new THREE.Matrix4().compose(
    V(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, ry, rz, 'YXZ')), V(1, 1, 1),
  ));
  if (leanX || leanZ) frame.multiply(new THREE.Matrix4().makeShear(0, 0, leanX, leanZ, 0, 0));
  build();
  frame = outer;
}

const onGround = (x, z, opts, build) => at({ x, z, y: height(x, z), ...opts }, build);

function tint(hex, gain = 1) {
  return new THREE.Color(hex).multiplyScalar(gain * rand(0.85, 1.15));
}

class Bin {
  constructor(wood = false) {
    this.wood = wood;
    this.pos = [];
    this.uv = [];
    this.col = [];
  }

  /** A triangle fan over coplanar-ish points; the first edge gives the direction of the grain. */
  poly(points, hex, gain = 1) {
    const color = tint(hex, this.wood ? gain * WOOD_GAIN : gain);
    const origin = points[0];
    const along = points[1].clone().sub(origin).normalize();
    const across = points[points.length - 1].clone().sub(origin);
    across.addScaledVector(along, -across.dot(along)).normalize();
    const du = random(), dv = random();
    const uvs = points.map((p) => {
      const d = p.clone().sub(origin);
      return [d.dot(along) / TEXTURE_METRES + du, d.dot(across) / TEXTURE_METRES + dv];
    });
    const world = points.map((p) => p.clone().applyMatrix4(frame));
    for (let i = 2; i < points.length; i++) {
      for (const k of [0, i - 1, i]) {
        this.pos.push(world[k].x, world[k].y, world[k].z);
        this.uv.push(...uvs[k]);
        this.col.push(color.r, color.g, color.b);
      }
    }
  }

  /** A box spanned by three half-axes around `c`; the grain follows the longest one. */
  solid(c, a, b, d, hex, gain) {
    const axes = [a, b, d].sort((p, q) => q.lengthSq() - p.lengthSq());
    for (let i = 0; i < 3; i++) {
      const n = axes[i], u = axes[i === 0 ? 1 : 0], v = axes[i === 2 ? 1 : 2];
      for (const side of [-1, 1]) {
        const o = c.clone().addScaledVector(n, side);
        const corner = (s, t) => o.clone().addScaledVector(u, s).addScaledVector(v, t);
        this.poly([corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)], hex, gain);
      }
    }
  }

  /** Axis-aligned box in the current frame, centred at x, y, z. */
  box(x, y, z, sx, sy, sz, hex, gain) {
    this.solid(V(x, y, z), V(sx / 2, 0, 0), V(0, sy / 2, 0), V(0, 0, sz / 2), hex, gain);
  }

  /** Square timber from p0 to p1. */
  beam(p0, p1, thick, hex, gain) {
    const dir = p1.clone().sub(p0);
    const side = new THREE.Vector3().crossVectors(dir, Math.abs(dir.y) > 0.9 * dir.length() ? V(1, 0, 0) : UP).setLength(thick / 2);
    const lift = new THREE.Vector3().crossVectors(side, dir).setLength(thick / 2);
    this.solid(p0.clone().add(p1).multiplyScalar(0.5), dir.multiplyScalar(0.5), side, lift, hex, gain);
  }

  /** Upright n-sided prism with a lid; a top radius of 0 makes a cone. */
  drum(x, y, z, r0, r1, h, sides, hex, gain) {
    const ring = (r, level) => Array.from({ length: sides }, (_, i) => {
      const a = (i / sides) * Math.PI * 2;
      return V(x + Math.cos(a) * r, level, z + Math.sin(a) * r);
    });
    const low = ring(r0, y), high = ring(r1, y + h);
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides;
      this.poly([low[i], high[i], high[j], low[j]], hex, gain);
    }
    if (r1 > 0) this.poly(high, hex, gain);
  }

  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    if (this.wood) g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.computeVertexNormals();
    g.computeBoundingSphere();
    return g;
  }
}

// ---------- building parts (all write into wood / plain / glass) ----------

let wood, plain, glass, lamps, fires;

/**
 * A wall of upright boards from (x0,z0) to (x1,z1) with a dark backing behind the gaps.
 * `top` is a height, or a function of the position 0..1 along the wall.
 */
function wall(x0, z0, x1, z1, top, { hex = WOOD, base = -0.3, missing = 0.04, ragged = 0.08 } = {}) {
  const topAt = typeof top === 'function' ? top : () => top;
  const length = Math.hypot(x1 - x0, z1 - z0), count = Math.max(1, Math.round(length / 0.55));
  const tx = (x1 - x0) / length, tz = (z1 - z0) / length;
  // Walls are listed counter-clockwise seen from above, so this normal points outwards.
  const nx = -tz, nz = tx;
  const p = (t, y, out) => V(x0 + (x1 - x0) * t + nx * out, y, z0 + (z1 - z0) * t + nz * out);
  for (let i = 0; i < count; i++) {
    const a = i / count, b = (i + 1) / count;
    plain.poly([p(a, base, -0.08), p(b, base, -0.08), p(b, topAt(b) - 0.05, -0.08), p(a, topAt(a) - 0.05, -0.08)], VOID);
    let low = base;
    if (chance(missing)) {
      if (chance(0.5)) continue;
      low = rand(0.5, 1.4);
    }
    const out = rand(-0.02, 0.025), jag = rand(-ragged, ragged);
    const gap = 0.012 / length;
    wood.poly([p(a + gap, low, out), p(a + gap, topAt(a) + jag, out), p(b - gap, topAt(b) + jag, out), p(b - gap, low, out)], hex);
  }
}

/** Four corner timbers for a rectangle. */
function corners(x, zBack, zFront, h) {
  for (const sx of [-x, x]) for (const sz of [zBack, zFront]) wood.box(sx, h / 2 - 0.1, sz, 0.22, h + 0.2, 0.22, DARK_WOOD);
}

/** A sagging roof slope: boards run from the high edge (r0-r1) down to the eave (e0-e1). */
function slope(e0, e1, r0, r1, { hex = ROOF, sag = 0.14, missing = 0.04 } = {}) {
  const count = Math.max(1, Math.round(e0.distanceTo(e1) / 0.5));
  const point = (t, s, lift) => {
    const p = e0.clone().lerp(e1, t).lerp(r0.clone().lerp(r1, t), s);
    p.y += lift - Math.sin(Math.PI * t) * sag * (0.4 + s);
    return p;
  };
  for (let i = 0; i < count; i++) {
    const a = i / count, b = (i + 1) / count;
    for (const [s0, s1] of [[0, 0.5], [0.5, 1]]) {
      plain.poly([point(a, s0, -0.09), point(b, s0, -0.09), point(b, s1, -0.09), point(a, s1, -0.09)], VOID);
      if (chance(missing)) continue;
      const lift = rand(0, 0.05), tail = s0 === 0 ? -rand(0, 0.07) : 0;
      wood.poly([point(a, s0 + tail, lift), point(a, s1, lift), point(b - 0.004, s1, lift), point(b - 0.004, s0 + tail, lift)], hex);
    }
  }
}

/** Two slopes with the ridge running along local z. */
function gable(halfW, zBack, zFront, eave, ridge, opts) {
  const over = halfW + 0.35;
  for (const side of [-1, 1]) {
    slope(V(side * over, eave - 0.15, zBack), V(side * over, eave - 0.15, zFront), V(0, ridge, zBack), V(0, ridge, zFront), opts);
  }
  wood.beam(V(0, ridge - 0.05, zBack), V(0, ridge - 0.2, (zBack + zFront) / 2), 0.16, DARK_WOOD);
  wood.beam(V(0, ridge - 0.2, (zBack + zFront) / 2), V(0, ridge - 0.05, zFront), 0.16, DARK_WOOD);
}

/**
 * A window or lit doorway on a wall. `ry` turns its outward side; `lit` is brightness (0 = always dark).
 */
function pane(x, y, z, ry, w, h, lit, { boarded = false, door = false } = {}) {
  at({ x, y, z, ry }, () => {
    const rect = (bin, hex, gain, sw, sh, dz, dy = 0) => bin.poly(
      [V(-sw / 2, dy - sh / 2, dz), V(sw / 2, dy - sh / 2, dz), V(sw / 2, dy + sh / 2, dz), V(-sw / 2, dy + sh / 2, dz)], hex, gain,
    );
    if (lit > 0) rect(glass, WARM, lit, w, h, 0.05);
    else rect(plain, VOID, 1, w, h, 0.05);
    if (!door) {
      rect(plain, VOID, 1, 0.06, h, 0.065);
      rect(plain, VOID, 1, w, 0.06, 0.07);
      wood.box(0, -h / 2 - 0.05, 0.08, w + 0.25, 0.1, 0.18, DARK_WOOD);
    }
    wood.box(0, h / 2 + 0.06, 0.08, w + 0.25, 0.12, 0.14, DARK_WOOD);
    for (const s of [-1, 1]) wood.box(s * (w / 2 + 0.05), 0, 0.07, 0.1, h, 0.1, DARK_WOOD);
    if (boarded) {
      for (const k of [-0.28, 0.02, 0.3]) {
        const tilt = rand(-0.18, 0.18);
        wood.beam(V(-w / 2 - 0.15, k * h - tilt, 0.14), V(w / 2 + 0.15, k * h + tilt, 0.14), 0.13, PALE);
      }
    }
  });
}

/** Flat porch or awning roof hanging off the front at z, on thin posts. */
function porch(halfW, z, depth, y, posts) {
  slope(V(-halfW, y - 0.25, z + depth), V(halfW, y - 0.25, z + depth), V(-halfW, y, z), V(halfW, y, z), { sag: 0.1, missing: 0.07 });
  wood.beam(V(-halfW, y - 0.34, z + depth - 0.1), V(halfW, y - 0.37, z + depth - 0.1), 0.14, DARK_WOOD);
  for (let i = 0; i < posts; i++) {
    const x = -halfW + 0.15 + (i / (posts - 1)) * (halfW * 2 - 0.3);
    wood.beam(V(x, -0.1, z + depth - 0.1), V(x + rand(-0.07, 0.07), y - 0.3, z + depth - 0.1), 0.12, DARK_WOOD);
  }
}

function crate(x, y, z, s) {
  at({ x, y, z, ry: rand(-0.4, 0.4) }, () => {
    wood.box(0, s / 2, 0, s, s, s, PALE, 0.9);
    for (const sy of [0.1, 0.9]) wood.box(0, s * sy, 0, s * 1.08, s * 0.12, s * 1.08, DARK_WOOD);
  });
}

function barrel(x, z) {
  wood.drum(x, 0, z, 0.3, 0.37, 0.48, 8, WOOD);
  wood.drum(x, 0.48, z, 0.37, 0.3, 0.48, 8, WOOD);
  for (const y of [0.16, 0.72]) plain.drum(x, y, z, 0.375, 0.375, 0.07, 8, IRON);
}

/** Iron lantern hanging with its centre at x, y, z. Registers a lamp. */
function lantern(x, y, z) {
  glass.box(x, y, z, 0.26, 0.34, 0.26, WARM, 1.3);
  plain.drum(x, y + 0.17, z, 0.24, 0, 0.18, 4, IRON);
  plain.box(x, y - 0.2, z, 0.3, 0.06, 0.3, IRON);
  plain.box(x, y + 0.4, z, 0.03, 0.14, 0.03, IRON);
  const p = V(x, y, z).applyMatrix4(frame);
  lamps.push({ x: p.x, y: p.y, z: p.z });
}

// ---------- the buildings (local +z is the front) ----------

const HOUSES = {
  saloon({ w, d, h }) {
    const hw = w / 2, hd = d / 2, eave = h - 1.9;
    wall(-hw, hd, hw, hd, h - 1.25);
    // Side returns and roof struts make the false front read from the south too.
    for (const s of [-1, 1]) {
      wall(s * (hw + 0.02), hd + (s > 0 ? 0 : -1.1), s * (hw + 0.02), hd - (s > 0 ? 1.1 : 0), h - 1.25, { base: eave - 0.3, missing: 0 });
      wood.box(s * (hw + 0.02), h - 1.25, hd - 0.55, 0.24, 0.14, 1.2, DARK_WOOD);
      wood.beam(V(s * hw * 0.6, h - 0.75, hd - 0.05), V(s * hw * 0.6, eave - 0.1, hd - 2), 0.16, DARK_WOOD);
    }
    plain.box(-hw * 0.6, eave + 0.2, -hd * 0.4, 0.8, 1.5, 0.8, STONE, 0.8);
    wall(hw, hd, hw, -hd, (t) => eave - t * 0.55);
    wall(hw, -hd, -hw, -hd, eave - 0.55);
    wall(-hw, -hd, -hw, hd, (t) => eave - 0.55 + t * 0.55);
    corners(hw, -hd, hd, eave - 0.3);
    slope(V(-hw - 0.2, eave - 0.6, -hd - 0.3), V(hw + 0.2, eave - 0.6, -hd - 0.3), V(-hw - 0.2, eave, hd - 0.1), V(hw + 0.2, eave, hd - 0.1), { sag: 0.22 });
    // The stepped false front.
    wall(-hw * 0.72, hd + 0.03, hw * 0.72, hd + 0.03, h - 0.55, { base: eave - 0.1, missing: 0 });
    wall(-hw * 0.38, hd + 0.05, hw * 0.38, hd + 0.05, h, { base: h - 0.6, missing: 0 });
    for (const [half, y] of [[hw, h - 1.25], [hw * 0.72, h - 0.55], [hw * 0.38, h]]) wood.box(0, y, hd + 0.06, half * 2 + 0.3, 0.16, 0.26, DARK_WOOD);
    // Balcony over the porch.
    porch(hw, hd, 1.55, 3.15, 5);
    for (let x = -hw + 0.1; x <= hw; x += 0.8) {
      if (!chance(0.18)) wood.beam(V(x, 2.9, hd + 1.45), V(x + rand(-0.1, 0.1), 3.9, hd + 1.45), 0.08, WOOD);
    }
    wood.beam(V(-hw, 3.9, hd + 1.45), V(hw * 0.3, 3.86, hd + 1.45), 0.12, DARK_WOOD);
    wood.beam(V(hw * 0.3, 3.86, hd + 1.45), V(hw, 3.35, hd + 1.5), 0.12, DARK_WOOD);
    // Hanging sign board.
    for (const x of [1.3, 3.3]) plain.box(x, 2.68, hd + 1.5, 0.04, 0.3, 0.04, IRON);
    wood.box(2.3, 2.28, hd + 1.52, 2.5, 0.62, 0.08, PALE);
    wood.box(2.3, 2.28, hd + 1.54, 2.1, 0.34, 0.08, DARK_WOOD);
    pane(0, 1.15, hd, 0, 1.6, 2.3, 0.55, { door: true });
    for (const s of [-1, 1]) wood.box(s * 0.41, 1.2, hd + 0.14, 0.76, 1.0, 0.07, DARK_WOOD);
    for (const [x, lit] of [[-4.4, 0.8], [-2.4, 0.45], [2.4, 0.7], [4.4, 0]]) pane(x, 1.6, hd, 0, 1.05, 1.3, lit);
    for (const [x, lit] of [[-4.4, 0], [-1.5, 0.5], [1.5, 0], [4.4, 0.75]]) pane(x, 4.35, hd, 0, 0.95, 1.2, lit);
    for (const z of [-2.5, 2]) {
      pane(hw, 1.6, z, Math.PI / 2, 1, 1.2, z > 0 ? 0.5 : 0);
      pane(-hw, 1.6, z, -Math.PI / 2, 1, 1.2, z < 0 ? 0.4 : 0);
    }
    lantern(-1.5, 2.35, hd + 1.0);
  },

  smith({ w, d, h }) {
    const hw = w / 2, hd = d / 2, eave = h - 1.1;
    wall(hw, -hd, -hw, -hd, eave);
    wall(-hw, -hd, -hw, hd, (t) => eave - t * 0.6);
    wall(hw, hd, hw, -hd, (t) => eave - 0.6 + t * 0.6, { missing: 0.1 });
    corners(hw, -hd, hd, eave - 0.6);
    wood.box(0, eave / 2 - 0.3, hd - 0.1, 0.24, eave - 0.6, 0.24, DARK_WOOD);
    wood.beam(V(-hw, eave - 0.62, hd - 0.1), V(hw, eave - 0.68, hd - 0.1), 0.24, DARK_WOOD);
    slope(V(-hw - 0.3, eave - 0.65, hd + 0.5), V(hw + 0.3, eave - 0.65, hd + 0.5), V(-hw - 0.3, eave + 0.25, -hd - 0.2), V(hw + 0.3, eave + 0.25, -hd - 0.2), { missing: 0.08 });
    // Rails keep the open front honest about collision.
    for (const s of [-1, 1]) {
      for (const y of [0.55, 1.05]) wood.beam(V(s * 1.3, y, hd - 0.1), V(s * hw, y + rand(-0.08, 0.08), hd - 0.1), 0.12, WOOD);
    }
    // Wide stone chimney, hearth and coals.
    const cx = -hw + 1.3, cz = -hd + 1.1;
    plain.box(cx, 0.45, cz + 0.2, 2.4, 0.9, 2.0, STONE);
    plain.box(cx, 1.9, cz - 0.3, 1.8, 2.0, 1.0, STONE);
    plain.box(cx, 3.9, cz - 0.3, 1.3, 2.4, 0.9, STONE, 0.85);
    plain.box(cx, 5.15, cz - 0.3, 1.6, 0.25, 1.15, STONE, 0.7);
    glass.box(cx, 0.94, cz + 0.55, 1.1, 0.1, 0.8, WARM, 0.9);
    lamps.push(V(cx, 1.5, cz + 0.8).applyMatrix4(frame));
    // Anvil on its block.
    wood.drum(1.2, 0, 1.6, 0.42, 0.36, 0.65, 7, DARK_WOOD);
    plain.box(1.2, 0.73, 1.6, 0.32, 0.16, 0.26, IRON);
    plain.box(1.2, 0.92, 1.6, 0.85, 0.22, 0.34, IRON, 1.4);
    plain.beam(V(1.6, 0.94, 1.6), V(2.0, 0.98, 1.6), 0.1, IRON, 1.4);
    wood.box(3.2, 0.85, -1.5, 1.0, 0.12, 2.6, WOOD);
    for (const z of [-2.6, -0.4]) wood.box(3.2, 0.4, z, 0.8, 0.8, 0.12, DARK_WOOD);
    barrel(3.6, 2.6);
    barrel(-3.8, 2.4);
  },

  store({ w, d, h }) {
    const hw = w / 2, hd = d / 2, face = hd - 1.3, eave = h - 1.3;
    wall(-hw, face, hw, face, eave);
    wall(hw, face, hw, -hd, (t) => eave - t * 0.5);
    wall(hw, -hd, -hw, -hd, eave - 0.5);
    wall(-hw, -hd, -hw, face, (t) => eave - 0.5 + t * 0.5);
    corners(hw, -hd, face, eave - 0.3);
    slope(V(-hw - 0.2, eave - 0.55, -hd - 0.3), V(hw + 0.2, eave - 0.55, -hd - 0.3), V(-hw - 0.2, eave + 0.05, face), V(hw + 0.2, eave + 0.05, face), { sag: 0.18 });
    wall(-hw, face + 0.03, hw, face + 0.03, h - 0.45, { base: eave - 0.1, missing: 0 });
    wall(-hw * 0.5, face + 0.05, hw * 0.5, face + 0.05, h, { base: h - 0.5, missing: 0 });
    wood.box(0, h - 0.45, face + 0.08, w + 0.2, 0.14, 0.24, DARK_WOOD);
    wood.box(0, h, face + 0.08, hw + 0.3, 0.14, 0.24, DARK_WOOD);
    porch(hw, face, 2.7, 3.05, 4);
    // Patched cloth awning strip.
    for (let x = -hw; x < hw - 0.1; x += 1.1) {
      plain.poly([V(x, 2.8, face + 2.72), V(x + 1.1, 2.8, face + 2.72), V(x + 1.05, 2.45 + rand(-0.1, 0.1), face + 2.76), V(x + 0.05, 2.4 + rand(-0.1, 0.1), face + 2.76)], CLOTH, chance(0.5) ? 0.7 : 1);
    }
    pane(0, 1.15, face, 0, 1.2, 2.3, 0, { door: true });
    pane(-3, 1.55, face, 0, 1.9, 1.3, 0.55);
    pane(3, 1.55, face, 0, 1.9, 1.3, 0.3);
    crate(-4.6, 0, hd - 0.55, 0.9);
    crate(-3.6, 0, hd - 0.5, 0.7);
    crate(-4.5, 0.9, hd - 0.6, 0.6);
    crate(4.7, 0, hd - 0.55, 0.75);
    barrel(3.7, hd - 0.5);
    barrel(2.3, hd - 0.7);
  },

  chapel({ w, d, h }) {
    const hw = w / 2, hd = d / 2, eave = 3.2, ridge = h - 1.1;
    const end = (t) => eave + (1 - Math.abs(t * 2 - 1)) * (ridge - eave);
    wall(-hw, hd, hw, hd, end);
    wall(hw, -hd, -hw, -hd, end);
    wall(hw, hd, hw, -hd, eave);
    wall(-hw, -hd, -hw, hd, eave);
    corners(hw, -hd, hd, eave);
    gable(hw, -hd - 0.3, hd + 0.2, eave, ridge, { sag: 0.25, missing: 0.05 });
    // Bell tower above the door.
    const tz = hd - 1.3, deck = h - 1.2;
    for (const [x0, z0, x1, z1] of [[-1, 1, 1, 1], [1, 1, 1, -1], [1, -1, -1, -1], [-1, -1, -1, 1]]) {
      wall(x0, tz + z0, x1, tz + z1, deck, { base: eave, missing: 0 });
      wood.beam(V(x0, deck, tz + z0), V(x0, h, tz + z0), 0.2, DARK_WOOD);
    }
    wood.box(0, deck, tz, 2.3, 0.14, 2.3, DARK_WOOD);
    plain.drum(0, deck + 0.3, tz, 0.42, 0.22, 0.55, 6, RUST, 0.8);
    plain.drum(0, h, tz, 1.75, 0, 1.0, 4, DIRT);
    // The leaning cross.
    wood.beam(V(0, h + 0.8, tz), V(0.35, h + 2.2, tz), 0.14, PALE);
    wood.beam(V(-0.2, h + 1.6, tz), V(0.68, h + 1.85, tz), 0.12, PALE);
    pane(0, 1.2, hd, 0, 1.5, 2.4, 0, { door: true, boarded: true });
    for (const z of [-4, 0, 4]) {
      pane(hw, 1.8, z, Math.PI / 2, 0.8, 1.6, z === 0 ? 0.35 : 0, { boarded: z !== 0 });
      pane(-hw, 1.8, z, -Math.PI / 2, 0.8, 1.6, 0, { boarded: true });
    }
    pane(0, 3.3, -hd, Math.PI, 1.0, 1.4, 0.4);
    wood.beam(V(-0.9, 1.0, -hd - 0.08), V(0.9, 2.1, -hd - 0.08), 0.14, DARK_WOOD);
  },

  stable({ w, d, h }) {
    const hw = w / 2, hd = d / 2, eave = h - 1.9, knee = h - 0.75, kx = hw * 0.62;
    // Gambrel outline of the end walls.
    const end = (t) => {
      const x = Math.abs(t * 2 - 1) * hw;
      return x > kx ? eave + ((hw - x) / (hw - kx)) * (knee - eave) : h - (x / kx) * (h - knee);
    };
    wall(-hw, hd, hw, hd, end, { ragged: 0.04 });
    wall(hw, -hd, -hw, -hd, end);
    wall(hw, hd, hw, -hd, eave, { missing: 0.1 });
    wall(-hw, -hd, -hw, hd, eave, { missing: 0.1 });
    corners(hw, -hd, hd, eave);
    for (const s of [-1, 1]) {
      const a = -hd - 0.3, b = hd + 0.3;
      slope(V(s * (hw + 0.3), eave - 0.15, a), V(s * (hw + 0.3), eave - 0.15, b), V(s * kx, knee + 0.08, a), V(s * kx, knee + 0.08, b), { sag: 0.1 });
      slope(V(s * kx, knee + 0.08, a), V(s * kx, knee + 0.08, b), V(0, h + 0.08, a), V(0, h + 0.08, b), { sag: 0.18 });
    }
    // Barn doors with cross braces.
    plain.box(0, 1.35, hd + 0.02, 3.9, 2.8, 0.02, VOID);
    for (const s of [-1, 1]) {
      const open = s > 0 ? 0.12 : 0;
      at({ x: s * (0.95 + open), z: hd + 0.09, rz: -open * 0.2 }, () => {
        for (let i = 0; i < 4; i++) wood.box(-0.69 + i * 0.46, 1.35, 0, 0.43, 2.7 + rand(-0.1, 0.1), 0.08, WOOD);
        for (const y of [0.3, 2.4]) wood.box(0, y, 0.08, 1.85, 0.18, 0.06, PALE);
        wood.beam(V(-0.85, 0.35, 0.08), V(0.85, 2.35, 0.08), 0.14, PALE);
      });
    }
    pane(0, eave + 0.55, hd, 0, 1.3, 1.1, 0.3, { door: true });
    wood.beam(V(0, h - 0.35, hd - 0.2), V(0, h - 0.4, hd + 1.35), 0.22, DARK_WOOD);
    plain.box(0, h - 0.75, hd + 1.2, 0.04, 0.6, 0.04, ROPE);
    plain.drum(0, h - 1.2, hd + 1.2, 0.1, 0.04, 0.18, 5, IRON);
  },

  shack1({ w, d, h }) {
    const hw = w / 2, hd = d / 2, eave = h - 1.2;
    const end = (t) => eave + (1 - Math.abs(t * 2 - 1)) * (h - eave - 0.1);
    wall(-hw, hd, hw, hd, end, { ragged: 0.15, missing: 0.08 });
    wall(hw, -hd, -hw, -hd, end, { ragged: 0.15, missing: 0.08 });
    wall(hw, hd, hw, -hd, eave, { ragged: 0.15, missing: 0.08 });
    wall(-hw, -hd, -hw, hd, eave - 0.2, { ragged: 0.15, missing: 0.08 });
    corners(hw, -hd, hd, eave - 0.2);
    gable(hw, -hd - 0.3, hd + 0.35, eave, h, { sag: 0.3, missing: 0.09 });
    // Sheet-metal patches nailed over the worst holes.
    for (const [x, z, s] of [[1.6, -1.2, 1.3], [-2.0, 1.4, 1.0], [2.4, 1.7, 0.8]]) {
      const y = (px) => h - (Math.abs(px) / (hw + 0.35)) * (h - eave + 0.15) + 0.06;
      plain.poly([V(x - s / 2, y(x - s / 2), z), V(x + s / 2, y(x + s / 2), z + 0.15), V(x + s / 2, y(x + s / 2), z + s), V(x - s / 2, y(x - s / 2), z + s - 0.2)], RUST);
    }
    plain.drum(-1.8, h - 1.2, -1.5, 0.2, 0.2, 1.5, 6, IRON);
    pane(-1.2, 1.05, hd, 0, 1.1, 2.1, 0, { door: true });
    pane(1.6, 1.5, hd, 0, 0.9, 0.9, 0.6);
    pane(hw, 1.5, -0.5, Math.PI / 2, 0.9, 0.9, 0, { boarded: true });
    barrel(hw - 0.4, hd - 0.35);
  },

  shack2({ w, d, h }) {
    const hw = w / 2, hd = d / 2, eave = h - 0.8;
    // The front right corner has caved in.
    const fall = (t) => eave - Math.max(0, t - 0.4) * 3.6;
    wall(-hw, hd, hw, hd, fall, { ragged: 0.3, missing: 0.14 });
    wall(hw, hd, hw, -hd, (t) => fall(1 - t), { ragged: 0.3, missing: 0.14 });
    wall(hw, -hd, -hw, -hd, eave + 0.6, { ragged: 0.2, missing: 0.1 });
    wall(-hw, -hd, -hw, hd, (t) => eave + 0.6 - t * 0.6, { ragged: 0.2, missing: 0.1 });
    for (const s of [-1, 1]) wood.box(s * hw, eave / 2, -hd, 0.22, eave + 0.2, 0.22, DARK_WOOD);
    slope(V(-hw - 0.3, eave - 0.05, hd + 0.3), V(0, eave - 0.3, hd * 0.6), V(-hw - 0.3, eave + 0.7, -hd - 0.3), V(0, eave + 0.7, -hd - 0.3), { sag: 0.2, missing: 0.16 });
    slope(V(0, eave - 0.3, -0.3), V(hw + 0.3, eave - 0.8, -1.4), V(0, eave + 0.7, -hd - 0.3), V(hw + 0.3, eave + 0.6, -hd - 0.3), { sag: 0.3, missing: 0.2 });
    // Fallen rafters inside the broken corner.
    wood.beam(V(-0.4, eave, 0.2), V(2.6, 0.1, 2.4), 0.18, DARK_WOOD);
    wood.beam(V(2.4, eave - 0.8, -0.8), V(0.4, 0.1, 2.6), 0.15, DARK_WOOD);
    for (let i = 0; i < 9; i++) {
      const x = rand(0.2, 2.4), z = rand(0.4, 2.4), a = rand(0, Math.PI);
      wood.beam(V(x, rand(0.05, 0.4), z), V(x + Math.cos(a) * 0.5, rand(0.05, 0.5), z + Math.sin(a) * 0.5), 0.13, WOOD);
    }
    pane(-1.6, 1.4, hd, 0, 0.9, 0.9, 0, { boarded: true });
  },
};

// ---------- town dressing ----------

function lanternPost(x, z) {
  onGround(x, z, { leanX: rand(-0.04, 0.04), leanZ: rand(-0.04, 0.04) }, () => {
    const inward = -Math.sign(x);
    wood.box(0, 1.6, 0, 0.18, 3.4, 0.18, DARK_WOOD);
    wood.beam(V(0, 3.15, 0), V(inward * 0.75, 3.2, 0), 0.1, DARK_WOOD);
    wood.beam(V(0, 2.7, 0), V(inward * 0.45, 3.15, 0), 0.07, DARK_WOOD);
    lantern(inward * 0.65, 2.7, 0);
  });
}

/** A run of posts and two rails between ground points; rails and posts go missing. */
function fenceRun(points) {
  const tops = points.map(([x, z]) => V(x + rand(-0.15, 0.15), height(x, z) + rand(0.85, 1.1), z + rand(-0.15, 0.15)));
  points.forEach(([x, z], i) => {
    wood.beam(V(x, height(x, z) - 0.2, z), tops[i], 0.14, DARK_WOOD);
    if (i === 0) return;
    for (const drop of [0.12, 0.55]) {
      if (chance(0.25)) continue;
      const a = tops[i - 1].clone(), b = tops[i].clone();
      a.y -= drop;
      b.y -= chance(0.15) ? 0.85 : drop;
      wood.beam(a, b, 0.09, WOOD);
    }
  });
}

function dressTown() {
  for (const [x, z] of LANTERNS) lanternPost(x, z);

  // Trough and hitching rail by the stable.
  onGround(TROUGH.x, TROUGH.z, {}, () => {
    const { w, d } = TROUGH, side = w / 2 - 0.05, end = d / 2;
    for (const [x, z, sx, sz] of [[-side, 0, 0.1, d], [side, 0, 0.1, d], [0, -end, w, 0.1], [0, end, w, 0.1]]) wood.box(x, 0.45, z, sx, 0.45, sz, WOOD);
    plain.box(0, 0.52, 0, w - 0.18, 0.04, d - 0.1, 0x15191b);
    for (const z of [-0.9, 0.9]) wood.box(0, 0.1, z, w + 0.07, 0.24, 0.18, DARK_WOOD);
  });
  onGround(HITCH.x, HITCH.z, {}, () => {
    for (const z of HITCH.posts) wood.box(0, 0.5, z, 0.16, 1.2, 0.16, DARK_WOOD);
    wood.beam(V(0, 1.02, -HITCH.half), V(0, 0.96, HITCH.half), 0.13, WOOD);
  });

  // The well.
  onGround(WELL.x, WELL.z, { ry: WELL.rot }, () => {
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      at({ x: Math.cos(a) * WELL.ring, z: Math.sin(a) * WELL.ring, ry: -a }, () => plain.box(0, 0.35, 0, 0.36, 0.8 + rand(-0.12, 0.08), 0.64, STONE));
    }
    plain.drum(0, -0.05, 0, 0.8, 0.8, 0.12, 10, VOID);
    for (const x of [-1.05, 1.05]) wood.box(x, 1.2, 0, 0.14, 2.4, 0.14, DARK_WOOD);
    wood.beam(V(-1.05, 1.75, 0), V(1.05, 1.75, 0), 0.12, WOOD);
    plain.box(0.15, 1.35, 0, 0.03, 0.75, 0.03, ROPE);
    wood.drum(0.15, 0.8, 0, 0.16, 0.2, 0.26, 7, WOOD);
    for (const s of [-1, 1]) slope(V(-1.35, 2.2, s * 0.85), V(1.35, 2.2, s * 0.85), V(-1.35, 2.75, 0), V(1.35, 2.75, 0), { sag: 0.05, missing: 0.1 });
  });

  // Notice board, turned a little towards the street.
  onGround(NOTICE.x, NOTICE.z, { ry: NOTICE.rot }, () => {
    for (const x of [-NOTICE.half, NOTICE.half]) wood.box(x, 1.0, 0, 0.14, 2.1, 0.14, DARK_WOOD);
    wood.box(0, 1.45, 0, 1.75, 1.05, 0.08, WOOD);
    wood.box(0, 2.1, 0, 2.1, 0.12, 0.34, DARK_WOOD);
    for (const [x, y, s] of [[-0.5, 1.6, 0.42], [0.1, 1.38, 0.36], [0.55, 1.62, 0.3], [-0.2, 1.2, 0.26]]) {
      at({ x, y, z: 0.06, rz: rand(-0.2, 0.2) }, () => plain.box(0, 0, 0, s * 0.75, s, 0.01, PAPER));
    }
  });

  // A campfire between the shack and the chapel.
  onGround(CAMPFIRE.x, CAMPFIRE.z, {}, () => {
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      plain.drum(Math.cos(a) * CAMPFIRE.ring, -0.05, Math.sin(a) * CAMPFIRE.ring, rand(0.16, 0.24), 0.08, rand(0.2, 0.28), 5, STONE);
    }
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + 0.4;
      wood.beam(V(Math.cos(a) * 0.5, 0.06, Math.sin(a) * 0.5), V(-Math.cos(a) * 0.08, 0.3, -Math.sin(a) * 0.08), 0.12, DARK_WOOD, 0.5);
    }
    fires.push(V(0, 0.15, 0).applyMatrix4(frame));
    const [from, to] = CAMPFIRE.log.map(([x, z]) => V(x, 0.18, z));
    wood.beam(from, to, 0.34, DARK_WOOD);
  });

  // Broken fence runs around the edge of town.
  let run = [];
  const flush = () => {
    if (run.length > 1) fenceRun(run);
    run = [];
  };
  for (const post of TOWN_FENCE) {
    if (post !== false) random(); // the draw that once chose the gaps: everything built later keeps its look
    if (post) run.push(post);
    else flush();
  }
  flush();
}

// ---------- gallows hill ----------

function noose(x, top, z, drop) {
  const knot = top - drop;
  plain.beam(V(x, top, z), V(x + rand(-0.08, 0.08), knot, z), 0.07, ROPE);
  plain.box(x, knot - 0.08, z, 0.14, 0.22, 0.14, ROPE, 0.8);
  const loop = Array.from({ length: 8 }, (_, i) => {
    const a = (i / 8) * Math.PI * 2;
    return V(x + Math.sin(a) * 0.24, knot - 0.5 + Math.cos(a) * 0.34, z);
  });
  loop.forEach((p, i) => plain.beam(p, loop[(i + 1) % 8], 0.07, ROPE));
}

function gallows({ h, width, deck, broken, fallen }) {
  const half = width / 2;
  if (deck) {
    for (let i = 0; i < 9; i++) wood.box(-half + 0.25 + i * ((width - 0.5) / 8), 0.72, 0.1, (width - 0.5) / 8 - 0.04, 0.12, 2.6 + rand(-0.15, 0.15), WOOD);
    for (const x of [-half + 0.3, half - 0.3]) for (const z of [-1, 1.2]) wood.box(x, 0.3, z, 0.2, 0.75, 0.2, DARK_WOOD);
    for (let i = 0; i < 3; i++) wood.box(half + 0.25 + i * 0.35, 0.55 - i * 0.22, 0.2, 0.36, 0.1, 1.3, DARK_WOOD);
  }
  for (const s of [-1, 1]) {
    const top = broken && s > 0 ? h * 0.55 : h;
    wood.beam(V(s * half, -0.3, 0), V(s * half + rand(-0.12, 0.12), top, 0), 0.32, DARK_WOOD);
    wood.beam(V(s * half, -0.1, 1.1), V(s * half, 1.4, 0), 0.18, DARK_WOOD);
    if (!broken || s < 0) wood.beam(V(s * half, h - 1.1, 0), V(s * (half - 0.9), h - 0.1, 0), 0.18, DARK_WOOD);
  }
  if (broken) {
    wood.beam(V(-half - 0.35, h, 0), V(0.4, h - 0.5, 0), 0.3, WOOD);
    const [from, to] = fallen.map(([x, z], i) => V(x, 0.15 + i * 0.05, z));
    wood.beam(from, to, 0.3, WOOD);
    noose(-half + 1.3, h - 0.3, 0, h * 0.35);
    plain.beam(V(0.3, h - 0.6, 0), V(0.5, h - 1.5, 0), 0.07, ROPE);
    return;
  }
  wood.beam(V(-half - 0.4, h, 0), V(half + 0.4, h - 0.12, 0), 0.3, WOOD);
  const count = width > 5 ? 3 : 2;
  for (let i = 0; i < count; i++) noose(-half + ((i + 1) / (count + 1)) * width, h - 0.15, 0, rand(1.1, 1.7));
}

function dressGallows() {
  for (const g of GALLOWS) onGround(g.x, g.z, { ry: g.rot }, () => gallows(g));
  for (const { x, z } of HILL_POSTS) {
    const top = rand(1.1, 1.9);
    onGround(x, z, {}, () => {
      const tip = V(rand(-0.3, 0.3), top, rand(-0.3, 0.3));
      wood.beam(V(0, -0.3, 0), tip, rand(0.2, 0.3), DARK_WOOD);
      plain.drum(tip.x, tip.y - 0.35, tip.z, 0.19, 0.19, 0.12, 6, ROPE, 0.7);
    });
  }
}

// ---------- graveyard ----------

const SLAB = [[-0.36, -0.2], [-0.36, 0.72], [-0.26, 0.92], [0, 1.02], [0.26, 0.92], [0.36, 0.72], [0.36, -0.2]];
const BROKEN = [[-0.36, -0.2], [-0.36, 0.66], [-0.12, 0.5], [0.04, 0.58], [0.36, 0.3], [0.36, -0.2]];

/** Extruded headstone outline. */
function headstone(outline) {
  const front = outline.map(([x, y]) => V(x, y, 0.09)), back = outline.map(([x, y]) => V(x, y, -0.09));
  plain.poly(front, STONE, 1.15);
  plain.poly(back, STONE);
  for (let i = 1; i < outline.length; i++) plain.poly([front[i - 1], back[i - 1], back[i], front[i]], STONE, 0.85);
}

function mound() {
  const rim = Array.from({ length: 8 }, (_, i) => {
    const a = (i / 8) * Math.PI * 2;
    return V(Math.cos(a) * 0.55, -0.06, 1.25 + Math.sin(a) * 1.0);
  });
  const crest = [V(0, rand(0.22, 0.32), 0.85), V(0, rand(0.18, 0.28), 1.65)];
  rim.forEach((p, i) => plain.poly([p, rim[(i + 1) % 8], crest[i < 4 ? 1 : 0]], DIRT));
  for (const i of [0, 4]) plain.poly([rim[i], crest[0], crest[1]], DIRT);
}

function dressGraveyard() {
  for (const grave of GRAVES) {
    onGround(grave.x, grave.z, { ry: grave.rot }, () => {
      at({ rz: grave.tilt }, () => {
        if (grave.kind === 0) {
          wood.box(0, 0.55, 0, 0.14, 1.5, 0.12, WOOD);
          wood.box(0, 0.95, 0.02, 0.78, 0.13, 0.1, WOOD);
        } else headstone(grave.kind === 1 ? SLAB : BROKEN);
      });
      if (grave.kind === 2) plain.box(rand(-0.3, 0.3), 0.08, 0.5, 0.45, 0.16, 0.3, STONE);
      if (chance(0.5) && roadDistance(grave.x, grave.z) > 4.5) mound();
    });
  }
}

// ---------- the warning at the border ----------

function skullStake({ x, z }) {
  onGround(x, z, { ry: rand(-0.3, 0.3), rz: rand(-0.12, 0.12) }, () => {
    wood.beam(V(0, -0.3, 0), V(0, 1.9, 0), 0.16, DARK_WOOD);
    wood.beam(V(-0.45, 1.45, 0), V(0.45, 1.55, 0), 0.08, DARK_WOOD);
    plain.drum(0, 1.9, 0, 0.17, 0.27, 0.22, 7, BONE);
    plain.drum(0, 2.12, 0, 0.27, 0.12, 0.2, 7, BONE);
    plain.box(0, 1.86, 0.08, 0.2, 0.12, 0.2, BONE, 0.8);
    for (const s of [-1, 1]) {
      plain.box(s * 0.11, 2.1, 0.25, 0.11, 0.1, 0.04, VOID);
      plain.beam(V(s * 0.2, 2.22, 0), V(s * 0.62, 2.55, 0), 0.08, BONE, 0.7);
    }
    plain.box(0.25, 1.15, 0.1, 0.14, 0.65, 0.02, CLOTH, 0.5);
  });
}

// ---------- assembly ----------

/** The basic-material twin of noir's fade, so lit panes dissolve together with their walls. */
function glassMaterial() {
  const material = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, fog: true });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { uFocus: shared.focus, uFadeRadius: shared.fadeRadius });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vDepth;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvDepth = -mvPosition.z;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uFocus; uniform float uFadeRadius; varying float vDepth;')
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
        if (uFocus.z - vDepth > 1.5) {
          float gap = distance(gl_FragCoord.xy, uFocus.xy) / uFadeRadius;
          float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
          if (grain > smoothstep(0.45, 1.0, gap) + 0.08) discard;
        }`);
  };
  material.customProgramCacheKey = () => 'town-glass';
  return material;
}

export function buildTown({ planks }) {
  random = rng(9001);
  lamps = [];
  fires = [];
  glass = new Bin();
  const town = { wood: new Bin(true), plain: new Bin() };
  const yard = { wood: new Bin(true), plain: new Bin() };
  const wilds = new Bin(true); // gallows hill and the skull stake
  const use = (w, p) => { wood = w; plain = p; };

  for (const b of BUILDINGS) {
    const bins = b.z > PLACES.town.z - PLACES.town.r ? town : yard;
    use(bins.wood, bins.plain);
    const lean = b.id.startsWith('shack') ? 0.05 : 0.025;
    onGround(b.x, b.z, { ry: b.rot, leanX: rand(-lean, lean), leanZ: rand(-lean, lean) * 0.5 }, () => HOUSES[b.id](b));
  }
  use(town.wood, town.plain);
  dressTown();
  use(yard.wood, yard.plain);
  dressGraveyard();
  // The hill and the stake are wood-textured throughout, ropes and bone included.
  use(wilds, wilds);
  dressGallows();
  skullStake(SKULL_STAKE);

  const group = new THREE.Group();
  group.name = 'town';
  const textured = noir({ map: planks }, { fade: true });
  const flat = noir({}, { fade: true });
  const add = (name, bin, material) => {
    const mesh = new THREE.Mesh(bin.geometry(), material);
    mesh.name = name;
    mesh.castShadow = mesh.receiveShadow = material !== lit;
    group.add(mesh);
  };
  const lit = glassMaterial();
  add('town-wood', town.wood, textured);
  add('town-plain', town.plain, flat);
  add('town-glass', glass, lit);
  add('yard-wood', yard.wood, textured);
  add('yard-plain', yard.plain, flat);
  add('wilds', wilds, textured);

  const setNight = (n) => lit.color.setScalar(0.015 + 0.985 * n);
  setNight(0);
  const spot = ({ x, y, z }) => ({ x, y, z });
  return { group, lamps: lamps.map(spot), fires: fires.map(spot), setNight };
}

/** For the other builders of wooden things: ruins.js. Sends everything built from now on into these two bins. */
function into(w, p, seed) {
  wood = w;
  plain = p;
  glass = p;
  lamps = [];
  random = rng(seed);
  frame = new THREE.Matrix4();
}
export { Bin, V, at, barrel, chance, crate, into, onGround, plain, rand, slope, wall, wood };
