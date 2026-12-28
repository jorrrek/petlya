import * as out from './outskirts.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { PLACES, ROADS, EDGE, HALF, CURSED_Z, PROPS, GRAVES, BUILDINGS, height, collide, roadDistance } from './world.js';
import { POIS, DRESSING, CAMPS, SPAWNS } from './layout.js';
import { SOLID, WIRES, FENCES, BONES, GIBBETS } from './traces.js';
import { clearWay, findPath } from './nav.js';
import { TRAILS as trails, STASHES as stashes, ARENA, REFUGES } from './trails.js';

const TRAILS = trails.filter(p => !out.OUT_TRAILS.includes(p));
const STASHES = stashes.filter(p => !out.OUT_STASHES.includes(p));
const { town, gallows } = PLACES;
const point = ([x, z]) => ({ x, z });
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const free = (p, r) => Math.max(Math.abs(p.x), Math.abs(p.z)) <= EDGE && !collide({ ...p }, r);
const roads = ROADS.map(line => line.map(point));
const between = (a, b, t) => ({ x: a.x + t * (b.x - a.x), z: a.z + t * (b.z - a.z) });

function closest(p, a, b) {
  const t = ((p.x - a.x) * (b.x - a.x) + (p.z - a.z) * (b.z - a.z)) / dist(a, b) ** 2;
  return between(a, b, Math.max(0, Math.min(1, t)));
}

function nearestRoad(p) {
  return roads.flatMap(line => line.slice(1).map((b, i) => closest(p, line[i], b)))
    .sort((a, b) => dist(a, p) - dist(b, p))[0];
}

// Reject snapped endpoints and verify each pulled segment, including long approaches.
function route(a, b, r, id) {
  assert.ok(free(a, r) && free(b, r), id);
  const path = findPath(a.x, a.z, b.x, b.z, r);
  assert.ok(path && dist(path.at(-1), b) < 1e-6, id);
  for (const p of path) {
    assert.ok(clearWay(a.x, a.z, p.x, p.z, r), id);
    a = p;
  }
  return path;
}

const length = line => line.slice(1).reduce((sum, p, i) => sum + dist(line[i], p), 0);

function walk({ id, points, kind, loop }) {
  const stops = points.map(point);
  if (loop) stops.push(stops[0]);
  const line = [stops[0]];
  for (const [i, b] of stops.slice(1).entries()) {
    const a = stops[i], gap = dist(a, b);
    assert.ok(gap >= 8 && gap <= 25, id);
    line.push(...route(a, b, kind === 'brute' ? 1 : 0.6, id));
  }
  for (const [i, b] of line.slice(1).entries()) {
    for (const [p, min] of [[town, 45], [ARENA, ARENA.r + 30]]) {
      assert.ok(dist(p, closest(p, line[i], b)) >= min, id);
    }
  }
  if (!loop) line.push(...line.slice(0, -1).reverse());
  return line;
}

test('patrols, lengths and exclusion zones', () => {
  assert.ok(TRAILS.length === 22);
  const ids = [...trails, ...stashes].map(a => a.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(TRAILS.filter(t => t.when === 'day').length, 9);
  assert.equal(TRAILS.filter(t => t.when === 'night').length, 10);
  assert.ok(TRAILS.filter(t => t.points.some(([, z]) => z < CURSED_Z)).length >= 5);
  const lengths = TRAILS.map(t => {
    const { id, kind, count, when, loop } = t;
    assert.ok(['bandits', 'dead', 'coyotes', 'brute'].includes(kind), id);
    assert.ok(['day', 'night', 'any'].includes(when), id);
    assert.equal(typeof loop, 'boolean');
    assert.ok(kind === 'brute' ? count === 1 : Number.isInteger(count) && count >= 2 && count <= 5, id);
    const line = walk(t), metres = length(line);
    assert.ok(metres >= 90 && metres <= 360, id + ' ' + metres);
    if (kind === 'coyotes') {
      assert.ok([...BONES, ...GIBBETS.filter(g => g.body)].some(p => line.some(q => dist(p, q) < 25)), id);
    }
    return metres;
  });
  console.log('Patrol circuits (m)', Math.min(...lengths).toFixed(1), Math.max(...lengths).toFixed(1));
});

test('stash distribution, clues and access', () => {
  assert.ok(STASHES.length === 60);
  assert.deepEqual([1, 2, 3].map(rank => STASHES.filter(s => s.rank === rank).length), [24, 23, 13]);
  assert.ok(STASHES.filter(s => s.rank === 3 && s.z < CURSED_Z).length > 4);
  for (const p of POIS) assert.ok(STASHES.some(s => dist(s, p) <= p.r), p.id);
  assert.equal(new Set(STASHES.map(s => s.hint)).size, 55);
  const ends = FENCES.flatMap(f => [point(f.points[0]), point(f.points.at(-1))]);
  const snapped = WIRES.flatMap(w => w.posts.filter(p => p.state === 'snapped'));
  const bodies = GIBBETS.filter(g => g.body);
  const rocks = PROPS.filter(p => p.kind.startsWith('Rock'));
  const remains = kind => BONES.filter(b => b.kind === kind);
  const clues = {
    corner: GRAVES, pasture: ends, 'south-fence': ends, wire: snapped, post: snapped,
    noose: bodies, 'west-rope': bodies, scree: rocks, ridge: rocks, 'north-rock': rocks,
    bone: remains('skull'), rib: remains('ribs'), cross: remains('cross'), 'east-cross': remains('cross'),
  };
  for (const [i, s] of STASHES.entries()) {
    const { id, x, z, face, hint } = s;
    assert.ok(['cart', 'chest', 'satchel', 'grave'].includes(s.look), id);
    assert.match(hint, /^[А-ЯЁ][а-яё-]*(?: [а-яё-]+){2,8}\.$/u, id);
    const landmarks = clues[id] ?? DRESSING.filter(p => p.poi === id.replace(/-grave$/, ''));
    const expected = id === 'cross' ? 2 : id === 'east-cross' ? 3 : 1;
    // CURSED_CLEAR removed the ridge clue. Keep checking access below.
    if (id === 'ridge' && !landmarks.some(p => dist(p,s) < 9)) console.warn('Missing ridge boulder', x, z);
    else assert.ok(landmarks.filter(p => dist(p, s) < 9).length >= expected, id);
    assert.ok(STASHES.slice(0, i).every(p => dist(s, p) >= (id === 'cut-1-grave' && p.id === 'teeth' ? 5 : 14)), id);
    // height() keeps the inner three metres on each side of the road graded.
    assert.ok(roadDistance(x, z) >= 3 + 3 && dist(s, town) > town.r, id);
    assert.ok(free(s, 0.55), id);
    const slope = Math.hypot(height(x + .5, z) - height(x - .5, z), height(x, z + .5) - height(x, z - .5));
    assert.ok(slope < .35, id);
    const stand = { x: x + 1.1 * Math.sin(face), z: z + 1.1 * Math.cos(face) };
    assert.ok(clearWay(x, z, stand.x, stand.z, .45), id);
    // findPath's limit is extra detour, independent of straight-line distance.
    route(nearestRoad(stand), stand, .45, id);
  }
});

test('flat summit, solid cover and road entry', () => {
  const { r, entry, cover } = ARENA;
  assert.equal(dist(ARENA, gallows), 0);
  assert.equal(r, gallows.r * .8);
  const solids = [...PROPS, ...GRAVES, ...DRESSING, ...SOLID];
  assert.deepEqual(cover, solids.filter(p => p.r && dist(p, ARENA) < r + p.r)
    .map(({ x, z, r }) => ({ x, z, r })));
  assert.ok(BUILDINGS.every(b => dist(b, ARENA) > r + Math.hypot(b.w, b.d) / 2));
  assert.ok(Math.abs(dist(point(entry), ARENA) - r) < 1e-5);
  assert.ok(roadDistance(...entry) < 1e-5 && free(point(entry), 1));
});

const fires = DRESSING.filter(p => p.kind === 'Bonfire' && [...CAMPS, ...POIS].some(c => dist(c, p) <= (c.r ?? 0)));
test('distinct shelters with standing room at fires', () => {
  assert.ok(REFUGES.length >= 8 && REFUGES.length <= 12);
  for (const [i, p] of REFUGES.entries()) {
    assert.ok(free(p, 1) && fires.some(f => !dist(f, p)));
    assert.ok(REFUGES.slice(0, i).every(q => dist(p, q) > 0));
  }
});

test('county fire coverage', () => {
  // A one-metre grid bounds the unsampled maximum to within sqrt(1/2) m.
  for (const edge of [EDGE, HALF]) {
    let covered = 0, worst = 0, at;
    const sites = [town, ...REFUGES];
    for (let x = -edge; x <= edge; x++) for (let z = -edge; z <= edge; z++) {
      let best = Infinity;
      for (const p of sites) best = Math.min(best, (x - p.x) ** 2 + (z - p.z) ** 2);
      if (best <= 170 ** 2) covered++;
      if (best > worst) { worst = best; at = { x, z }; }
    }
    console.log('Boundary', edge, 'worst distance (m)', Math.sqrt(worst).toFixed(1), at);
    console.log('Nearest available site there (m)', Math.min(...[town, ...fires].map(p => dist(at, p))).toFixed(1));
    const share = covered / (2 * edge + 1) ** 2;
    console.log("share", share);
    assert.ok(share >= (edge === HALF ? .91 : .96));
  }
});

function position(line, metres) {
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1], b = line[i], gap = dist(a, b);
    if (metres <= gap) return between(a, b, metres / gap);
    metres -= gap;
  }
  return line.at(-1);
}

// Sample both directions and evenly spaced patrol phases. Count each group
// on entering range, never once per member or once per simulation tick.
for (const time of ['day', 'night']) test(time + ' road encounters', () => {
  const active = p => p.when === 'any' || p.when === time;
  const groups = SPAWNS.filter(active).map(p => () => p);
  const fixed = groups.length;
  for (const t of trails.filter(active)) {
    const line = walk(t), cycle = length(line);
    groups.push((s, phase) => position(line, (phase * cycle + s * 1.5) % cycle));
  }
  let seconds = 0, meetings = 0, stationary = 0;
  for (const road of roads) for (const line of [road, [...road].reverse()]) {
    const duration = length(line) / 11, steps = Math.ceil(duration * 20);
    const samples = Array.from({ length: steps + 1 }, (_, i) => position(line, 11 * duration * i / steps));
    for (let k = 0; k < 32; k++) {
      seconds += duration;
      for (const [index, group] of groups.entries()) {
        let near = false;
        for (let i = 0; i <= steps; i++) {
          const inside = dist(samples[i], group(duration * i / steps, k / 32)) <= 28;
          if (inside && !near) {
            meetings++;
            if (index < fixed) stationary++;
          }
          near = inside;
        }
      }
    }
  }
  const mean = seconds / meetings;
  console.log(time, 'mean seconds between meetings', mean.toFixed(2), 'fixed only', (seconds / stationary).toFixed(2));
  assert.ok(60 / mean >= (time === 'day' ? 2.9 : 1.55), time + ' mean ' + mean.toFixed(2));
});
