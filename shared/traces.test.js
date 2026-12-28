import * as out from './outskirts.js';
import * as way from './wayside.js';
import * as cursed from './cursed.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { PLACES, ROADS, CURSED_Z, EDGE, PROPS, ROCKS, GRAVES, BUILDINGS, roadDistance } from './world.js';
import { POIS, DRESSING, CAMPS, SPAWNS } from './layout.js';
import * as traces from './traces.js';

const { WIRES, FENCES, SIGNS, GIBBETS, BONES, SOLID } = traces;

const { town, graveyard, gallows, crossing } = PLACES;
const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const range = (v, min, max) => assert.ok(v >= min && v <= max, `${v} outside [${min}, ${max}]`);
const circles = [...PROPS, ...GRAVES, ...DRESSING.filter(o => o.r > 0)];
const solids = [...circles, ...SOLID, ...BUILDINGS];
const places = Object.values(PLACES);

function local(p, b) {
  const c = Math.cos(b.rot), s = Math.sin(b.rot), x = p.x - b.x, z = p.z - b.z;
  return [x * c - z * s, x * s + z * c];
}

function clearance(p, o) {
  if (!o.w) return distance(p, o) - o.r;
  const [x, z] = local(p, o);
  return Math.hypot(Math.max(0, Math.abs(x) - o.w / 2), Math.max(0, Math.abs(z) - o.d / 2));
}

const point = ([x, z]) => ({ x, z });
const road = p => roadDistance(p.x, p.z);
const posts = WIRES.flatMap(w => w.posts);
const standing = posts.filter(p => p.state !== 'fallen');
const iron = FENCES.find(f => f.kind === 'iron');
const county = key => traces[key].filter(p => !cursed["CURSED_" + key].includes(p) && !out["OUT_" + key]?.includes(p) && !way["WAY_" + key]?.includes(p));
const rounded = (x, scale) => assert.equal(x, Math.round(x * scale) / scale);

test('literal trace groups, identifiers, precision and county limits', () => {
  assert.deepEqual(Object.keys(traces).sort(), ['BONES', 'FENCES', 'GIBBETS', 'SIGNS', 'SOLID', 'WIRES']);
  for (const group of [WIRES, SIGNS, FENCES]) {
    assert.equal(new Set(group.map(o => o.id)).size, group.length);
    for (const o of group) assert.ok(o.id);
  }
  for (const p of [...posts, ...SIGNS, ...GIBBETS, ...BONES, ...FENCES.flatMap(f => f.points.map(point))]) {
    for (const n of [p.x, p.z]) {
      rounded(n, 10);
      assert.ok(Math.abs(n) < 286);
    }
  }
  for (const p of [...SIGNS, ...SIGNS.flatMap(s => s.arms), ...GIBBETS, ...BONES]) rounded(p.rot, 100);
});

// Locate a point along its own road even where another shoulder is close.
function project(p, path) {
  let best = { gap: Infinity }, start = 0;
  for (let i = 1; i < path.length; i++) {
    const [x, z] = path[i - 1], dx = path[i][0] - x, dz = path[i][1] - z;
    const len = Math.hypot(dx, dz), u = p.x - x, v = p.z - z;
    const along = Math.max(0, Math.min(len, (u * dx + v * dz) / len));
    const gap = Math.hypot(u - dx * along / len, v - dz * along / len);
    if (gap < best.gap) best = { gap, at: start + along, side: Math.sign(dx * v - dz * u) };
    start += len;
  }
  return best;
}

test('three continuous routes with short spans and a dead northern end', () => {
  const WIRES = county('WIRES');
  const posts = WIRES.flatMap(w => w.posts);
  const paths = { north: [...ROADS[0], ...ROADS[3].slice(1)], west: ROADS[1], hill: ROADS[2] };
  assert.equal(WIRES.length, 3);
  for (const { id, posts: line } of WIRES) {
    let last, changes = 0;
    line.forEach((p, i) => {
      const here = project(p, paths[id]);
      range(here.gap, 4.5, 6.5);
      range(road(p), 4.5, 6.5);
      range(p.lean, 0, .35);
      rounded(p.lean, 100);
      rounded(p.dir, 100);
      assert.ok(['whole', 'snapped', 'fallen'].includes(p.state));
      if (i) {
        assert.ok(here.at > last.at);
        if (here.side !== last.side) changes++;
        const prev = line[i - 1], span = distance(prev, p);
        range(span, 20, 26);
        if (prev.state === 'whole' && p.state === 'whole') assert.ok(span <= 28);
      }
      last = here;
    });
    assert.ok(changes <= 2);
    assert.ok(line.some(p => distance(p, crossing) <= crossing.r));
    const end = line.at(-1);
    if (id === 'north') {
      assert.ok(distance(line[0], town) < 10);
      assert.equal(end.z, CURSED_Z);
      assert.ok(line.slice(-2).every(p => p.state !== 'whole'));
    } else {
      assert.ok(distance(line[0], crossing) <= crossing.r);
      if (id === 'hill') range(distance(end, gallows), 50, 50.05);
      else assert.ok(distance(end, graveyard) < 20);
    }
  }
  range(posts.filter(p => p.state !== 'whole').length / posts.length, .1, .18);
});

test('farm boundaries and graveyard panels', () => {
  const FENCES = county('FENCES');
  const farms = FENCES.filter(f => f !== iron);
  range(farms.length, 8, 12);
  assert.deepEqual(new Set(farms.map(f => f.kind)), new Set(['rail', 'pale']));
  for (const f of FENCES) {
    const pts = f.points.map(point);
    assert.equal(new Set(f.gaps).size, f.gaps.length);
    for (const i of f.gaps) assert.ok(Number.isInteger(i) && i >= 0 && i < pts.length - 1);
    let length = 0;
    for (let i = 1; i < pts.length; i++) {
      const span = distance(pts[i - 1], pts[i]);
      range(span, 2.2, 2.8);
      length += span;
    }
    if (f !== iron) {
      range(length, 12, 45);
      assert.ok(pts.every(p => distance(p, town) >= town.r));
      assert.ok(pts.some(p => road(p) < 20 || POIS.some(o => distance(p, o) < 20)));
    }
  }
});

test('iron oval winds once with a clear east gate and separate breaches', () => {
  const pts = iron.points.map(point);
  assert.deepEqual(pts[0], pts.at(-1));
  let turn = 0;
  const bearing = p => Math.atan2(p.z - graveyard.z, p.x - graveyard.x);
  for (let i = 1; i < pts.length; i++) {
    range(distance(pts[i], graveyard), 44, 50);
    const delta = bearing(pts[i]) - bearing(pts[i - 1]);
    const step = Math.atan2(Math.sin(delta), Math.cos(delta));
    range(step, .04, .07);
    turn += step;
  }
  range(turn, 6.28, 6.29);
  const openings = [];
  for (let i = 0; i < pts.length - 1;) {
    if (!iron.gaps.includes(i)) { i++; continue; }
    const start = i;
    while (iron.gaps.includes(i)) i++;
    openings.push({ width: distance(pts[start], pts[i]) - .6, path: pts.slice(start, i + 1) });
  }
  const gate = openings.find(o => o.path.some(p => road(p) < 1));
  assert.ok(gate.width >= 7);
  assert.ok(openings.filter(o => o !== gate && o.width >= 5).length >= 3);
  for (const p of SOLID) if (Math.abs(distance(p, graveyard) - 47) < 4) assert.ok(road(p) - p.r >= 3.5);
});

test('Russian boards point to named destinations at forks, frontier and isolated stops', () => {
  const SIGNS = county('SIGNS');
  
  range(SIGNS.length, 8, 12);
  const named = [...places, ...POIS.filter(o => o.name)];
  const sign = id => SIGNS.find(o => o.id === id);
  range(distance(sign('gate'), town), town.r - 2, town.r + 2);
  assert.ok(distance(sign('fork'), crossing) <= crossing.r);
  for (const [id, target, path] of [['west', graveyard, ROADS[1]], ['east', gallows, ROADS[2]]]) {
    const s = sign(id);
    assert.ok(project(s, path).gap < 8 && distance(s, crossing) < 30);
    assert.ok(s.arms.some(b => b.text === target.name));
  }
  assert.equal(sign('border').z, CURSED_Z);
  assert.ok(sign('border').arms.some(b => b.text === 'Дальше смерть'));
  assert.ok(POIS.filter(o => road(o) > 40 && SIGNS.some(s =>
    distance(s, o) < 16 && s.arms.some(b => b.text === o.name))).length >= 3);
  for (const s of SIGNS) {
    range(s.arms.length, 1, 3);
    for (const b of s.arms) {
      assert.match(b.text, /^[А-Яа-яЁё ]{1,16}$/u);
      let direction;
      if (b.text === 'Дальше смерть') {
        assert.equal(s.z, CURSED_Z);
        direction = Math.PI;
      } else {
        const target = named.find(o => o.name === b.text);
        assert.ok(target, b.text);
        direction = Math.atan2(target.x - s.x, target.z - s.z);
      }
      assert.ok(Math.cos(direction - b.rot) >= Math.cos(Math.PI / 9), b.text);
    }
  }
});

test('gibbets encircle the summit except at the approach', () => {
  const GIBBETS = county('GIBBETS');
  
  range(GIBBETS.length, 14, 20);
  const sectors = new Set();
  let warnings = 0;
  for (const p of GIBBETS) {
    range(p.s, .9, 1.5);
    assert.equal(typeof p.body, 'boolean');
    if (distance(p, gallows) <= 50) {
      range(distance(p, gallows), 38, 50);
      assert.ok(road(p) >= 8.35);
      sectors.add(Math.floor(Math.atan2(p.z - gallows.z, p.x - gallows.x) * 4 / Math.PI));
    } else {
      warnings++;
      assert.ok(road(p) < 12);
      assert.ok(GIBBETS.every(o => o === p || distance(p, o) > 25));
    }
  }
  assert.ok(sectors.size >= 7);
  range(warnings, 3, 4);
  range(GIBBETS.filter(p => p.body).length / GIBBETS.length, .28, .38);
});

test('roadside crosses, small burial groups, coyote kills and skulls', () => {
  const BONES = county('BONES');
  
  range(BONES.length, 40, 60);
  assert.deepEqual(new Set(BONES.map(b => b.kind)), new Set(['cross', 'ribs', 'skull']));
  const crosses = BONES.filter(b => b.kind === 'cross');
  const lonely = crosses.filter(b => project(b, ROADS[1]).gap > 10);
  assert.ok(crosses.length > lonely.length && lonely.length >= 5);
  for (const b of lonely) {
    range(lonely.filter(o => distance(b, o) < 5).length, 2, 3);
    assert.ok(POIS.some(o => distance(b, o) < 20));
  }
  const coyotes = SPAWNS.filter(o => o.kind === 'coyotes');
  const rocks = PROPS.filter(o => ROCKS.includes(o.kind));
  const skulls = BONES.filter(b => b.kind === 'skull');
  const frontier = b => Math.abs(b.z - CURSED_Z) <= 3;
  assert.ok(skulls.some(frontier) && skulls.some(b => !frontier(b)));
  for (const b of BONES) {
    assert.ok(b.s > 0 && !b.r);
    if (b.kind === 'ribs') assert.ok(coyotes.some(o => distance(b, o) <= o.r));
    if (b.kind === 'skull' && !frontier(b)) assert.ok(rocks.some(o => clearance(b, o) >= 0 && clearance(b, o) < 1.2));
  }
});

test('exact collision inventory including thirds of intact panels only', () => {
  const expected = new Set();
  const key = ({ x, z, r }) => JSON.stringify([x, z, r]);
  for (const [items, r] of [[standing, .22], [SIGNS.filter((p) => !way.WAY_SIGNS.includes(p)), .2], [GIBBETS, .35]]) {
    for (const p of items) expected.add(key({ ...p, r }));
  }
  for (const f of FENCES) {
    if (way.WAY_FENCES.includes(f)) continue; // wayside.js lists its own posts
    const pts = f.points.map(point);
    for (let i = 0; i < pts.length - 1; i++) {
      if (cursed.CURSED_FENCES.includes(f) || out.OUT_FENCES.includes(f)) {
        const a = pts[i], b = pts[i+1], n = Math.ceil(distance(a,b)/.8);
        for (let j=0;j<n;j++) expected.add(key({x:a.x+(b.x-a.x)*j/n,z:a.z+(b.z-a.z)*j/n,r:.3}));
        expected.add(key({...b,r:.3}));
        continue;
      }
      if (f.gaps.includes(i)) continue;
      const a = pts[i], b = pts[i + 1];
      let prev = a;
      for (let j = 0; j <= 3; j++) {
        const lerp = (x, y) => Number((x + (y - x) * j / 3).toFixed(1));
        const p = { x: lerp(a.x, b.x), z: lerp(a.z, b.z), r: .3 };
        assert.ok(distance(prev, p) <= 1.25);
        expected.add(key(p));
        prev = p;
      }
    }
  }
  const own = SOLID.filter((p) => !way.WAY_SOLID.includes(p));
  assert.equal(own.length, expected.size);
  assert.deepEqual(new Set(own.map(key)), expected);
});

test('road, arena, town, scenery and encounter clearances', () => {
  for (const p of SOLID) {
    if (distance(p, gallows) < 60) assert.ok(road(p) - p.r >= 4);
    if (p.r === .3) continue; // Panels share joints.
    for (const o of SOLID) if (o !== p) assert.ok(distance(p, o) >= p.r + o.r + .1);
  }
  for (const p of [...SOLID, ...BONES, ...posts.filter(o => o.state === 'fallen')]) {
    const r = p.r ?? 0;
    assert.ok(road(p) >= (p.x === 3.5 && p.z === -186 || p.x === 5 && p.z === -188 ? r : 3.2 + r) && distance(p, gallows) >= 37 + r);
    const inTown = distance(p, town) < town.r + r;
    if (inTown) assert.ok([...standing, SIGNS.find(s => s.id === 'gate')].some(o => !distance(p, o)));
    for (const o of [...CAMPS, ...SPAWNS]) assert.ok(distance(p, o) >= (cursed.CURSED_SPAWNS.includes(o) || p.z < CURSED_Z ? 1 : 6) + r, o.id);
    for (const o of circles) assert.ok(clearance(p, o) >= r + .2);
    for (const o of BUILDINGS) assert.ok(clearance(p, o) >= r + (inTown ? 2 : .2), o.id);
  }
});

// Sweep the whole step so a pair of free grid points cannot hide a clipped trunk.
function cutsObstacle(a, b, o) {
  if (!o.w) {
    const dx = b.x - a.x, dz = b.z - a.z;
    const t = Math.max(0, Math.min(1, ((o.x - a.x) * dx + (o.z - a.z) * dz) / (dx * dx + dz * dz)));
    return Math.hypot(o.x - a.x - dx * t, o.z - a.z - dz * t) < o.r + .85;
  }
  // Clip against the same expanded local rectangle as world.collide.
  const start = local(a, o), end = local(b, o);
  let lo = 0, hi = 1;
  for (const [i, half] of [[0, o.w / 2 + .85], [1, o.d / 2 + .85]]) {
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

test('a horse can ride from the crossing to every exact centre on a 1 m grid', () => {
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
  for (const p of [...POIS, ...SPAWNS, ...CAMPS, ...places]) {
    const corners = [Math.floor(p.x), Math.ceil(p.x)].flatMap(x =>
      [Math.floor(p.z), Math.ceil(p.z)].map(z => ({ x, z })));
    assert.ok(corners.some(a => seen[index(a.x, a.z)] &&
      (!distance(a, p) || !solids.some(o => cutsObstacle(a, p, o)))), p.id ?? p.name);
  }
});

test('known road obstruction at the central pass', t => {
  const blocked = SOLID.filter(p => road(p) < .85 + p.r);
  if (blocked.length) t.diagnostic('Horse clips road furniture ' + JSON.stringify(blocked));
  assert.ok(blocked.every(p => p.x === 3.5 && p.z === -186));
});
