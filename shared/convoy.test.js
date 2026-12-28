import test from 'node:test';
import assert from 'node:assert/strict';
import { ROUTES, wagonAt, wagonBlocks } from './convoy.js';
import { HILL } from './hangman.js';
import { CURSED_Z, PLACES, collide, roadDistance } from './world.js';

test('every route keeps to the road, clear of solids, the town and the hill', () => {
  ROUTES.forEach((r, i) => {
    let last = wagonAt(i, 0);
    for (let s = 0; s <= r.length; s += 0.5) {
      const w = wagonAt(i, s);
      assert.ok(roadDistance(w.x, w.z) < 6, `${r.name} ${s}`);
      assert.ok(Math.hypot(w.x - last.x, w.z - last.z) < 0.8);
      assert.ok(Math.hypot(w.x - PLACES.town.x, w.z - PLACES.town.z) > 75 && Math.hypot(w.x - HILL.x, w.z - HILL.z) > 110 && w.z > CURSED_Z);
      for (const b of wagonBlocks(w)) { const p = { x: b.x, z: b.z }; collide(p, 0.9); assert.ok(Math.hypot(p.x - b.x, p.z - b.z) < 0.01, `${r.name} ${s} at ${b.x.toFixed(1)} ${b.z.toFixed(1)}`); }
      last = w;
    }
  });
});
