import test from 'node:test';
import assert from 'node:assert/strict';
import { BUILDINGS, PROPS, collide, ray } from './world.js';

test('a bullet stops at a trunk and at a wall, and flies free past them', () => {
  const tree = PROPS.find((o) => o.r > 0.4);
  const near = ray(tree.x - 6, tree.z, 1, 0, 30);
  assert.ok(near <= 6 - tree.r + 1e-6);
  const b = BUILDINGS.find((o) => o.id === 'saloon');
  const d = ray(b.x + 14, b.z, -1, 0, 40), p = { x: b.x + 14 - d + 0.05 - 0.1, z: b.z };
  assert.ok(d < 14 && d > 5, String(d));
  assert.ok(collide(p, 0.01), 'the bullet ended inside the wall');
  for (let i = 0; i < 400; i++) {
    // Every point on the way to the hit must be outside of everything.
    const a = i * 0.7, x = Math.sin(i * 12.3) * 250, z = Math.cos(i * 7.1) * 250, dx = Math.sin(a), dz = Math.cos(a);
    if (collide({ x, z }, 0.001)) continue;
    const far = ray(x, z, dx, dz, 26);
    for (let t = 0.2; t < far - 0.05; t += 0.2) assert.ok(!collide({ x: x + dx * t, z: z + dz * t }, 0), `${x} ${z} ${a} ${t} ${far}`);
  }
});
