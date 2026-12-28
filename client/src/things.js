// Things one can open, pick up or mourn: stashes, weapons and coins on the ground, the graves of players.
// All geometry is built here. What lies still is merged; a moving piece gets its own mesh only while it moves.
import * as THREE from 'three';
import { buildWeapon } from './arms.js';
import { ELEMENTS } from './fx.js';
import { noir } from './look.js';

const TILE = 160;
const TEXTURE_METRES = 3.25; // as in town.js: the board texture holds 13 boards
const WOOD_GAIN = 1.9; // and is very dark
const FONT = '"Old Standard TT"';

const WOOD = 0xaea191, PALE = 0xbdb3a4, DARK_WOOD = 0x776a5d, STONE = 0x6e6a64, IRON = 0x2c2b2b;
const EARTH = 0x4a3a2a, CLOD = 0x655039, SPOIL = 0x261c13, VOID = 0x0b0908, BONE = 0xc2b9a2, ROPE = 0x9c8a67;
const LEATHER = 0x5d4230, LEATHER_DARK = 0x37261b, HAT = 0x211c18, RAG = 0x8c6f45, RED_RAG = 0x6e211c;
const COIN = 0x8f7c4c, COIN_DARK = 0x655636, CLOTH = 0x6a6358, PAPER = 0xa59c88, RUSTY = 0x86705a;

const OPEN_TIME = { chest: 0.6, satchel: 0.7, grave: 0.9, cart: 0.8 };
const GLINT = { reach: 9, every: 2, spread: 2, time: 0.45, size: 0.34, day: 0.3, night: 0.8 };
const DROP = { scale: 1.5, gain: 1.15, turn: 0.35, lift: 0.015, flight: 0.45, arc: 1.1, spins: 1.5, bounce: 0.16, hop: 0.13, coins: 14 };
const TAKE = { time: 0.2, rise: 1.1 };
const SINK = { time: 1, depth: 1.7 };
const THREAD = { height: 3, core: 0.028, halo: 0.13, day: 0.9, night: 0.55 };
const RIM = { pale: 'rgba(196,190,174,0.62)', width: 4, night: 0.45 }; // the pale edge of a plain weapon, in atlas pixels
const DECAL = { size: 1024, w: 128, h: 64, margin: 8 };
const NAME = { size: 1024, w: 256, h: 64, length: 16 };

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0);
const TO_CAMERA = V(0, 0.73, 0.68); // the camera never turns
const clamp01 = (v) => Math.min(1, Math.max(0, v));
const ease = (k) => 1 - (1 - k) ** 3;
const overshoot = (k) => 1 + 2.4 * (k - 1) ** 3 + 1.4 * (k - 1) ** 2;
const hashText = (text) => [...String(text)].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261);

let random = Math.random;
/** Restarts the dice from a name, so a thing looks the same every time it is built. */
function seed(name) {
  let s = hashText(name);
  random = () => ((s = Math.imul(s ^ (s >>> 15), 0x2c9277b5) + 0x6d2b79f5 >>> 0) / 4294967296);
}
const rand = (lo, hi) => lo + random() * (hi - lo);

// ---------- geometry ----------

class Bin {
  constructor(wood = false) {
    this.wood = wood;
    this.pos = [];
    this.col = [];
    this.uv = [];
  }

  /** A triangle fan; the first edge gives the direction of the grain. */
  poly(points, hex, gain = 1) {
    const color = new THREE.Color(hex).multiplyScalar(gain * (this.wood ? WOOD_GAIN : 1) * rand(0.86, 1.14));
    let uvs;
    if (this.wood) {
      const origin = points[0], along = points[1].clone().sub(origin).normalize();
      const across = points[points.length - 1].clone().sub(origin);
      across.addScaledVector(along, -across.dot(along)).normalize();
      const du = random(), dv = random(), d = V();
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

  /** Skins two rings of equal length and closes the far one. */
  loft(low, high, hex, gain) {
    this.skin(low, high, hex, gain);
    this.poly(high, hex, gain);
  }

  skin(low, high, hex, gain) {
    low.forEach((p, i) => {
      const j = (i + 1) % low.length;
      this.poly([p, high[i], high[j], low[j]], hex, gain);
    });
  }

  /** A timber from a to b (given as [x, y, z]), `w` wide and `d` deep. */
  bar(a, b, w, d, hex, { taper = 1, gain = 1, capped = true } = {}) {
    const p0 = V(...a), p1 = V(...b), dir = p1.clone().sub(p0).normalize();
    const side = V().crossVectors(dir, TO_CAMERA).normalize(), deep = V().crossVectors(side, dir);
    const ring = (c, k) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([s, t]) => c.clone().addScaledVector(side, (s * w * k) / 2).addScaledVector(deep, (t * d * k) / 2));
    const low = ring(p0, 1);
    if (!capped) return this.skin(low, ring(p1, taper), hex, gain);
    this.loft(low, ring(p1, taper), hex, gain);
    this.poly(low, hex, gain);
  }

  /** A box of size [w, h, d] centred on c, with optional yaw and roll. */
  box(c, [w, h, d], hex, { ry = 0, rz = 0, gain } = {}) {
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, ry, rz, 'YXZ'));
    const long = w >= d ? 0 : 2, half = [w / 2, h / 2, d / 2];
    const end = (s) => {
      const axis = V().setComponent(long, s * half[long]).applyQuaternion(q);
      return axis.add(V(...c)).toArray();
    };
    const u = V().setComponent(2 - long, half[2 - long]).applyQuaternion(q), v = V(0, h / 2, 0).applyQuaternion(q);
    const ring = (p) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([s, t]) => V(...p).addScaledVector(u, s).addScaledVector(v, t));
    const low = ring(end(-1));
    this.loft(low, ring(end(1)), hex, gain);
    this.poly(low, hex, gain);
  }

  /** A thick polyline: rope, strap, wheel rim. */
  cord(points, w, hex, gain) {
    for (let i = 1; i < points.length; i++) this.bar(points[i - 1], points[i], w, w, hex, { gain, capped: false });
  }
}

/** A level, slightly irregular ellipse of points. */
const ring = (x, y, z, rx, rz, sides, rough = 0) => Array.from({ length: sides }, (_, i) => {
  const a = (i / sides) * Math.PI * 2, k = 1 + rand(-rough, rough);
  return V(x + Math.cos(a) * rx * k, y, z + Math.sin(a) * rz * k);
});

/** Arrays of one material's triangles, ready to be merged. */
const chunk = (bin) => ({ pos: new Float32Array(bin.pos), col: new Float32Array(bin.col), uv: bin.uv.length ? new Float32Array(bin.uv) : null });

/**
 * A piece of a model: what `build` draws into (wood, plain) bins. `pose(k, m)` sets the matrix that carries it
 * from closed (k = 0) to open (k = 1); a piece without a pose never moves.
 */
function piece(build, pose = null) {
  const wood = new Bin(true), plain = new Bin();
  build(wood, plain);
  const chunks = {};
  if (wood.pos.length) chunks.wood = chunk(wood);
  if (plain.pos.length) chunks.plain = chunk(plain);
  return { chunks, pose };
}

/** A pose that swings about `pivot`, then shifts; `at(k)` gives { move, turn, size }. */
function swing(pivot, at) {
  const q = new THREE.Quaternion(), e = new THREE.Euler(), p = V(), s = V(), back = new THREE.Matrix4();
  return (k, m) => {
    const { move = [0, 0, 0], turn = [0, 0, 0], size = 1 } = at(k);
    m.compose(p.set(...pivot).add(V(...move)), q.setFromEuler(e.set(...turn)), s.setScalar(size));
    return m.multiply(back.makeTranslation(-pivot[0], -pivot[1], -pivot[2]));
  };
}

/** Joins chunks, each moved by its matrix, into one geometry. */
function merge(list) {
  const total = list.reduce((n, [c]) => n + c.pos.length, 0);
  const pos = new Float32Array(total), col = new Float32Array(total), uv = list[0][0].uv ? new Float32Array((total / 3) * 2) : null;
  const p = V();
  let at = 0;
  for (const [c, m] of list) {
    for (let i = 0; i < c.pos.length; i += 3) p.fromArray(c.pos, i).applyMatrix4(m).toArray(pos, at + i);
    col.set(c.col, at);
    uv?.set(c.uv, (at / 3) * 2);
    at += c.pos.length;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  if (uv) g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

// ---------- small things found on several models ----------

/** A strip of cloth knotted at p and hanging down, towards the camera. */
function rag(plain, [x, y, z], hex, length = 0.42, width = 0.13) {
  plain.box([x, y, z], [width * 1.1, 0.07, 0.09], hex);
  for (const [s, l] of [[-1, 1], [1, 0.65]]) {
    const at = (t, w) => [V(x + s * t * 0.09 - w / 2, y - l * length * t, z + 0.04 + t * 0.07), V(x + s * t * 0.09 + w / 2, y - l * length * t - 0.02 * s, z + 0.04 + t * 0.07)];
    const [a, b] = at(0, width * 0.7), [c, d] = at(0.55, width), [e, f] = at(1, width * 0.35);
    plain.poly([a, b, d, c], hex);
    plain.poly([c, d, f, e], hex, 0.85);
  }
}

/** A sign cut into wood: pale strokes of an eye struck through, facing up or south. */
function carving(plain, [x, y, z], size, flat) {
  const p = (u, v) => (flat ? [x + u * size, y, z - v * size] : [x + u * size, y + v * size, z]);
  const w = size * 0.2;
  plain.cord([p(-1, 0), p(0, 0.6), p(1, 0), p(0, -0.6), p(-1, 0)], w, PALE, 1.25);
  plain.cord([p(-0.45, -0.95), p(0.45, 0.95)], w, PALE, 1.25);
}

/** A skeletal hand: wrist at `wrist`, fingers reaching through the points of `reach`. */
function hand(plain, wrist, reach) {
  const w = V(...wrist);
  reach.forEach(([mid, tip]) => {
    plain.bar(wrist, mid, 0.05, 0.045, BONE, { taper: 0.75 });
    plain.bar(mid, tip, 0.04, 0.035, BONE, { taper: 0.45 });
    plain.box(mid, [0.05, 0.045, 0.05], BONE);
  });
  plain.box(w.toArray(), [0.13, 0.07, 0.1], BONE, { gain: 0.9 });
}

/** A noose hanging from p: a cord, a knot and the loop. */
function noose(plain, [x, y, z], drop, r) {
  plain.bar([x, y, z], [x + 0.02, y - drop, z], 0.035, 0.035, ROPE);
  plain.box([x + 0.02, y - drop - 0.05, z], [0.09, 0.11, 0.09], ROPE);
  const loop = Array.from({ length: 8 }, (_, i) => {
    const a = (i / 7) * Math.PI * 2;
    return [x + 0.02 + Math.sin(a) * r, y - drop - 0.09 - r + Math.cos(a) * r, z];
  });
  plain.cord(loop, 0.045, ROPE);
}

/** A long nail driven in from `from` towards `to`, its head left out. */
function nail(plain, from, to) {
  plain.bar(from, to, 0.032, 0.032, IRON, { taper: 0.6, capped: false });
  plain.box(from, [0.075, 0.04, 0.075], RUSTY);
}

/** A long heap of dug earth, square shouldered like a grave; `half` keeps one side of it (-1, 1) or all of it (0). */
function mound(plain, rx, rz, h, hex, half = 0) {
  const square = (v) => Math.sign(v) * Math.abs(v) ** 0.55;
  const level = (y, kx, kz, rough) => Array.from({ length: 10 }, (_, i) => {
    const a = ((i + 0.5) / 10) * Math.PI * 2, k = 1 + rand(-rough, rough);
    const x = square(Math.cos(a)) * rx * kx * k;
    // The halves overlap a little, so the closed heap shows no seam.
    return V(half && x * half < 0 ? -half * 0.035 : x, y + rand(-0.025, 0.025), square(Math.sin(a)) * rz * kz * k);
  });
  const low = level(-0.04, 1, 1, 0.14), mid = level(h * 0.75, 0.66, 0.84, 0.16), top = level(h, 0.2, 0.6, 0.3);
  low.forEach((p, i) => {
    const j = (i + 1) % low.length;
    plain.poly([p, mid[i], mid[j]], hex, 0.9);
    plain.poly([p, mid[j], low[j]], hex, 1.05);
  });
  plain.loft(mid, top, hex, 1.12);
  // Clods: along the crest and spilled round the foot.
  for (let i = 0; i < (half ? 7 : 13); i++) {
    const foot = i % 3 > 0, z = rand(-1, 1) * rz * (foot ? 1.1 : 0.7);
    const x = (half || (random() < 0.5 ? -1 : 1)) * rx * (foot ? rand(0.95, 1.3) : rand(0.05, 0.35));
    const y = foot ? 0 : h * 0.95, r = rand(0.04, 0.085);
    plain.skin(ring(x, y - 0.02, z, r, r, 4, 0.4), ring(x + rand(-0.02, 0.02), y + r * 0.9, z, r * 0.25, r * 0.25, 4), CLOD);
  }
}

/** A flat many sided coin. */
function coin(plain, x, y, z, r = 0.055) {
  const low = ring(x, y, z, r, r, 6), high = low.map((p) => p.clone().setY(y + 0.022 + rand(-0.008, 0.012)));
  plain.loft(low, high, random() < 0.6 ? COIN : COIN_DARK);
}

// ---------- stashes ----------

/** Each look returns its pieces and the point that glints. */
const STASH = {
  chest(rank) {
    const W = 0.5, H = 0.46, D = 0.3;
    const body = piece((wood, plain) => {
      for (const s of [-1, 1]) {
        wood.box([0, H / 2, s * (D - 0.035)], [W * 2, H, 0.07], s > 0 ? WOOD : DARK_WOOD);
        wood.box([s * (W - 0.035), H / 2, 0], [0.07, H - 0.01, D * 2 - 0.14], DARK_WOOD);
        plain.box([s * 0.3, H / 2, D + 0.008], [0.08, H + 0.01, 0.02], IRON);
        plain.box([s * W, H / 2, D], [0.07, H + 0.02, 0.07], IRON);
      }
      plain.box([0, 0.09, 0], [W * 2 - 0.14, 0.02, D * 2 - 0.14], VOID);
      // What is left inside: a bundle, a bottle, a few coins.
      plain.box([-0.2, 0.2, -0.02], [0.34, 0.2, 0.27], CLOTH, { ry: 0.3 });
      plain.bar([0.05, 0.14, -0.06], [0.33, 0.16, 0.08], 0.09, 0.09, 0x3d4a42, { taper: 0.5 });
      for (let i = 0; i < 6; i++) coin(plain, rand(0.0, 0.38), 0.11 + rand(0, 0.04), rand(-0.12, 0.16), 0.045);
    });
    const lid = piece((wood, plain) => {
      // Gabled: it catches the light on two faces and reads as a chest from above.
      const profile = [[D + 0.02, H], [D + 0.02, H + 0.07], [0.12, H + 0.19], [-0.12, H + 0.19], [-D - 0.02, H + 0.07], [-D - 0.02, H]];
      const end = (x) => profile.map(([z, y]) => V(x, y, z));
      const left = end(-W - 0.02), right = end(W + 0.02);
      for (let i = 0; i < 6; i++) {
        const j = (i + 1) % 6;
        wood.poly([left[i], right[i], right[j], left[j]], i === 2 ? PALE : i === 5 ? DARK_WOOD : WOOD);
      }
      wood.poly(left, DARK_WOOD);
      wood.poly(right, DARK_WOOD);
      for (const x of [-0.3, 0.3]) {
        plain.cord(profile.slice(0, 5).map(([z, y]) => [x, y + 0.01, z * 1.03]), 0.07, IRON);
      }
      plain.box([0, H + 0.01, D + 0.035], [0.13, 0.14, 0.035], 0x6d6354);
      if (rank === 2) carving(plain, [0, H + 0.205, 0], 0.11, true);
      if (rank === 3) {
        // A dead hand still holds it shut.
        const y = H + 0.23;
        plain.bar([0.56, y - 0.04, -0.22], [0.24, y + 0.01, -0.07], 0.06, 0.06, BONE);
        hand(plain, [0.2, y + 0.01, -0.05], [-0.15, -0.06, 0.03, 0.12].map((x, i) => [[x, y, 0.14 + (i % 2) * 0.03], [x - 0.03, H + 0.05, D + 0.07]]));
        for (const [x, z] of [[-0.44, 0.2], [-0.44, -0.2], [-0.14, -0.2], [0.44, 0.2]]) nail(plain, [x * 1.04, H + 0.25, z], [x, H + 0.1, z * 0.9]);
      }
    }, swing([0, H, -D], (k) => ({ turn: [-1.95 * overshoot(k), 0, 0] })));
    const pieces = [body, lid];
    if (rank === 2) pieces.push(piece((wood, plain) => rag(plain, [W + 0.02, H - 0.06, D], RAG)));
    return { pieces, glint: [0, H + 0.02, D + 0.09], dust: 'wood' };
  },

  satchel(rank) {
    const post = piece((wood, plain) => {
      wood.bar([-0.3, -0.2, -0.08], [-0.36, 1.32, -0.1], 0.15, 0.14, WOOD, { taper: 0.75 });
      wood.bar([-0.42, 1.12, -0.08], [0.34, 1.2, -0.02], 0.08, 0.08, DARK_WOOD, { taper: 0.6 });
      wood.bar([-0.36, 1.28, -0.1], [-0.52, 1.52, -0.12], 0.07, 0.06, DARK_WOOD, { taper: 0.3 });
      // The end of the strap that stays behind.
      plain.cord([[0.08, 1.2, 0.03], [0.1, 1.02, 0.06]], 0.05, LEATHER_DARK);
      for (let i = 0; i < 4; i++) plain.box([-0.32 + rand(-0.25, 0.3), 0.04, rand(-0.15, 0.2)], [0.17, 0.1, 0.15], STONE, { ry: rand(0, 3) });
      if (rank === 2) {
        carving(plain, [-0.33, 0.74, 0.005], 0.085, false);
        rag(plain, [0.32, 1.18, 0.01], RAG);
      }
      if (rank === 3) noose(plain, [0.33, 1.17, 0.04], 0.34, 0.14);
    });
    // Built where it hangs: the top at y 0.86.
    const fall = (k) => ({ move: [0.06 * k, -0.4 * ease(k), 0.36 * ease(k)], turn: [-1.45 * k * k, 0, 0.12 * k] });
    const carried = swing([0, 0.45, 0.07], fall);
    const bag = piece((wood, plain) => {
      const face = (z, w, top, bottom) => [V(-w, top, z), V(w, top, z), V(w * 1.18, bottom + 0.07, z), V(w * 0.86, bottom, z), V(-w * 0.86, bottom, z), V(-w * 1.18, bottom + 0.07, z)];
      const back = face(-0.01, 0.23, 0.86, 0.43), front = face(0.17, 0.24, 0.84, 0.44);
      plain.loft(back, front, LEATHER);
      plain.poly(back, LEATHER_DARK);
      plain.cord([[-0.19, 0.84, 0.05], [-0.07, 1.06, 0.03], [0.08, 1.18, 0.02], [0.19, 0.84, 0.05]], 0.05, LEATHER_DARK);
      plain.box([0, 0.55, 0.185], [0.2, 0.13, 0.03], LEATHER_DARK);
    }, carried);
    const hinge = new THREE.Matrix4(), turn = swing([0, 0.87, 0.02], (k) => ({ turn: [-2.3 * ease(clamp01(k * 1.6 - 0.6)), 0, 0] }));
    const flap = piece((wood, plain) => {
      const p = (x, y, z) => V(x, y, z);
      plain.poly([p(-0.25, 0.87, -0.02), p(0.25, 0.87, -0.02), p(0.25, 0.86, 0.19), p(-0.25, 0.86, 0.19)], LEATHER, 1.35);
      plain.poly([p(-0.25, 0.86, 0.19), p(0.25, 0.86, 0.19), p(0.21, 0.66, 0.2), p(0, 0.59, 0.205), p(-0.21, 0.66, 0.2)], LEATHER, 1.2);
      plain.box([0, 0.65, 0.215], [0.07, 0.09, 0.02], 0x9a8a5e);
    }, (k, m) => carried(k, m).multiply(turn(k, hinge)));
    const spill = piece((wood, plain) => {
      for (const [x, z, ry] of [[-0.12, 0.83, 0.5], [0.16, 0.93, -0.3], [0.3, 0.74, 1.2]]) plain.box([x, 0.02, z], [0.2, 0.012, 0.14], PAPER, { ry });
      for (let i = 0; i < 7; i++) coin(plain, rand(-0.25, 0.35), 0.01, rand(0.68, 1.0), 0.04);
    }, swing([0, 0, 0.7], (k) => ({ size: ease(clamp01(k * 2 - 1)) })));
    return { pieces: [post, bag, flap, spill], glint: [0, 0.66, 0.24], dust: 'dirt' };
  },

  grave(rank) {
    const under = piece((wood, plain) => {
      // A leaning slab at the head and the box in the hole, hidden until the earth is off.
      plain.loft(
        [V(-0.3, -0.1, -0.98), V(0.3, -0.1, -0.96), V(0.3, -0.1, -1.12), V(-0.3, -0.1, -1.14)],
        [V(-0.2, 0.74, -1.02), V(0.16, 0.8, -1.0), V(0.16, 0.78, -1.12), V(-0.2, 0.72, -1.13)], STONE,
      );
      plain.box([-0.02, 0.5, -0.98], [0.05, 0.26, 0.03], VOID);
      plain.box([-0.02, 0.55, -0.98], [0.17, 0.05, 0.03], VOID);
      wood.box([0, 0.06, 0.02], [0.5, 0.09, 0.74], DARK_WOOD);
      for (const s of [-1, 1]) wood.box([s * 0.24, 0.13, 0.02], [0.05, 0.12, 0.74], WOOD);
      plain.box([0, 0.12, -0.1], [0.3, 0.07, 0.34], CLOTH, { ry: 0.2 });
      for (let i = 0; i < 5; i++) coin(plain, rand(-0.13, 0.13), 0.11, rand(0.08, 0.32), 0.045);
      if (rank === 2) rag(plain, [0.16, 0.72, -0.96], RAG);
      if (rank === 3) noose(plain, [-0.14, 0.72, -0.94], 0.14, 0.13);
    });
    // The hole opens as the earth goes; while closed it is drawn in, well under the heap.
    const hole = piece((wood, plain) => {
      const edge = ring(0, 0.018, 0.02, 0.47, 0.75, 8, 0.1);
      plain.poly(edge, VOID);
      plain.skin(edge, edge.map((p) => V(p.x * rand(1.15, 1.35), 0.012, p.z * rand(1.1, 1.22))), SPOIL);
    }, swing([0, 0, 0.02], (k) => ({ size: 0.55 + 0.45 * ease(k) })));
    const halves = [-1, 1].map((s) => piece((wood, plain) => {
      mound(plain, 0.52, 0.86, 0.23, EARTH, s);
      if (rank === 3 && s > 0) {
        // Somebody did not stay under.
        plain.bar([0.06, 0.1, 0.12], [0.17, 0.42, 0.34], 0.08, 0.07, BONE);
        hand(plain, [0.18, 0.45, 0.36], [[0.05, 0.62, 0.4], [0.16, 0.68, 0.42], [0.27, 0.65, 0.42], [0.34, 0.55, 0.42]]
          .map(([x, y, z]) => [[x, y, z], [x - 0.02, y + 0.02, z + 0.14]]));
      }
    }, swing([0, 0, 0], (k) => ({ move: [s * 0.62 * ease(k), 0, 0], turn: [0, s * -0.12 * k, 0], size: 1 - 0.12 * k }))));
    const shovel = piece((wood, plain) => {
      wood.bar([0.34, 0.26, 0.3], [0.56, 1.08, 0.2], 0.065, 0.065, PALE);
      wood.bar([0.49, 1.07, 0.21], [0.63, 1.09, 0.19], 0.05, 0.05, PALE);
      plain.bar([0.35, 0.3, 0.3], [0.29, 0.06, 0.33], 0.2, 0.035, 0x55483c, { taper: 0.75 });
    }, swing([0.3, 0.06, 0.33], (k) => ({ move: [0.82 * ease(k), 0.01, 0.15 * k], turn: [0, -0.35 * k, -1.33 * k * k] })));
    return { pieces: [under, hole, ...halves, shovel], glint: [0.3, 0.3, 0.34], dust: 'dirt' };
  },

  cart(rank) {
    const BED = 0.52;
    const frame = piece((wood, plain) => {
      // Long axis across the screen, so the wheel is seen round.
      wood.box([0, BED, 0], [1.6, 0.09, 0.8], DARK_WOOD);
      wood.box([0, BED + 0.13, -0.4], [1.62, 0.2, 0.06], WOOD);
      wood.box([-0.8, BED + 0.11, 0], [0.06, 0.18, 0.78], WOOD);
      wood.box([0.12, BED + 0.08, 0.4], [1.02, 0.1, 0.06], WOOD, { rz: -0.04 });
      for (const z of [-0.3, 0.3]) wood.bar([0.74, BED - 0.03, z], [1.62, 0.05, z * 1.15], 0.09, 0.08, WOOD);
      wood.bar([0.62, BED, 0], [0.7, -0.05, 0.05], 0.1, 0.1, DARK_WOOD);
      const wheel = (cx, cy, cz, flat) => {
        const at = (a, r) => (flat ? [cx + Math.cos(a) * r, cy, cz + Math.sin(a) * r] : [cx + Math.cos(a) * r, cy + Math.sin(a) * r, cz]);
        const rim = Array.from({ length: 10 }, (_, i) => at((i / 9) * Math.PI * 2, 0.42));
        wood.cord(flat ? rim.slice(0, 8) : rim, 0.09, WOOD);
        for (let i = 0; i < (flat ? 4 : 7); i++) wood.bar(at(0, 0), at((i / (flat ? 4 : 7)) * Math.PI * 2 + 0.3, 0.41), 0.055, 0.05, PALE, { capped: false });
        plain.box([cx, cy, cz], [0.14, 0.14, 0.14], IRON);
      };
      wheel(-0.46, 0.44, 0.48, false);
      wheel(0.86, 0.05, 0.82, true);
      // The crate: hollow, something dull in it.
      for (const s of [-1, 1]) {
        wood.box([-0.1, BED + 0.2, s * 0.22], [0.8, 0.3, 0.05], s > 0 ? WOOD : DARK_WOOD);
        wood.box([-0.1 + s * 0.38, BED + 0.2, 0], [0.05, 0.29, 0.39], DARK_WOOD);
      }
      plain.box([-0.1, BED + 0.08, 0], [0.71, 0.02, 0.39], VOID);
      plain.box([-0.26, BED + 0.17, 0], [0.3, 0.16, 0.26], CLOTH, { ry: -0.25 });
      plain.bar([0.0, BED + 0.14, -0.08], [0.24, BED + 0.16, 0.09], 0.1, 0.1, LEATHER);
      for (let i = 0; i < 5; i++) coin(plain, rand(-0.05, 0.24), BED + 0.1, rand(-0.12, 0.12), 0.045);
      if (rank === 2) {
        carving(plain, [0.52, BED + 0.05, 0.445], 0.1, false);
        rag(plain, [1.15, 0.33, 0.33], RAG, 0.3);
      }
      if (rank === 3) {
        for (let i = 0; i < 4; i++) nail(plain, [-0.42 + i * 0.22, BED + 0.24 + (i % 2) * 0.06, 0.37], [-0.42 + i * 0.22, BED + 0.2, 0.2]);
        for (const [s, z] of [[-1, 0.12], [1, -0.1]]) nail(plain, [-0.1 + s * 0.55, BED + 0.3, z], [-0.1 + s * 0.38, BED + 0.24, z]);
      }
    });
    // Boards nailed over the crate, and where each ends up once pried off.
    const boards = [[-0.13, 0.08, [-1.05, 0.04, 0.55], 0.9], [0.0, -0.05, [0.12, 0.05, 0.86], -0.2], [0.13, 0.04, [-0.15, 0.08, -0.82], 0.5]].map(([z, ry, to, spin], i) => {
      const home = [-0.1, BED + 0.385, z];
      return piece((wood, plain) => {
        wood.box(home, [0.92, 0.05, 0.12], i === 1 ? PALE : WOOD, { ry });
        for (const s of [-1, 1]) {
          if (rank === 3) nail(plain, [-0.1 + s * 0.4, BED + 0.56, z], [-0.1 + s * 0.4, BED + 0.34, z]);
          else plain.box([-0.1 + s * 0.39, BED + 0.415, z - s * 0.39 * Math.sin(ry)], [0.06, 0.02, 0.06], IRON);
        }
      }, swing(home, (k) => {
        const t = clamp01(k * 1.3 - i * 0.15);
        return { move: [(to[0] - home[0]) * t, (to[1] - home[1]) * t * t + Math.sin(t * Math.PI) * 0.55, (to[2] - home[2]) * t], turn: [0, spin * t, Math.sin(t * Math.PI) * spin] };
      }));
    });
    return { pieces: [frame, ...boards], glint: [-0.1, BED + 0.44, 0.14], dust: 'wood' };
  },
};

// ---------- the graves of players ----------

const BOARD = { w: 1.3, h: 0.33, y: 0.86 };

function graveModel({ own, rich }, cell) {
  const lean = -0.42, crook = rand(0.05, 0.11) * (random() < 0.5 ? -1 : 1);
  // The cross leans back so the camera reads the board.
  const cross = new THREE.Matrix4().compose(V(0, 0, -0.62), new THREE.Quaternion().setFromEuler(new THREE.Euler(lean, 0, crook)), V(1, 1, 1));
  const planks = piece((wood, plain) => {
    wood.bar([0, -0.3, 0], [0.01, 1.3, 0], 0.15, 0.09, WOOD);
    wood.box([0, BOARD.y, 0.07], [BOARD.w, BOARD.h, 0.05], PALE, { rz: -crook * 0.4 });
    // The hat on top.
    const brim = ring(0.02, 1.27, 0.02, 0.29, 0.26, 8), over = brim.map((p) => p.clone().setY(p.y + 0.035));
    plain.loft(brim, over, HAT, 1.3);
    plain.poly(brim, HAT);
    plain.loft(ring(0.02, 1.3, 0.02, 0.15, 0.14, 8), ring(0.02, 1.47, 0.02, 0.12, 0.11, 8), HAT);
    plain.loft(ring(0.02, 1.31, 0.02, 0.158, 0.148, 8), ring(0.02, 1.35, 0.02, 0.153, 0.143, 8), LEATHER);
    // The noose round the neck of the cross, its knot and tail to one side.
    for (const y of [0.62, 0.57]) plain.cord([[-0.1, y, 0.02], [-0.08, y - 0.02, 0.1], [0.08, y - 0.04, 0.1], [0.1, y - 0.01, 0.02]], 0.055, ROPE);
    plain.box([0.11, 0.55, 0.11], [0.1, 0.12, 0.09], ROPE);
    plain.cord([[0.11, 0.53, 0.12], [0.2, 0.3, 0.16], [0.17, 0.07, 0.28]], 0.045, ROPE);
    if (own) rag(plain, [-BOARD.w / 2 + 0.06, BOARD.y - 0.1 + crook * 0.25, 0.1], RED_RAG, 0.55, 0.19);
    for (const chunkBin of [wood, plain]) {
      for (let i = 0, p = V(); i < chunkBin.pos.length; i += 3) p.fromArray(chunkBin.pos, i).applyMatrix4(cross).toArray(chunkBin.pos, i);
    }
  });
  const earth = piece((wood, plain) => {
    mound(plain, 0.46, 0.82, 0.19, EARTH);
    if (!rich) return;
    // A saddlebag corner and coins that the earth did not quite cover.
    plain.box([-0.2, 0.22, 0.18], [0.3, 0.14, 0.24], LEATHER, { ry: 0.5, rz: 0.3 });
    plain.box([-0.17, 0.3, 0.24], [0.06, 0.03, 0.05], COIN, { ry: 0.5 });
    for (const [x, z] of [[0.12, 0.36], [0.2, 0.24], [0.05, 0.5]]) coin(plain, x, 0.24, z, 0.05);
  });
  // The name, burnt into the face of the board.
  const half = BOARD.w / 2 - 0.02, high = BOARD.h / 2 - 0.01, tilt = -crook * 0.4, c = Math.cos(tilt), s = Math.sin(tilt);
  const corners = [[-half, -high, 0, 0], [half, -high, 1, 0], [half, high, 1, 1], [-half, high, 0, 1]];
  const face = { pos: [], col: [], uv: [] };
  for (const i of [0, 1, 2, 0, 2, 3]) {
    const [x, y, u, v] = corners[i];
    face.pos.push(...V(x * c - y * s, BOARD.y + x * s + y * c, 0.1).applyMatrix4(cross).toArray());
    face.col.push(1, 1, 1);
    face.uv.push(cell.u + u * cell.w, cell.v + v * cell.h);
  }
  const letters = { chunks: { letters: chunk(face) }, pose: null };
  return [earth, planks, letters];
}

/** Planks with names burnt into them, one atlas cell per grave. */
function nameAtlas(phone) {
  const canvas = Object.assign(document.createElement('canvas'), { width: NAME.size, height: NAME.size });
  const g = canvas.getContext('2d');
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = phone ? 2 : 8;
  const cols = NAME.size / NAME.w, rows = NAME.size / NAME.h, taken = new Array(cols * rows).fill(null);

  function paint(slot) {
    const name = taken[slot];
    if (name === null) return;
    const x = (slot % cols) * NAME.w, y = Math.floor(slot / cols) * NAME.h;
    g.save();
    g.beginPath();
    g.rect(x, y, NAME.w, NAME.h);
    g.clip();
    g.fillStyle = '#a2957f';
    g.fillRect(x, y, NAME.w, NAME.h);
    for (let i = 0; i < 40; i++) {
      g.fillStyle = `rgba(48,38,28,${0.12 + Math.random() * 0.25})`;
      g.fillRect(x + Math.random() * NAME.w - 40, y + Math.random() * NAME.h, 30 + Math.random() * 120, 1 + Math.random() * 2);
    }
    g.font = `50px ${FONT}, serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineJoin = 'round';
    // Scorched round each letter, black in the middle.
    for (const [style, width] of [['rgba(70,38,16,0.45)', 8], ['#140d08', 2.5]]) {
      g.strokeStyle = style;
      g.lineWidth = width;
      g.strokeText(name, x + NAME.w / 2, y + NAME.h * 0.53, NAME.w - 16);
    }
    g.fillStyle = '#140d08';
    g.fillText(name, x + NAME.w / 2, y + NAME.h * 0.53, NAME.w - 16);
    g.restore();
    texture.needsUpdate = true;
  }

  return {
    texture,
    /** Takes a free cell (or reuses the last one when the graveyard is absurdly full). */
    claim(text) {
      let slot = taken.indexOf(null);
      if (slot < 0) slot = taken.length - 1;
      const name = (taken[slot] = [...String(text ?? '')].slice(0, NAME.length).join(''));
      paint(slot);
      document.fonts.load(`50px ${FONT}`, name).then(() => taken[slot] === name && paint(slot));
      return { slot, u: (slot % cols) / cols, v: 1 - (Math.floor(slot / cols) + 1) / rows, w: 1 / cols, h: 1 / rows };
    },
    free(slot) { taken[slot] = null; },
  };
}

// ---------- what lies on the ground ----------

/** Turns a weapon onto its side: guns point along +x with the grip towards the camera, blades likewise. */
function layFlat(type) {
  const gun = ['revolver', 'pistols', 'sawnoff', 'musket'].includes(type);
  const m = new THREE.Matrix4();
  return gun ? m.makeBasis(V(0, -1, 0), V(0, 0, -1), V(1, 0, 0)) : m.makeBasis(V(0, -1, 0), V(1, 0, 0), V(0, 0, 1));
}

/** Loot models are centred on their footprint and sit on y = 0. */
function weaponLoot(item) {
  const weapon = buildWeapon(item);
  const lay = layFlat(item.type).premultiply(new THREE.Matrix4().makeScale(DROP.scale, DROP.scale, DROP.scale));
  const body = weapon.geometry.applyMatrix4(lay);
  body.computeBoundingBox();
  const { min, max } = body.boundingBox;
  const centre = [-(min.x + max.x) / 2, -min.y, -(min.z + max.z) / 2];
  body.translate(...centre);
  const out = { body: { pos: body.attributes.position.array, col: body.attributes.color.array.map((v) => v * DROP.gain), uv: null }, glow: null, size: [max.x - min.x, max.y - min.y, max.z - min.z] };
  if (weapon.glow && item.el) {
    const glow = weapon.glow.applyMatrix4(lay).translate(...centre);
    const color = ELEMENTS[item.el].edge.clone().multiplyScalar(1.6), col = new Float32Array(glow.attributes.color.array.length);
    for (let i = 0; i < col.length; i += 3) color.toArray(col, i);
    // Raised a hair, so inlays on the upper flat are not lost in it.
    glow.translate(0, 0.006, 0);
    out.glow = { pos: glow.attributes.position.array, col, uv: null };
  }
  body.dispose();
  weapon.glow?.dispose();
  return out;
}

function coinLoot(n) {
  const plain = new Bin();
  // The purse: a slumped leather sack, tied at the neck, mouth to the spill.
  const at = (x, y, rx, rz) => ring(x, y, -0.05, rx, rz, 7, 0.1);
  const low = at(-0.2, 0, 0.13, 0.12), belly = at(-0.2, 0.09, 0.17, 0.15), neck = at(-0.08, 0.17, 0.05, 0.055);
  low.forEach((p, i) => {
    const j = (i + 1) % low.length;
    plain.poly([p, belly[i], belly[j], low[j]], LEATHER);
  });
  plain.loft(belly, neck, LEATHER, 1.2);
  plain.loft(neck, at(-0.01, 0.2, 0.085, 0.09), LEATHER_DARK);
  plain.cord([[-0.08, 0.19, -0.11], [-0.07, 0.21, 0], [-0.02, 0.05, 0.07]], 0.028, ROPE);
  const count = Math.max(3, Math.min(DROP.coins, Math.round(n)));
  for (let i = 0; i < count; i++) {
    const a = rand(-1.2, 1.2), r = rand(0.05, 0.34);
    coin(plain, 0.04 + Math.cos(a) * r, i % 4 === 3 ? 0.022 : 0, -0.03 + Math.sin(a) * r * 0.8, 0.06);
  }
  return { body: chunk(plain), glow: null, size: [0.8, 0.2, 0.6] };
}

/** Atlas for what lies under a drop: cell 0 is the soft dark patch, the others are pale outlines. */
function decalAtlas() {
  const canvas = Object.assign(document.createElement('canvas'), { width: DECAL.size, height: DECAL.size });
  const g = canvas.getContext('2d');
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const cols = DECAL.size / DECAL.w, rows = DECAL.size / DECAL.h, used = new Set([0]);
  const corner = (slot) => [(slot % cols) * DECAL.w, Math.floor(slot / cols) * DECAL.h];
  const uv = (slot) => ({ u: (slot % cols) / cols, v: 1 - (Math.floor(slot / cols) + 1) / rows, w: 1 / cols, h: 1 / rows });

  g.save();
  g.scale(DECAL.w / 2, DECAL.h / 2);
  const soft = g.createRadialGradient(1, 1, 0, 1, 1, 1);
  soft.addColorStop(0, 'rgba(0,0,0,0.6)');
  soft.addColorStop(0.55, 'rgba(0,0,0,0.45)');
  soft.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = soft;
  g.fillRect(0, 0, 2, 2);
  g.restore();

  /** Draws the outline of a flat lying model; returns its cell and the size in metres the whole cell covers. */
  function outline({ body, size }) {
    let slot = 1;
    while (used.has(slot)) slot++;
    if (slot >= cols * rows) return null;
    used.add(slot);
    const [x, y] = corner(slot), k = Math.min((DECAL.w - DECAL.margin * 2) / size[0], (DECAL.h - DECAL.margin * 2) / size[2]);
    const path = new Path2D(), p = body.pos;
    for (let i = 0; i < p.length; i += 9) {
      const q = [0, 3, 6].map((o) => [x + DECAL.w / 2 + p[i + o] * k, y + DECAL.h / 2 + p[i + o + 2] * k]);
      if ((q[1][0] - q[0][0]) * (q[2][1] - q[0][1]) < (q[1][1] - q[0][1]) * (q[2][0] - q[0][0])) q.reverse();
      path.moveTo(...q[0]);
      path.lineTo(...q[1]);
      path.lineTo(...q[2]);
      path.closePath();
    }
    g.save();
    g.beginPath();
    g.rect(x, y, DECAL.w, DECAL.h);
    g.clip();
    g.clearRect(x, y, DECAL.w, DECAL.h);
    g.strokeStyle = g.fillStyle = RIM.pale;
    g.lineJoin = 'round';
    g.lineWidth = RIM.width;
    g.stroke(path);
    g.globalCompositeOperation = 'destination-out';
    g.fillStyle = g.strokeStyle = '#000';
    g.lineWidth = 0.8;
    g.stroke(path);
    g.fill(path);
    g.restore();
    texture.needsUpdate = true;
    return { slot, w: DECAL.w / k, d: DECAL.h / k };
  }

  return { texture, uv, outline, free: (slot) => used.delete(slot) };
}

/** A level quad on a drop's ground frame, textured from one atlas cell. */
function quad(w, d, y, cell) {
  const pos = [], uv = [], col = new Float32Array(18).fill(1);
  for (const [x, z] of [[0, 0], [0, 1], [1, 1], [0, 0], [1, 1], [1, 0]]) {
    pos.push((x - 0.5) * w, y, (z - 0.5) * d);
    uv.push(cell.u + x * cell.w, cell.v + (1 - z) * cell.h);
  }
  return { pos: new Float32Array(pos), col, uv: new Float32Array(uv) };
}

/** The thread of light over a rare find: a wide faint strip and a thin core, both fading upward. */
function thread(color) {
  const pos = [], col = [];
  const none = new THREE.Color(0), across = V(1, 0, 0);
  for (const [width, k] of [[THREAD.halo, 0.12], [THREAD.core, 0.6]]) {
    const low = color.clone().multiplyScalar(k), mid = low.clone().multiplyScalar(0.45);
    const levels = [[0.02, low], [THREAD.height * 0.35, mid], [THREAD.height, none]];
    for (let i = 1; i < levels.length; i++) {
      const corner = ([y, c], s) => [V(0, y, 0).addScaledVector(across, (s * width) / 2), [c.r, c.g, c.b]];
      const a = corner(levels[i - 1], -1), b = corner(levels[i - 1], 1), c = corner(levels[i], 1), d = corner(levels[i], -1);
      for (const [p, rgb] of [a, b, c, a, c, d]) {
        pos.push(p.x, p.y, p.z);
        col.push(...rgb);
      }
    }
  }
  return { pos: new Float32Array(pos), col: new Float32Array(col), uv: null };
}

// ---------- the engine's side ----------

/** Everything one can open, pick up or mourn. ground(x, z) is the drawn height, fx is createFx's result, scene the THREE.Scene. */
export function createThings({ scene, ground, planks, fx, phone }) {
  const names = nameAtlas(phone), decals = decalAtlas();
  const additive = { vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, side: THREE.DoubleSide };
  const materials = {
    wood: noir({ map: planks }),
    plain: noir(),
    letters: noir({ map: names.texture }),
    glow: new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }),
    decal: new THREE.MeshBasicMaterial({ map: decals.texture, vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
    thread: new THREE.MeshBasicMaterial(additive),
  };
  const SOLID = ['wood', 'plain', 'letters'];
  // Low faceted heaps shadow themselves in stripes unless only their far side is written to the shadow map.
  materials.plain.shadowSide = THREE.BackSide;
  const root = new THREE.Group();
  root.name = 'things';
  scene.add(root);

  const stashes = new Map(), graves = new Map(), drops = new Map();
  const tiles = new Map(), moving = new Set(), loose = { meshes: {}, dirty: false };
  let serial = 0, clock = 0;

  function mesh(geometry, kind) {
    const m = new THREE.Mesh(geometry, materials[kind]);
    m.matrixAutoUpdate = false;
    m.castShadow = m.receiveShadow = SOLID.includes(kind);
    if (kind === 'decal') m.renderOrder = 1;
    root.add(m);
    return m;
  }
  function discard(m) {
    root.remove(m);
    m.geometry.dispose();
  }

  /** Stands a thing on the ground, leaning with the slope. */
  function footing(x, z, yaw, lift = 0) {
    const e = 0.5, normal = V(ground(x - e, z) - ground(x + e, z), 2 * e, ground(x, z - e) - ground(x, z + e)).normalize();
    const q = new THREE.Quaternion().setFromUnitVectors(UP, normal).multiply(new THREE.Quaternion().setFromAxisAngle(UP, yaw));
    return new THREE.Matrix4().compose(V(x, ground(x, z) + lift, z), q, V(1, 1, 1));
  }

  // ----- standing models (stashes and graves), merged per tile -----

  function tileOf(thing) {
    const key = `${Math.floor(thing.x / TILE)},${Math.floor(thing.z / TILE)}`;
    if (!tiles.has(key)) tiles.set(key, { things: new Set(), meshes: {}, dirty: false });
    return tiles.get(key);
  }

  function settle(thing) {
    const tile = tileOf(thing);
    tile.things.add(thing);
    tile.dirty = true;
  }

  function unsettle(thing) {
    still(thing);
    const tile = tileOf(thing);
    tile.things.delete(thing);
    tile.dirty = true;
  }

  const local = new THREE.Matrix4();
  const placed = (thing, piece, k) => {
    const m = thing.matrix.clone();
    return piece.pose ? m.multiply(piece.pose(k, local)) : m;
  };

  function rebuild(batch, lists) {
    for (const m of Object.values(batch.meshes)) discard(m);
    batch.meshes = {};
    for (const [kind, list] of Object.entries(lists)) if (list.length) batch.meshes[kind] = mesh(merge(list), kind);
    batch.dirty = false;
  }

  function rebuildTile(tile) {
    const lists = { wood: [], plain: [], letters: [] };
    for (const thing of tile.things) {
      for (const p of thing.pieces) {
        if (thing.movers?.has(p)) continue;
        const m = placed(thing, p, thing.open);
        for (const [kind, c] of Object.entries(p.chunks)) lists[kind].push([c, m]);
      }
    }
    rebuild(tile, lists);
  }

  /** Takes the pieces that move out of the merge for as long as they move. */
  function animate(thing, pieces, time, pose, done) {
    still(thing);
    thing.movers = new Map(pieces.map((p) => [p, Object.entries(p.chunks).map(([kind, c]) => mesh(merge([[c, new THREE.Matrix4()]]), kind))]));
    thing.anim = { t: 0, time, pose, done };
    pose(0);
    moving.add(thing);
    tileOf(thing).dirty = true;
  }

  function still(thing) {
    if (!thing.movers) return;
    for (const list of thing.movers.values()) list.forEach(discard);
    thing.movers = null;
    moving.delete(thing);
    tileOf(thing).dirty = true;
  }

  function place(thing, p, matrix) {
    for (const m of thing.movers.get(p)) {
      m.matrix.copy(matrix);
      m.matrixWorldNeedsUpdate = true;
    }
  }

  // ----- stashes -----

  function clearStashes() {
    for (const s of stashes.values()) unsettle(s);
    stashes.clear();
  }

  function drawStashes(list) {
    clearStashes();
    for (const { id, x, z, look, face = 0, rank = 1 } of list) {
      seed(`${id} ${look}`);
      const model = STASH[look](rank);
      const matrix = footing(x, z, face);
      const thing = { id, x, z, look, pieces: model.pieces, dust: model.dust, matrix, glint: V(...model.glint).applyMatrix4(matrix), strength: 1, open: 0, next: rand(0, GLINT.every + GLINT.spread) };
      stashes.set(id, thing);
      settle(thing);
    }
  }

  function openStash(id, { now = false } = {}) {
    const s = stashes.get(id);
    if (!s || s.open) return;
    s.open = 1;
    tileOf(s).dirty = true;
    if (now) return;
    const movers = s.pieces.filter((p) => p.pose);
    animate(s, movers, OPEN_TIME[s.look], (k) => movers.forEach((p) => place(s, p, placed(s, p, k))));
    fx.chips({ x: s.x, y: ground(s.x, s.z) + 0.3, z: s.z, dx: 0, dz: 0.4, kind: s.dust });
  }

  function closeStash(id) {
    const s = stashes.get(id);
    if (!s) return;
    still(s);
    s.open = 0;
    tileOf(s).dirty = true;
  }

  // ----- graves -----

  function removeGrave(g) {
    unsettle(g);
    names.free(g.slot);
    graves.delete(g.id);
  }

  function grave({ id, x, z, name, own = false, rich = false }) {
    if (graves.has(id)) removeGrave(graves.get(id));
    seed(`grave ${id}`);
    const cell = names.claim(name);
    const matrix = footing(x, z, rand(-0.12, 0.12));
    const g = { id, x, z, matrix, slot: cell.slot, pieces: graveModel({ own, rich }, cell), open: 0, glint: rich ? V(-0.17, 0.36, 0.3).applyMatrix4(matrix) : null, strength: 0.6, next: rand(0, GLINT.every + GLINT.spread) };
    graves.set(id, g);
    settle(g);
  }

  function dropGrave(id) {
    const g = graves.get(id);
    if (!g || g.movers) return;
    g.glint = null;
    const down = new THREE.Matrix4();
    animate(g, g.pieces, SINK.time, (k) => {
      down.makeTranslation(0, -SINK.depth * k * k, 0).multiply(g.matrix);
      g.pieces.forEach((p) => place(g, p, down));
    }, () => removeGrave(g));
    fx.chips({ x: g.x, y: ground(g.x, g.z) + 0.15, z: g.z, dx: 0, dz: 0.3, kind: 'dirt' });
  }

  // ----- drops -----

  const flying = (d) => d.meshes !== null;

  /** A drop's own meshes, for while it is in the air. */
  function lift(d) {
    d.meshes = [mesh(merge([[d.loot.body, new THREE.Matrix4()]]), 'plain')];
    if (d.loot.glow) d.meshes.push(mesh(merge([[d.loot.glow, new THREE.Matrix4()]]), 'glow'));
  }

  function moveDrop(d, position, yaw, size = 1) {
    const q = new THREE.Quaternion().setFromAxisAngle(UP, yaw);
    for (const m of d.meshes) {
      m.matrix.compose(position, q, V(size, size, size));
      m.matrixWorldNeedsUpdate = true;
    }
  }

  function land(d) {
    d.meshes?.forEach(discard);
    d.meshes = null;
    moving.delete(d);
    loose.dirty = true;
    if (d.el) d.light = fx.glow({ x: d.x, y: ground(d.x, d.z), z: d.z, element: d.el });
  }

  function spawn(id, x, z, loot, { el = null, rank = 1, rim = false, from, yaw }) {
    if (drops.has(id)) remove(drops.get(id));
    const d = { id, x, z, loot, el, yaw, matrix: footing(x, z, yaw, DROP.lift), meshes: null, light: null, under: [], slot: null, anim: null };
    const [w, h, depth] = loot.size;
    d.under.push(['decal', quad(w + 0.45, depth + 0.45, -0.004, decals.uv(0))]);
    const edge = rim && decals.outline(loot);
    if (edge) {
      d.slot = edge.slot;
      d.under.push(['decal', quad(edge.w, edge.d, h * 0.45, decals.uv(edge.slot))]);
    }
    if (rank >= 3) d.thread = thread(el ? ELEMENTS[el].edge.clone().multiplyScalar(0.9) : new THREE.Color(0.55, 0.6, 0.68));
    drops.set(id, d);
    if (!from) {
      land(d);
      return;
    }
    lift(d);
    const startY = ground(from.x, from.z) + 0.6, endY = ground(x, z) + DROP.lift, p = V();
    let landed = false;
    d.anim = {
      t: 0,
      time: DROP.flight + DROP.bounce,
      pose(k) {
        const t = k * this.time, air = Math.min(1, t / DROP.flight), hop = clamp01((t - DROP.flight) / DROP.bounce);
        p.set(from.x + (x - from.x) * air, startY + (endY - startY) * air + DROP.arc * 4 * air * (1 - air) + DROP.hop * 4 * hop * (1 - hop), from.z + (z - from.z) * air);
        moveDrop(d, p, yaw + (1 - ease(air)) * Math.PI * 2 * DROP.spins);
        if (air === 1 && !landed) {
          landed = true;
          fx.chips({ x, y: endY, z, dx: (x - from.x) * 0.2, dz: (z - from.z) * 0.2, kind: 'dirt' });
        }
      },
      done: () => land(d),
    };
    d.anim.pose(0);
    moving.add(d);
  }

  function remove(d) {
    d.meshes?.forEach(discard);
    d.meshes = null;
    d.light?.dispose();
    if (d.slot !== null) decals.free(d.slot);
    moving.delete(d);
    drops.delete(d.id);
    loose.dirty = true;
  }

  /** Flat things lie nearly across the screen: turned further, a gun would show its grip to the north. */
  const restingYaw = (id) => {
    seed(`drop ${id}`);
    return rand(-DROP.turn, DROP.turn);
  };

  function drop({ id, x, z, item, from }) {
    spawn(id, x, z, weaponLoot(item), { el: item.el, rank: item.rank, rim: !item.el, from, yaw: restingYaw(id) });
  }

  // A bevel, recessed face and raised four-point star, shared by every gold drop.
  const minted = (() => {
    const edge = new Bin(), face = new Bin();
    const disk = (y, r) => ring(0, y, 0, r, r, 24);
    edge.skin(disk(.005, .205), disk(.045, .218), 0xa86016);
    face.skin(disk(.045, .218), disk(.072, .195), 0xffbc43);
    face.skin(disk(.072, .195), disk(.072, .157), 0xffe994, 1.25);
    face.skin(disk(.072, .157), disk(.06, .143), 0x984508);
    face.poly(disk(.06, .143), 0xe58912);
    const tips = ring(0, .064, 0, .137, .137, 8);
    for (let i = 1; i < 8; i += 2) tips[i].multiplyScalar(.39).setY(.064);
    for (let i = 0; i < 8; i++) {
      face.poly([tips[i], tips[(i + 1) % 8], V(0, .1, 0)], i % 2 ? 0xffcb50 : 0xfff3ab, 1.3);
    }
    return { body: chunk(edge), glow: chunk(face), size: [.44, .1, .44] };
  })();

  function gold({ id, x, z, from }) {
    spawn(id, x, z, minted, { from, yaw: restingYaw(id) });
  }

  function coins({ x, z, n, from }) {
    const id = `coins:${++serial}`;
    const yaw = restingYaw(id);
    spawn(id, x, z, coinLoot(n), { from, yaw });
    return id;
  }

  function take(id) {
    const d = drops.get(id);
    if (!d) return;
    if (!flying(d)) lift(d);
    // Out of the books at once, so the same id may be dropped again while this one is still in the air.
    const ghost = { meshes: d.meshes, anim: null };
    d.meshes = null;
    remove(d);
    const start = V(d.x, ground(d.x, d.z) + DROP.lift, d.z), p = V();
    ghost.anim = {
      t: 0,
      time: TAKE.time,
      pose: (k) => moveDrop(ghost, p.copy(start).setY(start.y + TAKE.rise * ease(k)), d.yaw, 1 - k * k),
      done: () => ghost.meshes.forEach(discard),
    };
    ghost.anim.pose(0);
    moving.add(ghost);
  }

  function rebuildLoose() {
    const lists = { plain: [], glow: [], decal: [], thread: [] };
    for (const d of drops.values()) {
      if (flying(d)) continue;
      lists.plain.push([d.loot.body, d.matrix]);
      if (d.loot.glow) lists.glow.push([d.loot.glow, d.matrix]);
      for (const [kind, c] of d.under) lists[kind].push([c, d.matrix]);
      if (d.thread) lists.thread.push([d.thread, new THREE.Matrix4().makeTranslation(d.x, ground(d.x, d.z), d.z)]);
    }
    rebuild(loose, lists);
  }

  // One additive draw for nearby gold, including the arc before landing.
  const halos = (() => {
    const N = 96, data = new Uint8Array(N * N * 4).fill(255), stops = [[0, .62], [.21, .46], [.39, .21], [.7, .045], [1, 0], [2, 0]];
    for (let i = 0; i < N * N; i++) {
      const d = Math.hypot(i % N + .5 - N / 2, Math.floor(i / N) + .5 - N / 2) / (N / 2), k = stops.findIndex(([r]) => r > d), [r0, a0] = stops[k - 1], [r1, a1] = stops[k];
      data[i * 4 + 3] = 255 * (a0 + (a1 - a0) * (d - r0) / (r1 - r0));
    }
    const map = new THREE.DataTexture(data, N, N);
    map.magFilter = map.minFilter = THREE.LinearFilter;
    map.needsUpdate = true;
    const material = new THREE.MeshBasicMaterial({
      map, transparent: true, depthWrite: false,
      blending: THREE.AdditiveBlending, toneMapped: false,
    });
    const plane = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    const m = new THREE.InstancedMesh(plane, material, phone ? 48 : 96);
    m.count = 0;
    m.frustumCulled = false;
    m.setColorAt(0, new THREE.Color());
    root.add(m);
    return m;
  })();
  const goldLight = new THREE.Color(1, .39, .046), atGold = V();

  function shine(night, focus) {
    halos.count = 0;
    for (const d of drops.values()) {
      if (d.loot !== minted || Math.hypot(d.x - focus.x, d.z - focus.z) > 24) continue;
      const phase = clock * 3.4 + d.x * 7 + d.z * 11;
      const pulse = .5 + .5 * Math.sin(phase);
      const size = 1.28 + .24 * pulse + .28 * night;
      const matrix = flying(d) ? d.meshes[0].matrix : d.matrix;
      atGold.setFromMatrixPosition(matrix);
      spark.position.copy(atGold).addScaledVector(TO_CAMERA, .11);
      spark.scale.set(size, size, size);
      spark.updateMatrix();
      halos.setMatrixAt(halos.count, spark.matrix);
      halos.setColorAt(halos.count, tinted.copy(goldLight).multiplyScalar(.64 + .3 * pulse + .22 * night));
      const flash = Math.max(0, Math.sin(phase * .73)) ** 24;
      if (flash > .04 && glints.count < GLINTS) {
        spark.position.copy(atGold).addScaledVector(TO_CAMERA, .16);
        spark.position.x += .095;
        spark.scale.setScalar(.6 * flash);
        spark.updateMatrix();
        glints.setMatrixAt(glints.count, spark.matrix);
        glints.setColorAt(glints.count++, tinted.setRGB(1.6, 1.12, .48).multiplyScalar(flash));
      }
      if (++halos.count === halos.instanceMatrix.count) break;
    }
    if (halos.count) halos.instanceMatrix.needsUpdate = halos.instanceColor.needsUpdate = true;
  }

  // ----- glints -----

  const GLINTS = 8;
  const glints = (() => {
    // A four pointed star, turned to the camera.
    const pos = [], col = [], right = V(1, 0, 0), up = V().crossVectors(TO_CAMERA, right).normalize();
    for (const [a, b, long] of [[right, up, 0.5], [up, right, 0.34]]) {
      for (const s of [-1, 1]) {
        for (const t of [-1, 1]) {
          for (const [p, shade] of [[V(), 1], [a.clone().multiplyScalar(s * long), 0], [b.clone().multiplyScalar(t * 0.07), 0.25]]) {
            pos.push(p.x, p.y, p.z);
            col.push(shade, shade, shade);
          }
        }
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    const m = new THREE.InstancedMesh(geometry, new THREE.MeshBasicMaterial(additive), GLINTS);
    m.setColorAt(0, new THREE.Color());
    m.frustumCulled = false;
    m.count = 0;
    root.add(m);
    return m;
  })();
  const cold = new THREE.Color(0.62, 0.74, 0.92), tinted = new THREE.Color(), spark = new THREE.Object3D();

  function glint(thing, night, focus) {
    if (!thing.glint || thing.open || Math.hypot(thing.x - focus.x, thing.z - focus.z) > GLINT.reach) return;
    const t = (clock - thing.next) / GLINT.time;
    if (t > 1) thing.next = clock + GLINT.every + Math.random() * GLINT.spread - GLINT.time;
    if (t < 0 || t > 1 || glints.count >= GLINTS) return;
    const k = Math.sin(t * Math.PI);
    spark.position.copy(thing.glint).addScaledVector(TO_CAMERA, 0.06);
    spark.scale.setScalar(GLINT.size * (0.4 + 0.6 * k));
    spark.updateMatrix();
    glints.setMatrixAt(glints.count, spark.matrix);
    glints.setColorAt(glints.count, tinted.copy(cold).multiplyScalar(k * thing.strength * (GLINT.day + (GLINT.night - GLINT.day) * night)));
    glints.count++;
  }

  // ----- every frame -----

  function update(dt, time, night, focus) {
    clock = time;
    for (const thing of moving) {
      const a = thing.anim;
      a.t += dt;
      const k = Math.min(1, a.t / a.time);
      a.pose(k);
      if (k < 1) continue;
      moving.delete(thing);
      still(thing);
      a.done?.();
    }
    for (const tile of tiles.values()) if (tile.dirty) rebuildTile(tile);
    if (loose.dirty) rebuildLoose();

    materials.decal.color.setScalar(1 - (1 - RIM.night) * night);
    materials.thread.opacity = THREAD.day + (THREAD.night - THREAD.day) * night;
    glints.count = 0;
    shine(night, focus);
    for (const s of stashes.values()) glint(s, night, focus);
    for (const g of graves.values()) glint(g, night, focus);
    glints.instanceMatrix.needsUpdate = glints.instanceColor.needsUpdate = true;
  }

  function dispose() {
    for (const d of [...drops.values()]) remove(d);
    root.traverse((o) => o.geometry?.dispose());
    scene.remove(root);
    halos.material.map.dispose();
    halos.material.dispose();
    halos.dispose();
    glints.material.dispose();
    glints.dispose();
    for (const m of Object.values(materials)) m.dispose();
    names.texture.dispose();
    decals.texture.dispose();
  }

  return { stashes: drawStashes, openStash, closeStash, drop, take, coins, gold, grave, dropGrave, update, dispose };
}
