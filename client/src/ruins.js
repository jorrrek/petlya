// What stands abandoned about the county, and the wagon of the wandering merchant. Shapes come from shared/ruins.js; here they get boards, soot and stones.
import * as THREE from 'three';
import { OUT_RUINS } from '../../shared/outskirts.js';
import { RUINS } from '../../shared/ruins.js';
import { noir } from './look.js';
import { Bin, V, at, barrel, chance, crate, into, onGround, plain, rand, slope, wall, wood } from './town.js';

const SOOT = 0x4a423b, GREY = 0x8d8378, PALE = 0xb3a898, STONE = 0x67635d, DARK = 0x3b3835, VOID = 0x0c0a09, CANVAS = 0x7b7263, IRON = 0x2c2b2b, RUST = 0x54443a, DIRT = 0x40372e, BONE = 0xb4ab97;
const CELL = 96; // metres in one mesh

/** Broken upright boards along a box of the shape: tall at one end, eaten away towards the other. */
function boards({ x, z, w, d, h }, { hex = SOOT, missing = 0.14, bite = 0.45 } = {}) {
  const long = w > d, a = (long ? w : d) / 2, k = rand(0.5, 3), jag = Array.from({ length: 12 }, () => rand(0.5, 1)), top = (t) => h * (1 - bite * Math.abs(Math.sin(k + t * 3.4)) * jag[Math.floor(t * 11.9)]);
  // Boards on both sides: a ruin is seen from within as often as from without.
  const look = { hex, missing, ragged: 0.12 }, back = (t) => top(1 - t);
  if (long) { wall(x - a, z + 0.08, x + a, z + 0.08, top, look); wall(x + a, z - 0.08, x - a, z - 0.08, back, look); } else { wall(x - 0.08, z - a, x - 0.08, z + a, top, look); wall(x + 0.08, z + a, x + 0.08, z - a, back, look); }
  for (const s of [-1, 1]) { const px = x + (long ? s * a : 0), pz = z + (long ? 0 : s * a), y = h * rand(0.75, 1.12); wood.beam(V(px, -0.2, pz), V(px + rand(-0.1, 0.1), y, pz + rand(-0.1, 0.1)), 0.2, DARK); }
}
const all = (kind, opts) => RUINS[kind].boxes.forEach((b) => boards(b, opts));
/** Fallen rafters and rubbish over a floor. */
function wreck(w, d, n, hex = SOOT) {
  for (let i = 0; i < n; i++) {
    const x = rand(-w, w) * 0.4, z = rand(-d, d) * 0.4, a = rand(0, 6.3), l = rand(0.9, 2.2), up = chance(0.35) ? rand(0.5, 1.8) : 0.12;
    wood.beam(V(x - Math.cos(a) * l, 0.08, z - Math.sin(a) * l), V(x + Math.cos(a) * l, up, z + Math.sin(a) * l), rand(0.12, 0.2), hex);
  }
  for (let i = 0; i < n * 2; i++) plain.box(rand(-w, w) * 0.45, 0.06, rand(-d, d) * 0.45, rand(0.2, 0.6), 0.14, rand(0.2, 0.6), chance(0.5) ? DARK : DIRT);
}
function stones(x, z, w, d, h, top = 0.6) {
  const rows = Math.ceil(h / 0.55);
  for (let i = 0; i < rows; i++) { const k = 1 - (1 - top) * (i / rows); plain.box(x + rand(-0.04, 0.04), 0.27 + i * 0.55, z + rand(-0.04, 0.04), w * k, 0.56, d * k, STONE); }
}
function wheel(x, y, z, r, lean = 0) {
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * 6.283, b = ((i + 1) / 10) * 6.283, p = (t, k) => V(x + Math.sin(lean) * Math.sin(t) * r * k, y + Math.sin(t) * r * k * Math.cos(lean), z + Math.cos(t) * r * k);
    wood.beam(p(a, 1), p(b, 1), 0.1, DARK);
    if (i % 2) wood.beam(p(a, 0), p(a, 1), 0.06, GREY);
  }
}
/** whole: it still travels. wheels: false when they are made apart, to turn. */
export function wagon(whole = false, wheels = true) {
  const hex = whole ? GREY : SOOT, tilt = whole ? 0 : rand(-0.12, 0.12);
  at({ rz: tilt }, () => {
    wood.box(0, 0.85, 0, 1.6, 0.14, 3.9, hex);
    for (const s of [-1, 1]) wood.box(s * 0.8, 1.15, 0, 0.09, 0.55, 3.9, hex);
    wood.box(0, 1.15, -1.95, 1.6, 0.55, 0.09, hex);
    // Hoops, and what is left of the canvas.
    for (const z of [-1.7, -0.6, 0.5, 1.6]) {
      if (!whole && chance(0.3)) continue;
      const arc = Array.from({ length: 6 }, (_, i) => { const a = (i / 5) * Math.PI; return V(Math.cos(a) * 0.86, 1.4 + Math.sin(a) * 1.05, z); });
      for (let i = 0; i < 5; i++) wood.beam(arc[i], arc[i + 1], 0.07, DARK);
    }
    for (let j = 0; j < 3; j++) for (let i = 0; i < 5; i++) {
      if (!whole && chance(0.55)) continue;
      const p = (n, z) => { const a = (n / 5) * Math.PI; return V(Math.cos(a) * 0.9, 1.42 + Math.sin(a) * 1.08, z); }, z0 = -1.7 + j * 1.1;
      plain.poly([p(i, z0), p(i, z0 + 1.1), p(i + 1, z0 + 1.1), p(i + 1, z0)], CANVAS);
    }
  });
  if (wheels) for (const x of [-0.95, 0.95]) for (const z of [-1.3, 1.3]) if (whole || chance(0.75)) wheel(x, 0.62, z, 0.62); else at({ x: x * 1.9, z: z * 1.2, rz: 1.45 }, () => wheel(0, 0.1, 0, 0.6));
  wood.beam(V(0, 0.75, 1.9), V(whole ? 0 : 0.6, whole ? 0.55 : 0.05, 3.5), 0.12, DARK);
}

const BUILD = {
  house() { const [chimney] = RUINS.house.boxes.slice(-1); RUINS.house.boxes.slice(0, -1).forEach((b) => boards(b)); stones(chimney.x, chimney.z, chimney.w, chimney.d, chimney.h); wreck(9, 7, 7); if (chance(0.6)) slope(V(-4.6, 2.4, -3.6), V(-4.6, 2.4, 0.4), V(-1.4, 3.7, -3.6), V(-1.4, 3.4, 0.4), { hex: SOOT, missing: 0.4, sag: 0.5 }); },
  hut() { all('hut', { hex: GREY, bite: 0.2 }); slope(V(-2.6, 2.1, -2.4), V(-2.6, 2.1, 2.4), V(0.1, 3.2, -2.4), V(0.1, 3, 2.4), { hex: GREY, missing: 0.22 }); if (chance(0.5)) slope(V(2.6, 2, 2.4), V(2.6, 1.8, -2.4), V(0.1, 3, 2.4), V(0.1, 3.2, -2.4), { hex: GREY, missing: 0.45 }); wreck(4, 4, 2, GREY); },
  barn() {
    all('barn', { hex: GREY, bite: 0.18, missing: 0.1 });
    for (const z of [-5.8, -2, 2, 5.8]) { wood.beam(V(-4, 3.2, z), V(0, 5.4 - rand(0, 0.5), z), 0.18, DARK); if (chance(0.7)) wood.beam(V(4, 3.2, z), V(0, 5.2, z), 0.18, DARK); }
    slope(V(-4.4, 3.1, -6.3), V(-4.4, 3.1, 6.3), V(-0.6, 5.2, -6.3), V(-0.6, 5, 6.3), { hex: GREY, missing: 0.42, sag: 0.4 });
    for (let i = 0; i < 3; i++) plain.drum(rand(-3, 3), 0, rand(-4, 4), 0.9, 0.5, 0.6, 7, 0x6a5b3c);
  },
  church() { all('church', { hex: PALE, bite: 0.4 }); wreck(7, 10, 6); wood.beam(V(0, 0, -4.4), V(0.2, 3.1, -4.6), 0.2, DARK); wood.beam(V(-0.9, 2.2, -4.5), V(1.1, 2.4, -4.5), 0.18, DARK); for (const z of [-2, 0.2, 2.4]) if (chance(0.8)) wood.box(rand(-1, 1), 0.45, z, 2.4, 0.12, 0.4, SOOT); },
  crypt() { plain.box(0, 1.1, 0, 3.6, 2.4, 4.6, STONE); plain.box(0, 2.45, 0, 4.1, 0.3, 5.1, 0x57534e); plain.box(0, 2.8, 0, 3, 0.4, 4, STONE); plain.box(0, 0.95, 2.32, 1.3, 1.9, 0.08, VOID); for (const s of [-1, 1]) plain.box(s * 0.85, 1.1, 2.4, 0.3, 2.3, 0.3, 0x78736b); wood.beam(V(-0.75, 0.4, 2.5), V(0.75, 1.6, 2.5), 0.16, DARK); },
  mine() {
    for (let i = 0; i < 9; i++) plain.drum(rand(-2, 2), -0.2, rand(-1.6, 0.3), rand(0.8, 1.5), rand(0.2, 0.6), rand(1.4, 3), 6, STONE);
    plain.box(0, 1.1, 0.4, 2.2, 2.2, 0.1, VOID);
    for (const s of [-1, 1]) wood.beam(V(s * 1.15, -0.1, 1.2), V(s * 1.05, 2.5, 1.1), 0.26, DARK);
    wood.beam(V(-1.6, 2.5, 1.1), V(1.6, 2.6, 1.1), 0.3, GREY);
    for (const s of [-0.4, 0.4]) wood.beam(V(s, 0.05, 1), V(s, 0.05, 5), 0.08, RUST);
    for (let i = 0; i < 6; i++) wood.box(0, 0.02, 1.2 + i * 0.7, 1.2, 0.07, 0.16, DARK);
  },
  chimney() { stones(0, 0, 1.5, 1.2, 4.8, 0.55); wreck(5, 5, 4); plain.box(0, 0.5, 0.62, 0.7, 0.8, 0.05, VOID); },
  tower() {
    const t = rand(-0.15, 0.15);
    for (const x of [-1.2, 1.2]) for (const z of [-1.2, 1.2]) wood.beam(V(x, -0.1, z), V(x * 0.8 + t, 4.9, z * 0.8), 0.2, DARK);
    for (const s of [-1, 1]) { wood.beam(V(-1.15, 0.6, s * 1.15), V(1, 3.4, s), 0.11, GREY); wood.beam(V(s * 1.15, 0.6, 1.15), V(s, 3.4, -1), 0.11, GREY); }
    wood.box(t, 3.8, 0, 2.7, 0.13, 2.7, GREY);
    for (const s of [-1, 1]) { wood.box(t, 4.4, s * 1.2, 2.5, 0.12, 0.1, GREY); wood.box(t + s * 1.2, 4.4, 0, 0.1, 0.12, 2.5, GREY); }
    slope(V(-1.6, 5, -1.6), V(-1.6, 5, 1.6), V(1.6, 5.5, -1.6), V(1.6, 5.5, 1.6), { hex: SOOT, missing: 0.3 });
    for (let i = 0; i < 9; i++) wood.box(0, 0.4 + i * 0.4, 1.22 - i * 0.03, 0.6, 0.07, 0.07, DARK);
  },
  windmill() {
    wood.drum(0, -0.1, 0, 1.25, 0.75, 6.4, 7, GREY);
    wood.drum(0, 6.3, 0, 0.95, 0, 1.2, 7, SOOT);
    plain.box(0, 1, 1.15, 0.9, 2, 0.1, VOID);
    wood.beam(V(0, 6.2, 0), V(0, 6.2, 1.5), 0.24, DARK);
    const a0 = rand(0, 1.5);
    for (let i = 0; i < 4; i++) {
      const a = a0 + (i * Math.PI) / 2, tip = (r, off) => V(Math.cos(a) * r - Math.sin(a) * off, 6.2 + Math.sin(a) * r + Math.cos(a) * off, 1.5), far = i === 2 ? 1.8 : 3.9;
      wood.beam(tip(0, 0), tip(far, 0), 0.13, DARK);
      for (let j = 1; j < far / 0.55; j++) if (!chance(0.25)) wood.beam(tip(j * 0.55, 0), tip(j * 0.55, 0.75), 0.07, GREY);
      if (chance(0.6)) plain.poly([tip(0.8, 0.05), tip(far * 0.7, 0.05), tip(far * 0.7, 0.7), tip(0.8, 0.7)], CANVAS);
    }
  },
  tent() {
    const h = 1.75, torn = chance(0.5);
    for (const z of [-1.4, 1.4]) wood.beam(V(0, 0, z), V(rand(-0.06, 0.06), h + 0.15, z), 0.08, DARK);
    plain.poly([V(-1.2, 0, -1.5), V(-1.2, 0, 1.5), V(0, h, 1.45), V(0, h, -1.45)], CANVAS);
    if (torn) { plain.poly([V(1.2, 0, 1.5), V(1.2, 0, 0.2), V(0, h, 0.1), V(0, h, 1.45)], CANVAS); plain.poly([V(1.3, 0.05, 0), V(1.4, 0.05, -1.5), V(0.4, 0.3, -1.4)], CANVAS); } else plain.poly([V(1.2, 0, 1.5), V(1.2, 0, -1.5), V(0, h, -1.45), V(0, h, 1.45)], CANVAS);
    plain.poly([V(-1.1, 0.02, -1.4), V(1.1, 0.02, -1.4), V(0, h - 0.05, -1.4)], VOID);
    wood.box(rand(-0.4, 0.4), 0.12, 0.6, 0.6, 0.2, 1.5, RUST);
  },
  wagon() { wagon(); if (chance(0.7)) barrel(1.8, rand(-1, 1)); if (chance(0.7)) crate(-1.8, 0, rand(-1.5, 1.5), rand(0.5, 0.8)); },
  well() { for (let i = 0; i < 9; i++) { const a = (i / 9) * 6.283; at({ x: Math.sin(a) * 0.72, z: Math.cos(a) * 0.72, ry: a }, () => plain.box(0, 0.4, 0, 0.55, 0.9, 0.3, STONE)); } plain.drum(0, 0, 0, 0.6, 0.6, 0.5, 9, VOID); for (const s of [-1, 1]) wood.beam(V(s * 0.85, 0, 0), V(s * 0.8, 2.1, 0), 0.13, DARK); wood.beam(V(-0.95, 2.05, 0), V(0.95, 2, 0), 0.14, DARK); if (chance(0.5)) plain.drum(0, 0.5, 0.2, 0.14, 0.2, 0.3, 6, BONE); },
};

export function buildRuins({ planks }) {
  const cells = new Map(), group = new THREE.Group();
  OUT_RUINS.forEach((r, i) => {
    const key = `${Math.floor(r.x / CELL)}:${Math.floor(r.z / CELL)}`;
    if (!cells.has(key)) cells.set(key, { wood: new Bin(true), plain: new Bin() });
    const c = cells.get(key);
    into(c.wood, c.plain, 311 + i * 17);
    onGround(r.x, r.z, { ry: r.rot ?? 0 }, () => BUILD[r.kind]());
  });
  const textured = noir({ map: planks }, { fade: true }), flat = noir({}, { fade: true });
  for (const c of cells.values()) for (const [bin, material] of [[c.wood, textured], [c.plain, flat]]) {
    if (!bin.pos.length) continue;
    const mesh = new THREE.Mesh(bin.geometry(), material);
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
  }
  return { group };
}

/** The merchant's own wagon round the origin, whole, with a table of goods beside it. */
export function buildWagon({ planks }) {
  const w = new Bin(true), p = new Bin(), group = new THREE.Group();
  into(w, p, 77);
  wagon(true);
  crate(1.7, 0, -1.3, 0.7);
  barrel(1.75, -0.3);
  wood.beam(V(0.9, 1.4, 1.9), V(1.5, 2.3, 2.2), 0.08, DARK);
  plain.box(1.5, 2.02, 2.2, 0.24, 0.06, 0.24, IRON);
  plain.drum(1.5, 2.3, 2.2, 0.2, 0, 0.16, 4, IRON);
  for (const [bin, material] of [[w, noir({ map: planks }, { fade: true })], [p, noir({}, { fade: true })]]) { const mesh = new THREE.Mesh(bin.geometry(), material); mesh.castShadow = mesh.receiveShadow = true; group.add(mesh); }
  const light = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.26, 0.2), new THREE.MeshBasicMaterial({ color: 0xffb060 }));
  light.position.set(1.5, 2.16, 2.2);
  group.add(light);
  return { group, lamp: { x: 1.5, y: 2.1, z: 2.2 } };
}

/** The guarded wagon, loaded, with shafts for a horse and wheels that turn: { group, roll(metres) }. */
export function buildCart({ planks }) {
  const w = new Bin(true), p = new Bin(), group = new THREE.Group(), textured = noir({ map: planks }, { fade: true }), flat = noir({}, { fade: true });
  const add = (bin, material, to) => { const mesh = new THREE.Mesh(bin.geometry(), material); mesh.castShadow = mesh.receiveShadow = true; to.add(mesh); return mesh; };
  into(w, p, 131);
  wagon(true, false);
  crate(-0.35, 0.92, -1.35, 0.62);
  crate(0.38, 0.92, -1.2, 0.5);
  crate(-0.2, 0.92, -0.3, 0.7);
  wood.box(0, 1.35, 1.72, 1.5, 0.1, 0.42, DARK); // the driver's bench
  for (const s of [-1, 1]) wood.beam(V(s * 0.5, 0.75, 1.9), V(s * 0.48, 1.15, 5), 0.09, DARK);
  wood.beam(V(-0.55, 0.78, 2.1), V(0.55, 0.78, 2.1), 0.1, DARK);
  add(w, textured, group);
  add(p, flat, group);
  const ring = new Bin(true), wheels = [];
  into(ring, new Bin(), 7);
  wheel(0, 0, 0, 0.62);
  const shape = add(ring, textured, group);
  for (const x of [-0.95, 0.95]) for (const z of [-1.3, 1.3]) {
    const one = wheels.length ? shape.clone() : shape;
    one.position.set(x, 0.62, z);
    group.add(one);
    wheels.push(one);
  }
  return { group, roll(way) { for (const one of wheels) one.rotation.x += way / 0.62; } };
}
