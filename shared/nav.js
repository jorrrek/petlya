import { EDGE, collide } from './world.js';

const probe = { x: 0, z: 0 };
function hit(x, z, r) {
  probe.x = x;
  probe.z = z;
  return collide(probe, r);
}

// A disc around the midpoint covers the entire sweep, including the
// square expansion used by collide for walls. Split only uncertain spans.
function sweep(x, z, dx, dz, half, r) {
  if (!hit(x, z, r + half)) return true;
  if (half < 0.00001 || hit(x, z, r)) return false;
  dx *= 0.5;
  dz *= 0.5;
  return sweep(x - dx, z - dz, dx, dz, half / 2, r) &&
         sweep(x + dx, z + dz, dx, dz, half / 2, r);
}

export function clearWay(ax, az, bx, bz, radius) {
  if (Math.max(Math.abs(ax), Math.abs(az), Math.abs(bx), Math.abs(bz)) > EDGE) return false;
  const dx = bx - ax, dz = bz - az;
  const len = Math.sqrt(dx * dx + dz * dz);
  // Keep probe radii within the world's neighbouring collision buckets.
  const n = Math.max(1, Math.ceil(len / 10));
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n;
    if (!sweep(ax + dx * t, az + dz * t, dx / (2 * n), dz / (2 * n), len / (2 * n), radius)) return false;
  }
  return true;
}

const W = EDGE * 2 + 1, N = W * W;
const index = (x, z) => (z + EDGE) * W + x + EDGE;
const X = i => i % W - EDGE;
const Z = i => Math.floor(i / W) - EDGE;
const small = new Uint8Array(N), large = new Uint8Array(N);
const BLOCK = 1, TIGHT = 2, FREE = 3, OPEN = 4;

// An OPEN centre covers half of every incident edge.
function cell(grid, x, z) {
  if (Math.abs(x) > EDGE || Math.abs(z) > EDGE) return BLOCK;
  const id = index(x, z);
  if (grid[id]) return grid[id];
  const r = grid === small ? 0.45 : 0.9;
  const left = x & ~7, top = z & ~7;
  const empty = !hit(left + 3.5, top + 3.5, r + 5.66);
  for (let b = Math.max(-EDGE, top); b <= Math.min(EDGE, top + 7); b++) {
    for (let a = Math.max(-EDGE, left); a <= Math.min(EDGE, left + 7); a++) {
      grid[index(a, b)] = empty || !hit(a, b, r + 0.71) ? OPEN :
        !hit(a, b, r + 0.15) ? FREE : hit(a, b, r) ? BLOCK : TIGHT;
    }
  }
  return grid[id];
}

function nearest(grid, x, z, r, blocked) {
  const cx = Math.round(x), cz = Math.round(z);
  if (cell(grid, cx, cz) !== BLOCK && (blocked || clearWay(x, z, cx, cz, r))) return index(cx, cz);
  let best = -1, dist = 16;
  for (let b = Math.ceil(z - 4); b <= z + 4; b++) {
    for (let a = Math.ceil(x - 4); a <= x + 4; a++) {
      const d = (a - x) ** 2 + (b - z) ** 2;
      if (d > dist || cell(grid, a, b) === BLOCK) continue;
      if (!blocked && !clearWay(x, z, a, b, r)) continue;
      best = index(a, b);
      dist = d;
    }
  }
  return best;
}

// One indexed binary heap, reused for synchronous searches. Negative
// stamps mark closed nodes, positive stamps mark the current frontier.
const stamp = new Int32Array(N), parent = new Int32Array(N);
const cost = new Float64Array(N), score = new Float64Array(N);
const heap = new Int32Array(N + 1), slot = new Int32Array(N);
let generation = 0, size = 0;

function put(i, id) {
  heap[i] = id;
  slot[id] = i;
}

function offer(id, prev, g, dx, dz) {
  let i = stamp[id] === generation ? slot[id] : ++size;
  stamp[id] = generation;
  parent[id] = prev;
  cost[id] = g;
  // Slightly weight octile distance to avoid flooding open ground.
  score[id] = g + 1.08 * (Math.max(dx, dz) + (Math.SQRT2 - 1) * Math.min(dx, dz));
  while (i > 1 && score[heap[i >> 1]] > score[id]) {
    put(i, heap[i >> 1]);
    i >>= 1;
  }
  put(i, id);
}

function pop() {
  const id = heap[1], last = heap[size--];
  stamp[id] = -generation;
  let i = 1;
  while (2 * i <= size) {
    let j = 2 * i;
    if (j < size && score[heap[j + 1]] < score[heap[j]]) j++;
    if (score[heap[j]] >= score[last]) break;
    put(i, heap[j]);
    i = j;
  }
  put(i, last);
  return id;
}

// Cache undirected edges at the class radius. A smaller body can still
// take an edge that failed the class test.
const smallEdges = new Uint8Array(N), largeEdges = new Uint8Array(N);
function passable(grid, id, next, r) {
  const edges = grid === small ? smallEdges : largeEdges;
  const lo = Math.min(id, next), delta = Math.abs(id - next);
  const bit = delta === 1 ? 1 : delta === W ? 2 : delta < W ? 4 : 8;
  if (edges[lo] & bit) return true;
  const radius = grid === small ? 0.45 : 0.9;
  if (!(edges[lo] & (bit << 4))) {
    if (clearWay(X(id), Z(id), X(next), Z(next), radius)) {
      edges[lo] |= bit;
      return true;
    }
    edges[lo] |= bit << 4;
  }
  return r < radius && clearWay(X(id), Z(id), X(next), Z(next), r);
}

function search(grid, start, goal, r, budget) {
  if (++generation > 0x7fffffff) {
    stamp.fill(0);
    generation = 1;
  }
  size = 0;
  const tx = X(goal), tz = Z(goal);
  offer(start, -1, 0, Math.abs(tx - X(start)), Math.abs(tz - Z(start)));
  while (size) {
    const id = pop();
    if (id === goal) return true;
    const x = X(id), z = Z(id);
    for (let b = z - 1; b <= z + 1; b++) {
      for (let a = x - 1; a <= x + 1; a++) {
        const next = index(a, b);
        if (stamp[next] === -generation) continue;
        const state = cell(grid, a, b);
        if (state === BLOCK) continue;
        const diagonal = a !== x && b !== z;
        const g = cost[id] + (diagonal ? Math.SQRT2 : 1) + (state === TIGHT ? 0.25 : 0);
        if (stamp[next] === generation && cost[next] <= g) continue;
        const dx = Math.abs(tx - a), dz = Math.abs(tz - b);
        if (g + Math.sqrt(dx * dx + dz * dz) > budget) continue;
        if (diagonal && (cell(grid, a, z) === BLOCK || cell(grid, x, b) === BLOCK)) continue;
        if ((state !== OPEN || grid[id] !== OPEN) && !passable(grid, id, next, r)) continue;
        offer(next, id, g, dx, dz);
      }
    }
  }
  return false;
}

export function findPath(ax, az, bx, bz, radius, limit = 90) {
  if (clearWay(ax, az, bx, bz, radius)) return [{ x: bx, z: bz }];
  const grid = radius <= 0.45 ? small : large;
  const snapA = !clearWay(ax, az, ax, az, radius);
  const snapB = !clearWay(bx, bz, bx, bz, radius);
  const start = nearest(grid, ax, az, radius, snapA);
  const goal = nearest(grid, bx, bz, radius, snapB);
  if (start < 0 || goal < 0) return null;
  const path = [];
  if (snapA) {
    ax = X(start);
    az = Z(start);
    path.push({ x: ax, z: az });
  }
  if (snapB) {
    bx = X(goal);
    bz = Z(goal);
  }
  const max = Math.hypot(bx - ax, bz - az) + limit;
  // Allow for grid quantisation, then enforce the limit on the pulled path.
  if (!search(grid, start, goal, radius, max * 1.4 + 3)) return null;
  let n = 0;
  for (let i = goal; i !== -1; i = parent[i]) heap[++n] = i;
  let length = 0;
  while (n >= 0) {
    let j = 0;
    if (!clearWay(ax, az, bx, bz, radius)) {
      // Bisect long chains before scanning for the last visible bend.
      for (let pass = 0; pass < 2; pass++) {
        const r = pass ? radius : radius + 0.15;
        let lo = 1, hi = n + 1;
        while (hi - lo > 6) {
          const mid = (lo + hi) >> 1;
          if (clearWay(ax, az, X(heap[mid]), Z(heap[mid]), r)) hi = mid;
          else lo = mid + 1;
        }
        for (j = lo; j < hi; j++) {
          if (clearWay(ax, az, X(heap[j]), Z(heap[j]), r)) break;
        }
        if (j <= n) break;
      }
      if (j > n) return null;
    }
    const x = j ? X(heap[j]) : bx, z = j ? Z(heap[j]) : bz;
    length += Math.hypot(x - ax, z - az);
    if (length > max) return null;
    if (x !== ax || z !== az) path.push({ x, z });
    ax = x;
    az = z;
    n = j - 1;
  }
  return path;
}

export class Guide {
  constructor(radius) {
    this.radius = radius;
    this.wait = 0;
    this.path = null;
    this.point = { x: 0, z: 0 };
  }

  steer(x, z, tx, tz, dt) {
    this.wait -= dt;
    const r = this.radius;
    if (clearWay(x, z, tx, tz, r)) {
      this.path = null;
      this.point.x = tx;
      this.point.z = tz;
      return this.point;
    }
    // At exact contact steer along the separating normal until the
    // sweep has clearance, even while waiting for the next search.
    if (hit(x, z, r + 0.00002)) {
      hit(x, z, r + 0.1);
      this.point.x = probe.x;
      this.point.z = probe.z;
      return this.point;
    }
    let p = this.path?.[this.i];
    if (p) {
      const blocked = !clearWay(x, z, p.x, p.z, r);
      if (blocked || Math.hypot(x - p.x, z - p.z) < 0.5) {
        const next = this.path[this.i + 1];
        if (next && clearWay(x, z, next.x, next.z, r)) p = this.path[++this.i];
        else if (blocked || !next) p = null;
      }
    }
    if (this.wait <= 1e-9 && (!p || Math.hypot(tx - this.tx, tz - this.tz) > 1.5)) {
      this.wait = 0.5;
      this.tx = tx;
      this.tz = tz;
      // Reuse the approach if the new target is visible from the last bend.
      const bend = p && this.path[this.path.length - 2];
      if (bend && this.i < this.path.length - 1 && clearWay(bend.x, bend.z, tx, tz, r)) {
        const end = this.path[this.path.length - 1];
        end.x = tx;
        end.z = tz;
      } else {
        this.path = findPath(x, z, tx, tz, r);
        this.i = 0;
        p = this.path?.[0];
      }
    }
    if (p) return p;
    this.point.x = x;
    this.point.z = z;
    return this.point;
  }
}
