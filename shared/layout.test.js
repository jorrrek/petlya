import * as out from './outskirts.js';
import { CURSED_DRESSING as pieces, CURSED_SPAWNS as packs } from './cursed.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { PLACES, ROADS, CURSED_Z, EDGE, PROPS, TREES, ROCKS, GRAVES, BUILDINGS, roadDistance } from './world.js';
import { WAY_DRESSING } from './wayside.js';
import { POIS, DRESSING as dressing, CAMPS, SPAWNS as spawns } from './layout.js';

const DRESSING = dressing.filter(p => !out.OUT_DRESSING.includes(p) && !WAY_DRESSING.includes(p));
const SPAWNS = spawns.filter(p => !out.OUT_SPAWNS.includes(p));
const { town, gallows, crossing } = PLACES;
const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const north = a => a.z < CURSED_Z;
const range = (v, min, max) => assert.ok(v >= min && v <= max, `${v} outside [${min}, ${max}]`);
const circles = [...PROPS, ...GRAVES, ...dressing.filter(o => o.r > 0)];
const solids = [...circles, ...BUILDINGS];
const places = Object.values(PLACES).filter(p => p.name);

function local(p, b) {
  const c = Math.cos(b.rot), s = Math.sin(b.rot), x = p.x - b.x, z = p.z - b.z;
  return [x * c - z * s, x * s + z * c];
}

function clearance(p, o) {
  if (!o.w) return distance(p, o) - o.r;
  const [x, z] = local(p, o);
  return Math.hypot(Math.max(0, Math.abs(x) - o.w / 2), Math.max(0, Math.abs(z) - o.d / 2));
}

test('county totals, unique slugs, precision and Russian descriptions', () => {
  range(POIS.length, 26, 34);
  range(POIS.filter(north).length, 6, 8);
  range(POIS.filter(p => p.name).length, 10, POIS.length);
  range(DRESSING.length - pieces.length, 260, 380);
  range(CAMPS.length, 6, 8);
  range(SPAWNS.length - packs.length, 34, 46);
  range(SPAWNS.filter(north).length - packs.length, 10, 14);
  const ids = new Set();
  for (const { id } of [...POIS, ...CAMPS, ...SPAWNS]) {
    assert.match(id, /^[a-z]+(?:-[a-z0-9]+)*$/);
    assert.ok(!ids.has(id), id);
    ids.add(id);
  }
  for (const a of [...POIS, ...CAMPS, ...SPAWNS, ...DRESSING]) {
    assert.ok(Math.max(Math.abs(a.x), Math.abs(a.z)) < 286);
    for (const v of [a.x, a.z, a.r ?? 0]) assert.equal(v, Number(v.toFixed(1)));
  }
  for (const p of POIS) {
    range(p.r, 6, 22);
    if (p.name !== null) assert.match(p.name, /^[а-яё-]+(?: [а-яё-]+){0,2}$/iu);
    assert.match(p.story, /^[А-ЯЁ][а-яё ,—-]+\.$/iu);
    assert.ok(DRESSING.some(o => o.poi === p.id), p.id);
  }
});

test('scaled footprints, site membership and obstacle separation', () => {
  const base = new Map([...TREES.map(k => [k, .42]), ...ROCKS.map(k => [k, .75]),
    ['Barrel', .4], ['Crate', .5], ['Cart', 1], ['Bonfire', 0]]);
  const prior = [...PROPS, ...GRAVES, ...BUILDINGS];
  for (const a of DRESSING) {
    if (pieces.includes(a)) continue; // Cursed site and lane footprints in cursed.test.js
    const p = POIS.find(p => p.id === a.poi);
    const label = JSON.stringify(a);
    assert.ok(p && distance(p, a) + a.r <= p.r, label);
    assert.ok(base.has(a.kind) && a.s > 0 && Number.isFinite(a.rot), label);
    if (ROCKS.includes(a.kind)) assert.ok(a.s <= 4);
    for (const v of [a.s, a.rot]) assert.equal(v, Number(v.toFixed(2)));
    assert.equal(a.r, Number((base.get(a.kind) * a.s).toFixed(1)), label);
    assert.equal(a.r === 0, a.kind === 'Bonfire');
    assert.ok(distance(a, town) >= town.r + a.r && distance(a, gallows) >= 36 + a.r, label);
    if (a.r) assert.ok(roadDistance(a.x, a.z) >= 3.2 + a.r, label);
    for (const b of prior) {
      if (Math.abs(a.x - b.x) > 20) continue;
      const gap = a.kind === 'Crate' && b.kind === 'Crate' ? 0 : .3;
      assert.ok(clearance(a, b) + 1e-9 >= a.r + gap, label + ' vs ' + JSON.stringify(b));
    }
    if (a.r) prior.push(a);
  }
});

test('traveller fires on separate road shoulders', () => {
  for (const a of CAMPS) {
    assert.ok(roadDistance(a.x, a.z) <= 15, a.id);
    assert.ok(distance(a, town) >= town.r && distance(a, gallows) >= gallows.r);
    assert.ok(DRESSING.some(o => o.kind === 'Bonfire' && distance(a, o) === 0));
    for (const b of CAMPS) if (a !== b) assert.ok(distance(a, b) >= 90, a.id);
  }
});

test('encounter schedules, cover, open duels and safe zones', () => {
  const rules = new Map([['coyotes', ['day', [3, 5]]], ['bandits', ['day', [2, 4]]],
    ['dead', ['night', [3, 6]]], ['brute', ['any', [1, 1]]]]);
  const cover = circles.filter(o => o.kind === 'Cart' || ROCKS.includes(o.kind));
  const trees = circles.filter(o => TREES.includes(o.kind));
  const nearGraves = a => distance(a, PLACES.graveyard) <= PLACES.graveyard.r || trees.some(t => distance(a, t) <= 15);
  const dead = SPAWNS.filter(a => a.kind === 'dead');
  assert.ok(dead.filter(nearGraves).length > dead.length / 2);
  for (const kind of rules.keys()) assert.ok(SPAWNS.some(a => a.kind === kind));
  for (const a of SPAWNS) {
    if (packs.includes(a)) continue; // Separate ambush schedules in cursed.test.js
    range(a.r, 6, 16);
    assert.deepEqual([a.when, a.count], rules.get(a.kind), a.id);
    assert.ok(distance(a, town) >= 70 + a.r && distance(a, gallows) >= 60 + a.r, a.id);
    for (const c of CAMPS) assert.ok(distance(a, c) >= 28 + a.r, a.id);
    for (const b of SPAWNS) {
      if (!packs.includes(b) && a !== b && (a.when === b.when || a.when === 'any' || b.when === 'any'))
        assert.ok(distance(a, b) >= 34, a.id + ' / ' + b.id);
    }
    if (a.kind === 'brute') assert.ok(solids.every(o => clearance(a, o) >= (pieces.includes(o) ? 1 : 10)), a.id);
    if (a.kind === 'bandits') assert.ok(cover.some(o => distance(a, o) <= a.r), a.id);
  }
  // Compare encounters per metre of latitude and the share of armed groups and duels.
  const upper = SPAWNS.filter(north), lower = SPAWNS.filter(a => !north(a));
  const hard = list => list.filter(a => ['brute', 'bandits'].includes(a.kind)).length / list.length;
  assert.ok(upper.length / (EDGE + CURSED_Z) > lower.length / (EDGE - CURSED_Z));
  assert.ok(hard(upper) > hard(lower));
});

test('road landmarks within 95 m in both directions along each polyline', () => {
  const marks = [...places, ...POIS];
  for (const road of ROADS) {
    let length = 0;
    const stops = [], segments = [];
    for (let i = 1; i < road.length; i++) {
      const [x, z] = road[i - 1], dx = road[i][0] - x, dz = road[i][1] - z;
      const len = Math.hypot(dx, dz);
      const point = d => ({ x: x + dx * d / len, z: z + dz * d / len });
      segments.push({ start: length, len, point });
      for (const p of marks) {
        const d = Math.max(0, Math.min(1, ((p.x - x) * dx + (p.z - z) * dz) / (dx * dx + dz * dz))) * len;
        if (distance(point(d), p) <= p.r) stops.push(length + d);
      }
      length += len;
    }
    stops.sort((a, b) => a - b);
    assert.equal(stops[0], 0);
    assert.equal(stops.at(-1), length);
    for (let i = 1; i < stops.length; i++) range(stops[i] - stops[i - 1], 0, 95);
    for (const { start, len, point } of segments) {
      for (let d = 0; d < len; d += 5) {
        const s = start + d;
        assert.ok(marks.some(p => distance(point(d), p) <= 95));
        assert.ok(stops.some(t => t >= s && t - s <= 95));
        assert.ok(stops.some(t => t <= s && s - t <= 95));
      }
    }
  }
});

// Sweep the whole step so a pair of free grid points cannot hide a clipped trunk.
function cutsObstacle(a, b, o) {
  if (!o.w) {
    const dx = b.x - a.x, dz = b.z - a.z;
    const t = Math.max(0, Math.min(1, ((o.x - a.x) * dx + (o.z - a.z) * dz) / (dx * dx + dz * dz)));
    return Math.hypot(o.x - a.x - dx * t, o.z - a.z - dz * t) < o.r + .45;
  }
  // Clip against the same expanded local rectangle as world.collide.
  const start = local(a, o), end = local(b, o);
  let lo = 0, hi = 1;
  for (const [i, half] of [[0, o.w / 2 + .45], [1, o.d / 2 + .45]]) {
    const delta = end[i] - start[i];
    if (!delta) {
      if (Math.abs(start[i]) >= half) return false;
      continue;
    }
    const u = (-half - start[i]) / delta, v = (half - start[i]) / delta;
    lo = Math.max(lo, Math.min(u, v));
    hi = Math.min(hi, Math.max(u, v));
  }
  return lo < hi;
}

test('a pedestrian can walk from the crossing to every exact centre on a 1 m grid', () => {
  const width = EDGE * 2 + 1;
  const index = (x, z) => (z + EDGE) * width + x + EDGE;
  const seen = new Uint8Array(width * width);
  const east = new Uint8Array(seen.length), south = new Uint8Array(seen.length);
  for (const o of solids) {
    const reach = (o.w ? Math.hypot(o.w, o.d) / 2 : o.r) + 2;
    for (let x = Math.max(-EDGE, Math.floor(o.x - reach)); x <= Math.min(EDGE, o.x + reach); x++) {
      for (let z = Math.max(-EDGE, Math.floor(o.z - reach)); z <= Math.min(EDGE, o.z + reach); z++) {
        if (cutsObstacle({ x, z }, { x: x + 1, z }, o)) east[index(x, z)] = 1;
        if (cutsObstacle({ x, z }, { x, z: z + 1 }, o)) south[index(x, z)] = 1;
      }
    }
  }
  const queue = new Int32Array(seen.length);
  let size = 0;
  function visit(i) {
    if (!seen[i]) {
      seen[i] = 1;
      queue[size++] = i;
    }
  }
  visit(index(crossing.x, crossing.z));
  for (let head = 0; head < size; head++) {
    const i = queue[head];
    if (i % width && !east[i - 1]) visit(i - 1);
    if (i % width < width - 1 && !east[i]) visit(i + 1);
    if (i >= width && !south[i - width]) visit(i - width);
    if (i < seen.length - width && !south[i]) visit(i + width);
  }
  for (const p of [...POIS, ...spawns, ...CAMPS]) {
    const corners = [Math.floor(p.x), Math.ceil(p.x)].flatMap(x =>
      [Math.floor(p.z), Math.ceil(p.z)].map(z => ({ x, z })));
    assert.ok(corners.some(a => seen[index(a.x, a.z)] &&
      (!distance(a, p) || !solids.some(o => cutsObstacle(a, p, o)))), p.id);
  }
});

test('wild country has a landmark within 95 m even at the playable rim', () => {
  const marks = [...POIS, ...places];
  for (let x = -EDGE; x <= EDGE; x++) {
    for (let z = -EDGE; z <= EDGE; z++) {
      // Allow for the half diagonal from the closest grid point.
      if (!marks.some(p => (x - p.x) ** 2 + (z - p.z) ** 2 <= (95 - Math.SQRT1_2) ** 2))
        assert.fail(`Uncovered ground at ${x}, ${z}`);
    }
  }
});
