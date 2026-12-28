// Deterministic world: the server and every client build the same county from one seed.
// Units are metres. +x is east, +z is south (towards the camera).
import { CURSED_CLEAR, CURSED_SITES } from './cursed.js';
import { DRESSING, POIS } from './layout.js';
import { OUT_CLEAR, OUT_RUINS, OUT_SITES } from './outskirts.js';
import { ruinBoxes } from './ruins.js';
import { SOLID } from './traces.js';
import { YARD_SOLID, YARD_BOXES } from './yard.js';

export const SEED = 1871;
export const HALF = 320;
export const EDGE = 292; // nobody walks past this line

export const PLACES = {
  town: { x: 0, z: 185, r: 48, name: 'Последний Приют' },
  graveyard: { x: -165, z: 10, r: 52, name: 'Тихое поле' },
  gallows: { x: 125, z: -85, r: 44, name: 'Холм виселиц' },
  crossing: { x: 0, z: 40, r: 14, name: 'Перекрёсток' },
};
export const CURSED_Z = -205; // everything north of this line is the Cursed Lands

export const ROADS = [
  [[0, 185], [6, 120], [0, 40]],
  [[0, 40], [-60, 30], [-120, 18], [-165, 10]],
  [[0, 40], [45, -5], [88, -50], [125, -85]],
  [[0, 40], [-20, -60], [-8, -140], [10, -215], [0, -280]],
];

// ---------- random and noise ----------

export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash(ix, iz) {
  let h = Math.imul(ix, 374761393) + Math.imul(iz, 668265263) + Math.imul(SEED, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export function noise(x, z) {
  const ix = Math.floor(x), iz = Math.floor(z);
  const fx = x - ix, fz = z - iz;
  const u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz);
  const a = hash(ix, iz), b = hash(ix + 1, iz), c = hash(ix, iz + 1), d = hash(ix + 1, iz + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
export const smooth = (lo, hi, v) => {
  const t = clamp((v - lo) / (hi - lo), 0, 1);
  return t * t * (3 - 2 * t);
};

// ---------- terrain ----------

export function roadDistance(x, z) {
  let best = Infinity;
  for (const line of ROADS) {
    for (let i = 1; i < line.length; i++) {
      const [ax, az] = line[i - 1], [bx, bz] = line[i];
      const dx = bx - ax, dz = bz - az;
      const t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz), 0, 1);
      best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t));
    }
  }
  return best;
}

export function height(x, z) {
  let h = (noise(x / 74, z / 74) - 0.5) * 11 + (noise(x / 27 + 40, z / 27 - 13) - 0.5) * 3;
  h *= 0.35 + 0.65 * smooth(3, 22, roadDistance(x, z));

  const { town, graveyard, gallows } = PLACES;
  h *= smooth(town.r * 0.75, town.r * 1.5, Math.hypot(x - town.x, z - town.z));

  // The graveyard sits in a shallow wet bowl.
  const g = 1 - smooth(graveyard.r * 0.5, graveyard.r * 1.5, Math.hypot(x - graveyard.x, z - graveyard.z));
  h = h * (1 - g) - 2.2 * g;

  // The gallows hill has a flat top wide enough for the Hangman fight.
  const k = 1 - smooth(gallows.r * 0.8, gallows.r * 1.9, Math.hypot(x - gallows.x, z - gallows.z));
  h = h * (1 - k) + 9 * k;

  // Cliffs close the county off.
  const rim = Math.max(Math.abs(x), Math.abs(z));
  return h + smooth(EDGE - 14, HALF, rim) * 34;
}

// ---------- things that stand in the world ----------

export const TREES = ['CommonTree_Dead_1', 'CommonTree_Dead_3', 'CommonTree_Dead_5', 'Willow_Dead_2', 'Willow_Dead_4', 'BirchTree_Dead_2'];
export const ROCKS = ['Rock_1', 'Rock_3', 'Rock_4', 'Rock_6'];

// Buildings: centre, size (w along local x, d along local z) and facing. Used for walls and for drawing.
export const BUILDINGS = [
  { id: 'saloon', x: -19, z: 178, w: 13, d: 10, h: 7.2, rot: Math.PI / 2 },
  { id: 'smith', x: 19, z: 172, w: 10, d: 8, h: 4.6, rot: -Math.PI / 2 },
  { id: 'store', x: 19, z: 189, w: 11, d: 8, h: 5.4, rot: -Math.PI / 2 },
  { id: 'chapel', x: 0, z: 219, w: 9, d: 14, h: 7, rot: Math.PI },
  { id: 'shack1', x: -20, z: 198, w: 7, d: 6, h: 3.8, rot: Math.PI / 2 },
  { id: 'stable', x: 21, z: 207, w: 12, d: 8, h: 5, rot: -Math.PI / 2 },
  { id: 'shack2', x: -186, z: -18, w: 6, d: 6, h: 3.6, rot: 0.5 },
];

function scatter() {
  const r = rng(SEED), items = [];
  const free = (x, z, gap) => {
    if (roadDistance(x, z) < gap) return false;
    if (Math.hypot(x - PLACES.town.x, z - PLACES.town.z) < PLACES.town.r) return false;
    if (Math.hypot(x - PLACES.gallows.x, z - PLACES.gallows.z) < PLACES.gallows.r * 0.85) return false;
    return true;
  };
  const add = (kinds, count, gap, scale, radius, density) => {
    for (let n = 0, tries = 0; n < count && tries < count * 12; tries++) {
      const x = (r() * 2 - 1) * (EDGE + 8), z = (r() * 2 - 1) * (EDGE + 8);
      const roll = r(), kind = kinds[(r() * kinds.length) | 0], s = scale[0] + r() * (scale[1] - scale[0]), rot = r() * Math.PI * 2;
      if (!free(x, z, gap) || roll > density(x, z)) continue;
      items.push({ kind, x, z, s, rot, r: radius * s });
      n++;
    }
  };
  const grove = (x, z) => smooth(0.42, 0.72, noise(x / 38 + 9, z / 38 + 71)) * 0.95 + 0.05;
  add(TREES, 430, 5, [0.85, 1.5], 0.42, grove);
  add(ROCKS, 260, 4, [0.7, 2.6], 0.75, (x, z) => 0.25 + 0.75 * smooth(0.5, 0.8, noise(x / 30 - 5, z / 30 + 3)));
  return items;
}

/** The seed scatters blindly; where a place needs open ground, its trees and rocks are taken away. */
export const PROPS = scatter().filter((o) => ![...CURSED_CLEAR, ...OUT_CLEAR].some((c) => Math.hypot(o.x - c.x, o.z - c.z) < c.r));

export const GRAVES = (() => {
  const r = rng(SEED + 7), out = [], g = PLACES.graveyard;
  for (let row = -3; row <= 3; row++) {
    for (let col = -4; col <= 4; col++) {
      if (r() < 0.22) continue;
      const x = g.x + col * 5.2 + (r() - 0.5) * 1.4, z = g.z + row * 6.4 + (r() - 0.5) * 1.6;
      if (roadDistance(x, z) < 3) continue;
      out.push({ x, z, rot: (r() - 0.5) * 0.5, tilt: (r() - 0.5) * 0.35, kind: (r() * 3) | 0, r: 0.45 });
    }
  }
  return out;
})();

// ---------- collision ----------

const CELL = 10, cells = new Map();
const key = (x, z) => Math.floor(x / CELL) * 4096 + Math.floor(z / CELL);
for (const o of [...PROPS, ...GRAVES, ...DRESSING, ...SOLID, ...YARD_SOLID]) {
  if (!o.r) continue; // fires and rubbish do not block
  const k = key(o.x, o.z);
  if (!cells.has(k)) cells.set(k, []);
  cells.get(k).push(o);
}

// Fence panels use 30 cm colliders. Telegraph poles and gibbets stay solid.
const jumpable = new Set([...GRAVES, ...SOLID.filter(o => o.r === 0.3),
  ...PROPS.filter(o => ROCKS.includes(o.kind) && o.s <= 1)]);
const WALLS = [...BUILDINGS, ...YARD_BOXES, ...OUT_RUINS.flatMap(ruinBoxes)];
// Every wall is written into each block it may touch, so that a step looks at a few and not at all of them.
const BLOCK = 16, blocks = new Map(), blockKey = (x, z) => Math.floor(x / BLOCK) * 4096 + Math.floor(z / BLOCK), NONE = [];
for (const b of WALLS) {
  const r = Math.hypot(b.w, b.d) / 2 + 6;
  for (let i = Math.floor((b.x - r) / BLOCK); i <= Math.floor((b.x + r) / BLOCK); i++) for (let j = Math.floor((b.z - r) / BLOCK); j <= Math.floor((b.z + r) / BLOCK); j++) {
    const k = i * 4096 + j;
    if (!blocks.has(k)) blocks.set(k, []);
    blocks.get(k).push(b);
  }
}

/** Pushes a circle out of trees, rocks, graves, fences and walls. Writes into `p` and returns true if it touched something. */
export function collide(p, radius, jumping = false) {
  let hit = false;
  for (let ox = -1; ox <= 1; ox++) {
    for (let oz = -1; oz <= 1; oz++) {
      for (const o of cells.get(key(p.x + ox * CELL, p.z + oz * CELL)) ?? []) {
        if (jumping && jumpable.has(o)) continue;
        const dx = p.x - o.x, dz = p.z - o.z, min = radius + o.r, d2 = dx * dx + dz * dz;
        if (d2 >= min * min) continue;
        const d = Math.sqrt(d2) || 0.001;
        p.x = o.x + (dx / d) * min;
        p.z = o.z + (dz / d) * min;
        hit = true;
      }
    }
  }
  for (const b of radius > 6 ? WALLS : blocks.get(blockKey(p.x, p.z)) ?? NONE) {
    if (jumping && b.low) continue;
    const dx = p.x - b.x, dz = p.z - b.z;
    if (Math.abs(dx) + Math.abs(dz) > 24) continue;
    const c = Math.cos(b.rot), s = Math.sin(b.rot);
    const lx = dx * c - dz * s, lz = dx * s + dz * c;
    const hw = b.w / 2 + radius, hd = b.d / 2 + radius;
    if (Math.abs(lx) >= hw || Math.abs(lz) >= hd) continue;
    let nx = lx, nz = lz;
    if (hw - Math.abs(lx) < hd - Math.abs(lz)) nx = Math.sign(lx || 1) * hw;
    else nz = Math.sign(lz || 1) * hd;
    p.x = b.x + nx * c + nz * s;
    p.z = b.z - nx * s + nz * c;
    hit = true;
  }
  p.x = clamp(p.x, -EDGE, EDGE);
  p.z = clamp(p.z, -EDGE, EDGE);
  return hit;
}

/** How far a bullet flies from (x, z) along the unit direction (dx, dz) before a trunk, a rock or a wall stops it. It passes over `low` things. */
export function ray(x, z, dx, dz, far) {
  let best = far;
  const seen = new Set();
  for (let t = 0; t <= far + CELL; t += CELL / 2) {
    for (let ox = -1; ox <= 1; ox++) for (let oz = -1; oz <= 1; oz++) {
      const k = key(x + dx * t + ox * CELL, z + dz * t + oz * CELL);
      if (seen.has(k)) continue;
      seen.add(k);
      for (const o of cells.get(k) ?? []) {
        if (o.low) continue;
        const cx = o.x - x, cz = o.z - z, along = cx * dx + cz * dz, side = Math.abs(cx * dz - cz * dx);
        if (along > 0 && side < o.r) best = Math.min(best, along - Math.sqrt(o.r * o.r - side * side));
      }
    }
    if (t > best) break;
  }
  for (const b of WALLS) {
    if (b.low) continue;
    const ox = b.x - x, oz = b.z - z, reach = (b.w + b.d) / 2;
    if (Math.abs(ox * dz - oz * dx) > reach || ox * dx + oz * dz < -reach || ox * dx + oz * dz > best + reach) continue;
    // Slab test in the building's own frame.
    const c = Math.cos(b.rot), s = Math.sin(b.rot), px = x - b.x, pz = z - b.z;
    let near = 0, end = best;
    for (const [p, d, w] of [[px * c - pz * s, dx * c - dz * s, b.w / 2], [px * s + pz * c, dx * s + dz * c, b.d / 2]]) {
      if (Math.abs(d) < 1e-6) { if (Math.abs(p) > w) end = -1; continue; }
      const a = (-w - p) / d, e = (w - p) / d;
      near = Math.max(near, Math.min(a, e));
      end = Math.min(end, Math.max(a, e));
    }
    if (near < end) best = Math.min(best, near);
  }
  return Math.max(0, best);
}

export function placeAt(x, z) {
  for (const p of [...POIS, ...CURSED_SITES, ...OUT_SITES, ...Object.values(PLACES)]) if (p.name && Math.hypot(x - p.x, z - p.z) < p.r) return p.name;
  if (z < CURSED_Z) return 'Проклятые земли';
  return 'Мёртвая пустошь';
}

// ---------- time of day ----------

export const DAY_LENGTH = 12 * 60; // seconds: 8 minutes of day, then 4 of night
export const NIGHT_FROM = 8 / 12;

/** 0 at noon-grey, 1 in full night, with short dusk and dawn. `t` is 0..1 through the cycle. */
export function nightness(t) {
  const fade = 0.045;
  return smooth(NIGHT_FROM - fade, NIGHT_FROM + fade, t) * (1 - smooth(1 - fade, 1, t));
}
