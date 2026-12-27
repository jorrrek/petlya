// What people left out on the county: telegraph lines, fences, signposts, gibbets and bones.
// The data lives in shared/traces.js; this only draws it.
import * as THREE from 'three';
import { BONES, FENCES, GIBBETS, SIGNS, WIRES } from '../../shared/traces.js';
import { rng, roadDistance } from '../../shared/world.js';
import { noir } from './look.js';

const TILE = 160; // static geometry is merged per tile so that far tiles are culled
const TEXTURE_METRES = 3.25; // as in town.js: the board texture holds 13 boards
const WOOD_GAIN = 1.9; // and is very dark, so wood tints are pushed above 1
const FONT = '"Old Standard TT"';

const WOOD = 0xaea191, PALE = 0xbdb3a4, DARK_WOOD = 0x968877, STONE = 0x56524d, IRON = 0x2c2b2b;
const RUST = 0x5a463a, ROPE = 0x8d7d60, BONE = 0xa89f8b, BLACK = 0x0e0d0e;
const COAT = 0x4d453c, SACK = 0x8f8166, BOOT = 0x1d1916;

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0);
const TO_CAMERA = V(0, 0.73, 0.68); // the camera never turns, so thin ribbons can be laid to face it

let random, ground, phone;
const rand = (lo, hi) => lo + random() * (hi - lo);
const chance = (p) => random() < p;

// ---------- geometry ----------

class Bin {
  constructor(wood = false) {
    this.wood = wood;
    this.pos = [];
    this.uv = [];
    this.col = [];
  }

  /** A triangle fan; the first edge gives the direction of the grain. */
  poly(points, hex, gain = 1) {
    const color = new THREE.Color(hex).multiplyScalar(gain * (this.wood ? WOOD_GAIN : 1) * rand(0.85, 1.15));
    let uvs;
    if (this.wood) {
      const origin = points[0], along = points[1].clone().sub(origin).normalize();
      const across = points[points.length - 1].clone().sub(origin);
      across.addScaledVector(along, -across.dot(along)).normalize();
      const du = random(), dv = random(), d = V(0, 0, 0);
      uvs = points.map((p) => [d.subVectors(p, origin).dot(along) / TEXTURE_METRES + du, d.dot(across) / TEXTURE_METRES + dv]);
    }
    for (let i = 2; i < points.length; i++) {
      for (const k of [0, i - 1, i]) {
        this.pos.push(points[k].x, points[k].y, points[k].z);
        this.col.push(color.r, color.g, color.b);
        if (uvs) this.uv.push(...uvs[k]);
      }
    }
  }

  /** Joins two rings of equal length. */
  loft(low, high, hex, gain) {
    low.forEach((p, i) => {
      const j = (i + 1) % low.length;
      this.poly([p, high[i], high[j], low[j]], hex, gain);
    });
  }

  /** A timber from p0 to p1, `w` wide and `d` deep at the foot, tapering to `taper` of that; `face` steers the depth. */
  bar(p0, p1, w, d, hex, { taper = 1, face = TO_CAMERA, gain = 1, caps = true } = {}) {
    const dir = p1.clone().sub(p0).normalize();
    const side = V(0, 0, 0).crossVectors(dir, face);
    if (side.lengthSq() < 1e-4) side.crossVectors(dir, V(1, 0, 0));
    side.normalize();
    const deep = V(0, 0, 0).crossVectors(side, dir);
    const ring = (c, k) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([s, t]) => c.clone().addScaledVector(side, (s * w * k) / 2).addScaledVector(deep, (t * d * k) / 2));
    const low = ring(p0, 1), high = ring(p1, taper);
    this.loft(low, high, hex, gain);
    if (!caps) return;
    this.poly(high, hex, gain);
    this.poly(low, hex, gain);
  }

  /** A point: a pyramid of radius r on `base`. */
  spike(base, tip, r, hex, sides = 3) {
    const rim = ring(base, r, r, sides);
    rim.forEach((p, i) => this.poly([p, tip, rim[(i + 1) % sides]], hex));
  }

  /** A flat strip through `points` that shows its face to the camera. */
  ribbon(points, width, hex) {
    const edges = points.map((p, i) => {
      const along = points[Math.min(i + 1, points.length - 1)].clone().sub(points[Math.max(i - 1, 0)]);
      const side = along.cross(TO_CAMERA).setLength(width / 2);
      return [p.clone().sub(side), p.clone().add(side)];
    });
    for (let i = 1; i < edges.length; i++) this.poly([edges[i - 1][0], edges[i][0], edges[i][1], edges[i - 1][1]], hex);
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

/** A level ellipse of points around `c`. */
const ring = (c, rx, rz, sides) => Array.from({ length: sides }, (_, i) => {
  const a = (i / sides) * Math.PI * 2;
  return V(c.x + Math.cos(a) * rx, c.y, c.z + Math.sin(a) * rz);
});

/** Local-to-world: stands on (x, y, z), turned by yaw, leaning by a shear so the foot stays put. */
function frame(x, y, z, yaw = 0, leanX = 0, leanZ = 0) {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  return (lx, ly, lz) => V(x + lx * c + lz * s + leanX * ly, y + ly, z - lx * s + lz * c + leanZ * ly);
}

const onGround = (x, z, lift = 0) => V(x, ground(x, z) + lift, z);

/** A half buried field stone. */
function rock(plain, x, z) {
  const r = rand(0.13, 0.24), low = ring(onGround(x, z, -0.06), r, r * rand(0.7, 1), 6);
  const high = ring(onGround(x, z, rand(0.06, 0.15)), r * 0.6, r * 0.45, 6);
  plain.loft(low, high, STONE);
  plain.poly(high, STONE, 1.15);
}

/**
 * The camera looks north and never turns, so anything pointing north or south would be seen end on.
 * Keeps the east/west sense of an angle but holds it within `limit` of the screen's horizontal.
 * side: +1 east, -1 west; elev: how far the direction is raised towards north.
 */
function towardCamera(dx, dz, limit) {
  const side = dx >= 0 ? 1 : -1, elev = THREE.MathUtils.clamp(Math.atan2(-dz, Math.abs(dx)), -limit, limit);
  return { side, elev, dir: V(side * Math.cos(elev), 0, -Math.sin(elev)) };
}

// ---------- tiles ----------

let tiles;
function tile(x, z) {
  const key = `${Math.floor(x / TILE)},${Math.floor(z / TILE)}`;
  if (!tiles.has(key)) tiles.set(key, { wood: new Bin(true), plain: new Bin() });
  return tiles.get(key);
}

// ---------- telegraph ----------

const POLE = 6.2, ARM = 0.62, WIRE_Y = POLE - 0.22, CROW = 1.3;

function crossarm(wood, plain, at) {
  wood.bar(at(-0.85, POLE - 0.42, 0), at(0.85, POLE - 0.36, 0), 0.14, 0.12, DARK_WOOD);
  if (phone) return;
  for (const s of [-ARM, ARM]) plain.bar(at(s, POLE - 0.36, 0), at(s, WIRE_Y + 0.05, 0), 0.11, 0.11, 0x56625f, { taper: 0.6 });
  wood.bar(at(0, POLE - 1, 0.08), at(0.55, POLE - 0.42, 0.08), 0.07, 0.05, DARK_WOOD);
}

function crow(plain, p, dir) {
  // Birds sit across a wire, which also shows their profile on the lines that run north.
  const turn = chance(0.5) ? 1 : -1, fwd = V(-dir.z * turn, 0, dir.x * turn), side = V(-fwd.z, 0, fwd.x);
  const at = (f, y, s = 0) => p.clone().addScaledVector(fwd, f * CROW).addScaledVector(side, s * CROW).setY(p.y + y * CROW);
  plain.bar(at(-0.12, 0.13), at(0.14, 0.22), 0.17 * CROW, 0.19 * CROW, BLACK, { taper: 0.75 });
  plain.bar(at(0.12, 0.24), at(0.19, 0.35), 0.11 * CROW, 0.11 * CROW, BLACK, { taper: 0.8 });
  plain.spike(at(0.19, 0.34), at(0.34, 0.3), 0.045 * CROW, 0x26231f);
  plain.poly([at(-0.08, 0.17, 0.07), at(-0.38, 0.05), at(-0.08, 0.17, -0.07)], BLACK);
  for (const s of [-0.05, 0.05]) plain.bar(at(0, 0, s), at(0, 0.13, s), 0.02, 0.02, BLACK, { caps: false });
}

/** A wire between two insulators; crows may be sitting on it. */
function span(a, b, sag, crows) {
  const { plain } = tile((a.x + b.x) / 2, (a.z + b.z) / 2);
  const at = (t) => a.clone().lerp(b, t).setY(a.y + (b.y - a.y) * t - sag * 4 * t * (1 - t));
  const n = phone ? 6 : 10;
  plain.ribbon(Array.from({ length: n + 1 }, (_, i) => at(i / n)), 0.035, BLACK);
  if (!crows || phone) return;
  const dir = b.clone().sub(a).setY(0).normalize();
  let t = rand(0.2, 0.55);
  for (let i = 0; i < crows; i++, t += rand(0.025, 0.07)) crow(plain, at(t), dir);
}

/** A torn end: hangs from the insulator and drags along the ground towards the lost neighbour. */
function torn(from, towards) {
  const { plain } = tile(from.x, from.z);
  const dir = V(towards.x - from.x, 0, towards.z - from.z).normalize(), reach = rand(1.2, 4.5);
  const points = [from];
  for (let i = 1; i <= 7; i++) {
    const t = i / 7, x = from.x + dir.x * reach * t * t + rand(-0.1, 0.1), z = from.z + dir.z * reach * t * t + rand(-0.1, 0.1);
    const floor = ground(x, z) + 0.05;
    points.push(V(x, floor + Math.max(0, from.y - floor) * (1 - t) ** 1.6, z));
  }
  plain.ribbon(points, 0.035, BLACK);
}

function telegraph() {
  let spans = 0;
  for (const { posts } of WIRES) {
    const arms = posts.map((p, i) => {
      const a = posts[Math.max(i - 1, 0)], b = posts[Math.min(i + 1, posts.length - 1)];
      const yaw = Math.atan2(b.x - a.x, b.z - a.z), y = ground(p.x, p.z);
      const { wood, plain } = tile(p.x, p.z);
      const tilt = Math.tan(p.lean), lx = Math.sin(p.dir), lz = Math.cos(p.dir);

      if (p.state === 'whole') {
        const at = frame(p.x, y, p.z, yaw, lx * tilt, lz * tilt);
        wood.bar(at(0, -0.4, 0), at(rand(-0.04, 0.04), POLE, 0), 0.3, 0.3, WOOD, { taper: 0.7 });
        crossarm(wood, plain, at);
        return [at(-ARM, WIRE_Y, 0), at(ARM, WIRE_Y, 0)];
      }
      if (p.state === 'snapped') {
        const at = frame(p.x, y, p.z, yaw, lx * tilt * 0.5, lz * tilt * 0.5);
        const top = at(0, 3.1, 0);
        wood.bar(at(0, -0.4, 0), top, 0.3, 0.3, WOOD, { taper: 0.85 });
        for (const s of [-0.08, 0.04, 0.1]) wood.spike(at(s, 3.05, -s), at(s * 1.8, 3.35 + rand(0, 0.3), -s), 0.08, PALE);
        // The upper half still holds by its splinters, head in the dirt.
        const end = onGround(p.x + lx * 2.5, p.z + lz * 2.5, 0.12);
        const knee = top.clone().add(V(lx * 0.45, -0.3, lz * 0.45));
        wood.bar(knee, end, 0.25, 0.25, WOOD, { taper: 0.8 });
        wood.bar(top, knee, 0.11, 0.09, PALE);
        const back = knee.clone().sub(end).normalize(), across = V(lz, 0, -lx);
        const c = end.clone().addScaledVector(back, 0.45);
        wood.bar(c.clone().addScaledVector(across, -0.8), c.clone().addScaledVector(across, 0.8).add(V(0, 0.25, 0)), 0.13, 0.11, DARK_WOOD);
        for (const other of [posts[i - 1], posts[i + 1]]) if (other) torn(c, other);
        return null;
      }
      // Fallen: a stump, and the pole lying where it dropped.
      wood.bar(onGround(p.x, p.z, -0.3), onGround(p.x, p.z, 0.7), 0.32, 0.32, DARK_WOOD, { taper: 0.8 });
      wood.spike(onGround(p.x, p.z, 0.65), onGround(p.x + 0.1, p.z, 1.15), 0.12, PALE);
      const along = (d) => onGround(p.x + lx * d, p.z + lz * d, 0.14);
      for (const [from, to] of [[0.5, 2.4], [2.4, 4.4], [4.4, 6.1]]) wood.bar(along(from), along(to), 0.27, 0.27, DARK_WOOD, { taper: 0.93 });
      const c = along(5.7), across = V(lz, 0.12, -lx);
      wood.bar(c.clone().addScaledVector(across, -0.85).setY(ground(c.x, c.z) + 0.05), c.clone().addScaledVector(across, 0.85).add(V(0, 0.45, 0)), 0.14, 0.12, DARK_WOOD);
      return null;
    });

    for (let i = 0; i < posts.length; i++) {
      const next = i + 1 < posts.length;
      if (next && arms[i] && arms[i + 1]) {
        const crows = spans++ % 3 === 1 ? 1 + Math.floor(random() * 3) : 0, sag = rand(0.6, 1.2);
        span(arms[i][0], arms[i + 1][0], sag, crows);
        span(arms[i][1], arms[i + 1][1], sag * rand(0.8, 1.3), 0);
        continue;
      }
      if (!arms[i]) continue;
      for (const j of [i - 1, i + 1]) {
        if (posts[j] && !arms[j]) for (const from of arms[i]) torn(from, posts[j]);
      }
    }
  }
}

// ---------- fences ----------

/** A short jagged remainder of a post. */
function stump(bin, x, z, thick, hex) {
  const top = onGround(x + rand(-0.12, 0.12), z + rand(-0.12, 0.12), rand(0.18, 0.5));
  bin.bar(onGround(x, z, -0.2), top, thick, thick, hex);
  if (!phone) bin.spike(top, top.clone().add(V(rand(-0.05, 0.05), rand(0.1, 0.24), 0)), thick * 0.6, hex);
}

const PANELS = {
  rail({ wood }, a, b) {
    for (const h of [0.34, 0.66, 0.98]) {
      if (chance(0.09)) continue;
      const from = onGround(a[0] + rand(-0.06, 0.06), a[1] + rand(-0.06, 0.06), h + rand(-0.09, 0.09));
      const dropped = chance(0.1);
      const to = onGround(b[0] + rand(-0.06, 0.06), b[1] + rand(-0.06, 0.06), dropped ? 0.07 : h + rand(-0.09, 0.09));
      // Split rails: a kink in the middle and uneven thickness.
      const mid = from.clone().lerp(to, rand(0.4, 0.6)).add(V(rand(-0.05, 0.05), rand(-0.07, 0.05), rand(-0.05, 0.05)));
      wood.bar(from, mid, 0.11, 0.08, WOOD, { taper: 0.8 });
      wood.bar(mid, to, 0.09, 0.07, WOOD, { taper: 1.2 });
    }
  },

  pale({ wood }, a, b) {
    for (const h of [0.3, 0.74]) wood.bar(onGround(a[0], a[1], h), onGround(b[0], b[1], h + rand(-0.06, 0.06)), 0.08, 0.06, DARK_WOOD);
    const dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz), count = phone ? 6 : 10;
    // Pickets hang on whichever face looks south, towards the camera.
    const flip = dx < 0 ? -1 : 1, nx = (-dz * flip) / len * 0.06, nz = (dx * flip) / len * 0.06;
    // Rot has twisted them on their nails: none is seen quite edge on, even in a run towards the camera.
    const along = V(dx / len, 0, dz / len), out = V(nx, 0, nz).normalize();
    for (let i = 0; i < count; i++) {
      if (chance(0.13)) continue;
      const t = (i + 0.5) / count, base = onGround(a[0] + dx * t + nx, a[1] + dz * t + nz, 0.04);
      const h = chance(0.12) ? rand(0.35, 0.6) : rand(0.88, 1.12);
      const slant = chance(0.14) ? rand(-0.4, 0.4) : rand(-0.05, 0.05);
      const wide = V(Math.max(Math.abs(along.x), 0.75) * flip, 0, along.z * flip).normalize(), lean = rand(-0.2, 0.2);
      const at = (s, y) => base.clone().addScaledVector(wide, s).addScaledVector(along, slant * y).addScaledVector(out, lean * y).add(V(0, y, 0));
      const half = (phone ? 0.11 : 0.075) * rand(0.85, 1.1);
      wood.poly([at(-half, 0), at(-half, h - 0.12), at(rand(-0.03, 0.03), h), at(half, h - 0.14), at(half, 0)], chance(0.5) ? PALE : WOOD);
    }
  },

  iron({ plain }, a, b) {
    const sag = chance(0.1) ? rand(0.25, 0.55) : 0;
    for (const h of [0.28, 0.98]) plain.bar(onGround(a[0], a[1], h), onGround(b[0], b[1], h - sag), 0.07, 0.05, IRON, { caps: false });
    const count = phone ? 5 : 9;
    for (let i = 1; i < count; i++) {
      if (chance(0.07)) continue;
      const t = i / count, base = onGround(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, 0.06);
      const top = base.clone().add(V(rand(-0.06, 0.06), rand(1.12, 1.24) - sag * t, rand(-0.06, 0.06)));
      const hex = chance(0.4) ? RUST : IRON;
      plain.bar(base, top, 0.045, 0.045, hex, { caps: false });
      plain.spike(top, top.clone().add(V(0, 0.2, 0)), 0.065, hex, phone ? 3 : 4);
    }
  },
};

const POSTS = {
  rail(bins, x, z) {
    const top = onGround(x + rand(-0.12, 0.12), z + rand(-0.12, 0.12), rand(1.1, 1.3));
    bins.wood.bar(onGround(x, z, -0.25), top, 0.18, 0.18, DARK_WOOD, { taper: 0.8 });
  },
  pale(bins, x, z) {
    bins.wood.bar(onGround(x, z, -0.25), onGround(x + rand(-0.06, 0.06), z + rand(-0.06, 0.06), rand(0.95, 1.15)), 0.16, 0.16, DARK_WOOD);
  },
  iron(bins, x, z, gate) {
    const h = gate ? 2.1 : 1.35, size = gate ? 0.22 : 0.11;
    const top = onGround(x + rand(-0.04, 0.04), z + rand(-0.04, 0.04), h);
    bins.plain.bar(onGround(x, z, -0.25), top, size, size, gate ? RUST : IRON);
    bins.plain.spike(top, top.clone().add(V(0, gate ? 0.45 : 0.22, 0)), size * 0.95, IRON, 4);
  },
};

function fences() {
  for (const { kind, points, gaps } of FENCES) {
    const open = new Set(gaps), count = points.length - 1;
    const closed = points[0].join() === points[count].join();
    const has = (i) => (closed || (i >= 0 && i < count)) && !open.has((i + count) % count);
    // Gaps that the road passes through are gates.
    const gates = new Set();
    for (let i = 0; i < count; i++) {
      if (!open.has(i) || roadDistance(...points[i]) > 3.5) continue;
      for (let k = i; open.has((k + count) % count); k--) gates.add((k + count) % count);
      for (let k = i; open.has(k % count); k++) gates.add((k + 1) % count);
    }
    points.forEach(([x, z], i) => {
      if (closed && i === count) return;
      const bins = tile(x, z), panel = has(i), before = has(i - 1);
      if (panel || before) POSTS[kind](bins, x, z, gates.has(i) && panel !== before);
      else if (roadDistance(x, z) > 3.5) stump(kind === 'iron' ? bins.plain : bins.wood, x, z, kind === 'iron' ? 0.09 : 0.16, kind === 'iron' ? RUST : DARK_WOOD);
      if (i === count) return;
      if (panel) PANELS[kind](bins, points[i], points[i + 1]);
      else if (!phone && roadDistance(x, z) > 4.5) {
        // What is left of the missing panel lies in the grass.
        const from = onGround(x + rand(-0.5, 0.5), z + rand(-0.5, 0.5), 0.08);
        const a = rand(0, Math.PI), l = rand(0.6, 1.6), to = onGround(from.x + Math.cos(a) * l, from.z + Math.sin(a) * l, 0.08);
        if (kind === 'iron') bins.plain.bar(from, to, 0.06, 0.05, RUST);
        else bins.wood.bar(from, to, 0.11, 0.06, WOOD, { face: UP });
      }
    });
  }
}

// ---------- signposts ----------

const BOARD = 2.0, HIGH = 0.46, TIP = 0.24, TILT = 0.42;
const CELL_W = 512, CELL_H = Math.round((CELL_W * HIGH) / BOARD);

/** One canvas with every destination painted on its own strip of old board. */
function signAtlas() {
  const texts = [...new Set(SIGNS.flatMap((s) => s.arms.map((a) => a.text)))];
  const rows = Math.ceil(texts.length / 2);
  const canvas = Object.assign(document.createElement('canvas'), { width: CELL_W * 2, height: CELL_H * rows });
  const g = canvas.getContext('2d');
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = phone ? 2 : 8;

  const draw = () => {
    const r = rng(415);
    const dash = (x, y, w, h, style) => { g.fillStyle = style; g.fillRect(x, y, w, h); };
    texts.forEach((text, i) => {
      const x = (i % 2) * CELL_W, y = Math.floor(i / 2) * CELL_H;
      g.save();
      g.beginPath();
      g.rect(x, y, CELL_W, CELL_H);
      g.clip();
      dash(x, y, CELL_W, CELL_H, '#a39a89');
      // Grain, stains and the dark rim of a weathered board.
      for (let k = 0; k < 130; k++) dash(x + r() * CELL_W - 60, y + r() * CELL_H, 30 + r() * 200, 1 + r() * 2, `rgba(${r() < 0.7 ? '40,34,28' : '215,208,192'},${0.1 + r() * 0.2})`);
      for (let k = 0; k < 9; k++) {
        const cx = x + r() * CELL_W, cy = y + r() * CELL_H, size = 14 + r() * 50;
        const blot = g.createRadialGradient(cx, cy, 0, cx, cy, size);
        blot.addColorStop(0, 'rgba(45,36,28,0.3)');
        blot.addColorStop(1, 'rgba(45,36,28,0)');
        dash(cx - size, cy - size, size * 2, size * 2, blot);
      }
      g.strokeStyle = 'rgba(30,24,18,0.55)';
      g.lineWidth = 9;
      g.strokeRect(x, y, CELL_W, CELL_H);

      let size = 76;
      do g.font = `${size--}px ${FONT}, serif`;
      while (g.measureText(text).width > CELL_W * 0.83);
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillStyle = g.strokeStyle = '#17120e';
      g.lineWidth = 3.6; // a loaded brush: thick enough to survive the distance
      let cursor = x + CELL_W / 2 - g.measureText(text).width / 2;
      for (const letter of text) {
        const w = g.measureText(letter).width, ly = y + CELL_H * 0.53 + (r() - 0.5) * 6;
        g.fillText(letter, cursor + w / 2, ly);
        g.strokeText(letter, cursor + w / 2, ly);
        cursor += w;
      }
      // Paint flaked off here and there.
      for (let k = 0; k < 150; k++) dash(x + r() * CELL_W, y + r() * CELL_H, 2 + r() * 7, 1 + r() * 2, 'rgba(163,154,137,0.75)');
      g.restore();
    });
    texture.needsUpdate = true;
  };
  draw();
  document.fonts.load(`76px ${FONT}`, texts.join('')).then(draw);

  const cell = (text) => {
    const i = texts.indexOf(text);
    return { u: (i % 2) / 2, v: 1 - (Math.floor(i / 2) + 1) / rows, w: 0.5, h: 1 / rows };
  };
  return { texture, cell };
}

/** A pointed board; both faces carry the text the right way round. */
function board(faces, wood, centre, pointing, text) {
  const right = pointing.side > 0 ? pointing.dir.clone() : pointing.dir.clone().negate();
  const out = V(0, 0, 0).crossVectors(right, UP);
  const up = UP.clone().multiplyScalar(Math.cos(TILT)).addScaledVector(out, -Math.sin(TILT));
  const normal = out.clone().multiplyScalar(Math.cos(TILT)).addScaledVector(UP, Math.sin(TILT));
  const l = BOARD / 2, h = HIGH / 2, s = pointing.side;
  const outline = [
    [-s * l, -h], [s * (l - TIP), -h + rand(-0.02, 0.02)], [s * l, rand(-0.04, 0.04)],
    [s * (l - TIP), h + rand(-0.02, 0.02)], [-s * (l - rand(0, 0.06)), h],
  ];
  if (s < 0) outline.reverse();
  const at = ([u, v], depth) => centre.clone().addScaledVector(right, u).addScaledVector(up, v).addScaledVector(normal, depth);
  const front = outline.map((p) => at(p, 0.035)), rear = outline.map((p) => at(p, -0.035));
  wood.loft(front, rear, DARK_WOOD);
  for (const [points, mirror] of [[front, 1], [rear, -1]]) {
    for (let i = 2; i < outline.length; i++) {
      for (const k of mirror > 0 ? [0, i - 1, i] : [0, i, i - 1]) {
        faces.pos.push(...points[k].toArray());
        faces.uv.push(text.u + ((mirror * outline[k][0]) / BOARD + 0.5) * text.w, text.v + (outline[k][1] / HIGH + 0.5) * text.h);
        faces.col.push(1.35, 1.32, 1.27);
      }
    }
  }
}

function signs(atlas) {
  const faces = new Bin(true);
  for (const sign of SIGNS) {
    const { wood, plain } = tile(sign.x, sign.z), y = ground(sign.x, sign.z);
    const arms = sign.arms.map((a) => ({ ...a, pointing: towardCamera(Math.sin(a.rot), Math.cos(a.rot), 0.55) }))
      .sort((a, b) => a.pointing.elev - b.pointing.elev); // northward boards go on top, so none cross
    const top = 1.75 + (arms.length - 1) * 0.7;
    const at = frame(sign.x, y, sign.z, 0, rand(-0.04, 0.04), rand(-0.03, 0.02));
    wood.bar(at(0, -0.3, 0), at(0, top + 0.4, 0), 0.2, 0.2, WOOD, { taper: 0.85 });
    wood.spike(at(0, top + 0.4, 0), at(0, top + 0.6, 0), 0.13, DARK_WOOD, 4);
    arms.forEach((arm, i) => {
      const centre = at(0, 1.75 + i * 0.7, 0.14).addScaledVector(arm.pointing.dir, BOARD / 2 - 0.22);
      board(faces, wood, centre, arm.pointing, atlas.cell(arm.text));
    });
    for (let i = 0; i < (phone ? 3 : 7); i++) {
      const a = rand(0, Math.PI * 2), r = rand(0.18, 0.45);
      rock(plain, sign.x + Math.cos(a) * r, sign.z + Math.sin(a) * r);
    }
  }
  return faces;
}

// ---------- gibbets ----------

const noose = (bin, top, r) => {
  const loop = Array.from({ length: 9 }, (_, i) => {
    const a = (i / 8) * Math.PI * 2;
    return V(Math.sin(a) * r, top - r * 1.35 + Math.cos(a) * r * 1.35, 0);
  });
  for (let i = 0; i < 8; i++) bin.bar(loop[i], loop[i + 1], 0.07, 0.07, ROPE, { caps: false });
};

/** The empty loop, hanging from the origin. */
function emptyRope() {
  const bin = new Bin();
  bin.bar(V(0, 0, 0), V(0.02, -1.05, 0), 0.06, 0.06, ROPE, { caps: false });
  bin.bar(V(0.02, -0.98, 0), V(0.02, -1.24, 0), 0.14, 0.14, ROPE);
  noose(bin, -1.22, 0.23);
  return bin.geometry();
}

/** A hanged man in a sack coat, the rope from the origin to the nape of the neck. */
function hanged() {
  const bin = new Bin(), P = (x, y, z) => V(x, y, z);
  const oval = (x, y, z, rx, rz, sides = 7) => ring(P(x, y, z), rx, rz, sides);
  bin.bar(P(0, 0, 0), P(-0.07, -0.74, -0.04), 0.06, 0.06, ROPE, { caps: false });
  bin.bar(P(-0.07, -0.66, -0.04), P(-0.08, -0.86, -0.04), 0.13, 0.13, ROPE);
  // The hooded head has dropped to one side.
  const skull = [oval(0.08, -1.08, 0.04, 0.11, 0.11), oval(0.06, -0.94, 0.03, 0.19, 0.18), oval(0, -0.77, 0, 0.12, 0.12)];
  bin.loft(skull[0], skull[1], SACK);
  bin.loft(skull[1], skull[2], SACK);
  bin.poly(skull[2], SACK);
  bin.loft(oval(0.07, -1.11, 0.04, 0.13, 0.13), skull[0], ROPE);
  // Coat: narrow slumped shoulders, a long ragged skirt.
  const coat = [oval(0.05, -1.1, 0.02, 0.13, 0.11), oval(0.03, -1.27, 0, 0.36, 0.2), oval(0.01, -1.72, 0, 0.27, 0.19),
    oval(0, -2.22, 0, 0.37, 0.26).map((p) => p.add(V(0, rand(-0.14, 0.1), 0)))];
  for (let i = 1; i < coat.length; i++) bin.loft(coat[i], coat[i - 1], COAT, i === 1 ? 1.2 : 1);
  for (const s of [-1, 1]) {
    bin.bar(P(0.03 + s * 0.33, -1.28, 0), P(0.02 + s * 0.4, -1.98, 0.04), 0.14, 0.14, COAT, { taper: 0.8, gain: 1.25 });
    bin.bar(P(0.02 + s * 0.4, -1.98, 0.04), P(0.02 + s * 0.39, -2.15, 0.05), 0.09, 0.07, BONE, { gain: 0.6 });
    bin.bar(P(s * 0.12, -2.05, 0), P(s * 0.1, -2.66, 0.02), 0.15, 0.15, BOOT, { taper: 0.85, gain: 1.8 });
    bin.bar(P(s * 0.1, -2.62, 0), P(s * 0.11, -2.82, 0.16), 0.15, 0.15, BOOT, { taper: 0.75 });
  }
  return bin.geometry();
}

function gibbets(material) {
  const hung = { true: [], false: [] };
  for (const g of GIBBETS) {
    const { wood, plain } = tile(g.x, g.z), s = g.s, high = 4.1 * s;
    const arm = towardCamera(Math.cos(g.rot), -Math.sin(g.rot), 0.7).dir, yaw = Math.atan2(-arm.z, arm.x);
    const at = frame(g.x, ground(g.x, g.z), g.z, yaw, rand(-0.02, 0.02), rand(-0.02, 0.02));
    wood.bar(at(0, -0.4, 0), at(0, high + 0.2, 0), 0.3 * s, 0.3 * s, WOOD, { taper: 0.85 });
    wood.bar(at(-0.4, high, 0), at(1.8 * s, high - 0.08, 0), 0.2 * s, 0.22 * s, WOOD);
    wood.bar(at(0, high - 1.15 * s, 0), at(1 * s, high - 0.1, 0), 0.13, 0.13, DARK_WOOD);
    for (const [x, z] of [[-0.8, 0], [0, 0.8], [0, -0.8]]) wood.bar(at(x * s, -0.2, z * s), at(0, 0.9 * s, 0), 0.14, 0.14, DARK_WOOD);
    for (const x of [-0.02, 1.5 * s]) plain.bar(at(x - 0.07, high - 0.04, 0), at(x + 0.07, high - 0.04, 0), 0.27 * s, 0.29 * s, ROPE);
    hung[g.body].push({ pivot: at(1.5 * s, high - 0.12, 0), yaw, scale: g.body ? 1 : s, phase: rand(0, 6.28), body: g.body });
  }
  return [[hung.true, hanged()], [hung.false, emptyRope()]].map(([list, geometry]) => {
    const mesh = new THREE.InstancedMesh(geometry, material, list.length);
    mesh.name = list[0].body ? 'hanged' : 'nooses';
    mesh.castShadow = mesh.receiveShadow = true;
    return { mesh, list };
  });
}

// ---------- bones ----------

function skull(plain, at, s) {
  const p = (x, y, z) => at(x * s, y * s, z * s);
  // Brow wide and high, muzzle long and low: the face looks up at the sky.
  const brow = [p(-0.21, 0.32, -0.2), p(0.21, 0.32, -0.2), p(0.19, 0.33, 0.08), p(-0.19, 0.33, 0.08)];
  const nose = [p(-0.08, 0.08, 0.64), p(0.08, 0.08, 0.64)];
  const under = [p(-0.17, -0.02, -0.18), p(0.17, -0.02, -0.18), p(0.14, -0.02, 0.1), p(-0.14, -0.02, 0.1)];
  plain.poly(brow, BONE, 1.15);
  plain.poly([brow[3], brow[2], nose[1], nose[0]], BONE);
  plain.loft(under, brow, BONE, 0.85);
  for (const [i, side] of [[0, 3], [1, 2]]) plain.poly([brow[side], nose[i], under[side]], BONE, 0.9);
  plain.poly([nose[0], nose[1], under[2], under[3]], BONE, 0.7);
  for (const x of [-1, 1]) {
    plain.poly([p(x * 0.05, 0.352, -0.09), p(x * 0.18, 0.352, -0.07), p(x * 0.17, 0.35, 0.07), p(x * 0.08, 0.35, 0.09)], BLACK);
    plain.poly([p(x * 0.015, 0.2, 0.41), p(x * 0.07, 0.19, 0.44), p(x * 0.035, 0.12, 0.58)], BLACK);
    const horn = [p(x * 0.2, 0.28, -0.14), p(x * 0.48, 0.28, -0.18), p(x * 0.68, 0.4, -0.09), p(x * 0.72, 0.58, 0.04)];
    const thick = [0.14, 0.11, 0.07, 0.015];
    for (let i = 0; i < 3; i++) plain.bar(horn[i], horn[i + 1], thick[i] * s, thick[i] * s, i ? 0x968a70 : BONE, { taper: thick[i + 1] / thick[i], caps: false });
  }
}

function ribs(plain, b) {
  const s = b.s, fx = Math.sin(b.rot), fz = Math.cos(b.rot);
  // z runs along the spine, x across it; every point rides on the ground under it.
  const p = (x, y, z) => {
    const wx = b.x + (x * fz + z * fx) * s, wz = b.z + (-x * fx + z * fz) * s;
    return onGround(wx, wz, y * s);
  };
  const spine = (z) => 0.34 - (z * z) * 0.1;
  for (let i = 0; i < 9; i++) {
    const z = -1.35 + i * 0.3;
    plain.bar(p(0, spine(z), z - 0.11), p(0, spine(z + 0.2) + 0.02, z + 0.11), 0.14 * s, 0.13 * s, BONE);
    if (!phone) plain.spike(p(0, spine(z) + 0.05, z), p(0, spine(z) + 0.27, z - 0.1), 0.05 * s, BONE);
  }
  for (let i = 0; i < 6; i++) {
    const z = -0.9 + i * 0.33, size = 1 - ((i - 2.3) / 4.6) ** 2;
    for (const x of [-1, 1]) {
      const broken = chance(0.2);
      const curve = [p(0, spine(z), z), p(x * 0.46 * size, 0.82 * size, z + 0.03), p(x * 0.72 * size, 0.5 * size, z + 0.09), p(x * 0.62 * size, -0.12, z + 0.16)];
      for (let k = 0; k < (broken ? 1 + (i % 2) : 3); k++) plain.bar(curve[k], curve[k + 1], 0.09 * s * (1 - k * 0.2), 0.09 * s * (1 - k * 0.2), BONE, { taper: 0.75, caps: false });
    }
  }
  skull(plain, (x, y, z) => p(x / s + 0.18, y / s, z / s + 1.55), s * 0.85);
}

function cross(wood, plain, b) {
  const s = b.s, at = frame(b.x, ground(b.x, b.z), b.z, b.rot * 0.6, rand(-0.14, 0.14), rand(-0.08, 0.04));
  const tip = rand(-0.1, 0.1);
  wood.bar(at(0, -0.25, 0), at(rand(-0.05, 0.05), 1.35 * s, 0), 0.15 * s, 0.09, WOOD, { face: V(0, 0, 1), taper: 0.85 });
  wood.bar(at(-0.45 * s, (0.95 - tip) * s, 0.07), at(0.45 * s, (0.95 + tip) * s, 0.07), 0.13 * s, 0.06, PALE, { face: V(0, 0, 1) });
  for (const d of [-1, 1]) plain.bar(at(-0.11 * s, (0.95 - d * 0.1) * s, 0.12), at(0.11 * s, (0.95 + d * 0.1) * s, 0.12), 0.04, 0.03, ROPE);
  plain.bar(at(0.03, 0.92 * s, 0.13), at(rand(0.03, 0.14), 0.6 * s, 0.14), 0.03, 0.03, ROPE);
  for (let i = 0; i < (phone ? 3 : 6); i++) rock(plain, b.x + rand(-0.35, 0.35), b.z + rand(0, 0.55));
}

function bones() {
  for (const b of BONES) {
    const { wood, plain } = tile(b.x, b.z);
    if (b.kind === 'ribs') ribs(plain, b);
    else if (b.kind === 'cross') cross(wood, plain, b);
    else {
      // Turned so that the face, not the back of the head, meets the camera.
      const at = frame(b.x, ground(b.x, b.z), b.z, Math.sin(b.rot) * 1.1);
      skull(plain, at, b.s);
    }
  }
}

// ---------- assembly ----------

export function buildTraces({ planks, ground: heightAt, phone: small = false }) {
  random = rng(7331);
  ground = heightAt;
  phone = small;
  tiles = new Map();

  const textured = noir({ map: planks }, { fade: true });
  const flat = noir({}, { fade: true });
  const atlas = signAtlas();
  const painted = noir({ map: atlas.texture, side: THREE.FrontSide }, { fade: true });

  const group = new THREE.Group();
  group.name = 'traces';
  const add = (mesh) => {
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    group.add(mesh);
  };

  telegraph();
  fences();
  const faces = signs(atlas);
  const swinging = gibbets(flat);
  bones();

  for (const [key, bins] of tiles) {
    for (const [name, bin, material] of [['wood', bins.wood, textured], ['plain', bins.plain, flat]]) {
      if (!bin.pos.length) continue;
      const mesh = new THREE.Mesh(bin.geometry(), material);
      mesh.name = `traces-${name} ${key}`;
      add(mesh);
    }
  }
  const lettering = new THREE.Mesh(faces.geometry(), painted);
  lettering.name = 'traces-signs';
  add(lettering);

  const pose = new THREE.Object3D();
  pose.rotation.order = 'YXZ';
  function update(time, wind = 1) {
    for (const { mesh, list } of swinging) {
      list.forEach((h, i) => {
        const sway = (h.body ? 0.06 : 0.17) * wind, t = time * (h.body ? 1.1 : 1.6) + h.phase;
        pose.position.copy(h.pivot);
        // A body also turns slowly on its rope.
        pose.rotation.set(Math.sin(t * 0.77) * sway * 0.6, h.yaw + (h.body ? Math.sin(time * 0.23 + h.phase) * 0.6 : Math.sin(t * 0.4) * 0.3), Math.sin(t) * sway);
        pose.scale.setScalar(h.scale);
        pose.updateMatrix();
        mesh.setMatrixAt(i, pose.matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
    }
  }
  update(0);
  for (const { mesh } of swinging) {
    mesh.computeBoundingSphere();
    group.add(mesh);
  }
  return { group, update };
}
