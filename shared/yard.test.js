import test from 'node:test';
import assert from 'node:assert/strict';
import { BUILDINGS, PLACES, collide, ray } from './world.js';
import { findPath } from './nav.js';
import { SPAWNS } from './layout.js';
import { REFUGES, STASHES } from './trails.js';
import { CAMPFIRE, GALLOWS, WELL, YARD_BOXES, YARD_SOLID } from './yard.js';

const PERSON = 0.38, HORSE = 0.85;
const free = (x, z, r) => !collide({ x, z }, r);
/** World position of a point in the local frame of a building or a box. */
const local = (b, x, z) => ({
  x: b.x + x * Math.cos(b.rot) + z * Math.sin(b.rot),
  z: b.z - x * Math.sin(b.rot) + z * Math.cos(b.rot),
});

function walk(from, to, radius) {
  assert.ok(free(from.x, from.z, radius), `start ${from.x}, ${from.z} is blocked`);
  assert.ok(free(to.x, to.z, radius), `goal ${to.x}, ${to.z} is blocked`);
  assert.ok(findPath(from.x, from.z, to.x, to.z, radius), `no way from ${from.x}, ${from.z} to ${to.x}, ${to.z}`);
}

/** Walks at the centre of a thing from 8 sides and checks that the walker never gets inside. */
function closed(centre, reach, inside, name) {
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2, dx = Math.cos(a), dz = Math.sin(a);
    // Start in the open: further out if a neighbour in the same row is in the way.
    let far = reach;
    while (!free(centre.x + dx * far, centre.z + dz * far, PERSON)) far += 0.5;
    const p = { x: centre.x + dx * far, z: centre.z + dz * far };
    for (let i = 0; i < far / 0.1; i++) {
      p.x -= dx * 0.1;
      p.z -= dz * 0.1;
      collide(p, PERSON);
      assert.ok(!inside(p), `${name} entered from direction ${k}`);
    }
  }
}

test('nothing solid can be walked into', () => {
  for (const o of YARD_SOLID) {
    closed(o, o.r + 1.5, (p) => Math.hypot(p.x - o.x, p.z - o.z) < o.r, `circle ${o.x}, ${o.z}`);
  }
  for (const b of YARD_BOXES) {
    closed(b, Math.max(b.w, b.d) / 2 + 1.5, (p) => {
      const dx = p.x - b.x, dz = p.z - b.z, c = Math.cos(b.rot), s = Math.sin(b.rot);
      return Math.abs(dx * c - dz * s) < b.w / 2 && Math.abs(dx * s + dz * c) < b.d / 2;
    }, `box ${b.x}, ${b.z}`);
  }
});

test('bullets pass over low things and stop at tall ones', () => {
  const north = (x, z) => ray(x, z + 3, 0, -1, 6);
  assert.equal(north(CAMPFIRE.x, CAMPFIRE.z), 6);
  assert.ok(north(WELL.x, WELL.z) < 3, 'the well');
});

const street = { x: 0, z: 208 }, crossing = { x: PLACES.crossing.x, z: PLACES.crossing.z };

test('a horse gets about the county', () => {
  walk(street, crossing, HORSE);
  walk(crossing, street, HORSE);
  const inside = { x: -144, z: 13 }; // past the east gate of the churchyard fence
  walk(crossing, inside, HORSE);
  walk(inside, crossing, HORSE);
  const deck = GALLOWS.find((g) => g.deck);
  walk(crossing, local(deck, 0, 2.6), HORSE);
  walk(street, { x: CAMPFIRE.x, z: CAMPFIRE.z + 2.2 }, HORSE);
});

test('every building can be walked up to', () => {
  const doorX = { shack1: -1.2, shack2: -1.6 };
  for (const b of BUILDINGS) {
    const door = local(b, doorX[b.id] ?? 0, b.d / 2 + 1);
    // shack2 stands alone beyond the graveyard.
    walk(b.id === 'shack2' ? { x: -170, z: -18 } : street, door, PERSON);
  }
});

test('the town has no pockets for a horse', () => {
  const STEP = 0.5, X = -60, Z = 125, W = 241, H = 241; // reaches past the fence on every side
  const open = Array.from({ length: W * H }, (_, i) => free(X + (i % W) * STEP, Z + Math.floor(i / W) * STEP, HORSE));
  const seen = new Set([(street.z - Z) / STEP * W + (street.x - X) / STEP]);
  for (const i of seen) {
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const x = (i % W) + dx, z = Math.floor(i / W) + dz;
      if (x >= 0 && x < W && z >= 0 && z < H && open[z * W + x]) seen.add(z * W + x);
    }
  }
  const lost = open.flatMap((o, i) => (o && !seen.has(i) ? [`${X + (i % W) * STEP},${Z + Math.floor(i / W) * STEP}`] : []));
  assert.deepEqual(lost, []);
});

test('no spawn, refuge or stash is inside the dressing', () => {
  for (const p of [...SPAWNS, ...REFUGES, ...STASHES]) {
    for (const o of YARD_SOLID) assert.ok(Math.hypot(p.x - o.x, p.z - o.z) >= o.r + PERSON, `${p.id ?? 'refuge'} ${p.x}, ${p.z}`);
    for (const b of YARD_BOXES) assert.ok(Math.hypot(p.x - b.x, p.z - b.z) >= Math.hypot(b.w, b.d) / 2 + PERSON);
  }
});
