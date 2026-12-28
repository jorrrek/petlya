import test from 'node:test';
import assert from 'node:assert/strict';
import { rusty } from '../shared/forge.js';
import { DUEL } from '../shared/mercy.js';
import { CURSED_Z } from '../shared/world.js';
import { strike } from './duel.js';

const fighter = id => ({ id, build: rusty(), s: [0, CURSED_Z - 1, ...Array(9).fill(0), 100] });
const hit = (p, q, by = 'blade') => strike(p, q, { by, step: 0 }, 1, 0);

test('both fighters must be alive, beyond the line and on opposing sides', () => {
  const p = fighter(1), q = fighter(2);
  assert.ok(hit(p, q).dmg > 0);
  assert.equal(hit(p, p), null);
  for (const who of [p, q]) {
    who.s[1] = CURSED_Z;
    assert.equal(hit(p, q), null);
    who.s[1]--;
    who.s[11] = 0;
    assert.equal(hit(p, q), null);
    who.s[11] = 100;
  }
  p.team = q.team = new Set([p, q]);
  assert.equal(hit(p, q), null);
});

for (const by of ['blade', 'gun']) test(by + ' has a hard reach limit', () => {
  const p = fighter(1), q = fighter(2);
  q.s[0] = DUEL.reach[by];
  assert.ok(hit(p, q, by).dmg > 0);
  q.s[0] += 0.01;
  assert.equal(hit(p, q, by), null);
});

test('heavy strikes cap both damage and the resulting scar', () => {
  const p = fighter(1), q = fighter(2);
  assert.equal(hit(p, q).scar, 0);
  p.build.blade.power = 10;
  const blow = strike(p, q, { by: 'blade', charge: 1 }, 1, 0);
  assert.equal(blow.dmg, 42);
  assert.equal(blow.scar, 12.6);
  assert.equal(blow.push, DUEL.push);
});
