import test from 'node:test';
import assert from 'node:assert/strict';
import { BUILDINGS, PLACES, collide } from './world.js';
import { RUTS, PUDDLES, STRAW, TRODDEN, PLANKS, WEEDS } from './street.js';

const range = (n, min, max) => assert.ok(n >= min && n <= max, `${n} outside ${min}..${max}`);
const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

function inTown({ x, z }) {
  assert.ok(Number.isInteger(x * 10) && Number.isInteger(z * 10));
  range(distance({ x, z }, PLACES.town), 0, 50);
}

test('street dressing counts and sizes', () => {
  range(RUTS.length, 8, 14);
  range(PUDDLES.length, 14, 24);
  range(STRAW.length, 10, 18);
  range(TRODDEN.length, 12, 24);
  range(PLANKS.length, 14, 30);
  range(WEEDS.length, 40, 80);
  for (const p of PUDDLES) {
    range(p.rx, 0.4, 2.2);
    range(p.rz, 0.4, 2.2);
  }
  for (const p of STRAW) range(p.r, 0.8, 2.6);
  for (const p of TRODDEN) range(p.r, 1.2, 4);
  for (const p of PLANKS) {
    range(p.len, 1.2, 3);
    range(p.w, 0.18, 0.32);
  }
  for (const p of WEEDS) range(p.r, 0.5, 1.8);
});

test('ground patches and boards stay outside buildings', () => {
  for (const p of [...PUDDLES, ...STRAW, ...TRODDEN, ...PLANKS, ...WEEDS]) {
    inTown(p);
    for (const b of BUILDINGS) {
      const dx = p.x - b.x, dz = p.z - b.z, c = Math.cos(b.rot), s = Math.sin(b.rot);
      const x = Math.abs(dx * c - dz * s) - b.w / 2;
      const z = Math.abs(dx * s + dz * c) - b.d / 2;
      // Bound puddles by their larger radius and project boards onto the wall axes.
      if (p.len) {
        const u = Math.abs(Math.cos(p.rot - b.rot)), v = Math.abs(Math.sin(p.rot - b.rot));
        assert.ok(2 * x > p.len * u + p.w * v || 2 * z > p.len * v + p.w * u, b.id);
      } else {
        assert.ok(Math.hypot(Math.max(0, x), Math.max(0, z)) > (p.r ?? Math.max(p.rx, p.rz)), b.id);
      }
    }
  }
});

test('carts clear walls and yard objects along the whole track', () => {
  for (const { points, w } of RUTS) {
    assert.ok(points.length >= 2 && w > 0);
    for (const [x, z] of points) inTown({ x, z });
    for (let i = 1; i < points.length; i++) {
      const [x, z] = points[i - 1], [endX, endZ] = points[i];
      const dx = endX - x, dz = endZ - z, len = Math.hypot(dx, dz);
      range(len, 2, 5);
      // Pad by half the sample spacing to cover both wheels between samples.
      const steps = Math.ceil(len * 10), radius = 0.75 + w / 2 + 0.05;
      for (let j = 0; j <= steps; j++) {
        const p = { x: x + dx * j / steps, z: z + dz * j / steps };
        assert.ok(!collide({ ...p }, radius), `cart at ${p.x}, ${p.z}`);
        for (const weed of WEEDS) assert.ok(distance(p, weed) > radius + weed.r, `weed at ${weed.x}, ${weed.z}`);
      }
    }
  }
});

test('weeds stay off footpaths and the main street', () => {
  for (const weed of WEEDS) {
    for (const p of TRODDEN) assert.ok(distance(weed, p) > weed.r + p.r);
    if (weed.z < 212) assert.ok(Math.abs(weed.x) > 9 + weed.r);
  }
});
