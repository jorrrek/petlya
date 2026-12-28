import test from 'node:test';
import assert from 'node:assert/strict';
import { rng } from '../shared/world.js';
import { levelOf } from '../shared/tree.js';
import { Loot } from './loot.js';

function setup(rand = rng(173)) {
  const p = { id: 1, name: 'A', s: Array(12).fill(0) };
  const loot = new Loot({ rand, realm: { now: 0, how: { h: 'blade' } }, clock: () => 100,
    players: new Map([[1, p]]), all() {}, send() {}, keep() {} });
  Object.defineProperty(loot, 'day', { value: 7 });
  loot.serial = 1;
  loot.arrive(p, {});
  function kill(kind = 'gunman', elite = false) {
    loot.drops.clear();
    loot.fallen({ kind, elite, x: 0, z: 0 }, p);
    for (const d of loot.drops.values()) if (d.item) return d.item;
  }
  return { p, loot, kill };
}

for (const level of [0, 18]) test('daytime gunman drops at level ' + level, () => {
  const { p, kill } = setup();
  p.own.xp = level ? 10000 : 0;
  assert.equal(levelOf(p.own.xp).level, level);
  const n = 100000, counts = [0, 0, 0, 0];
  for (let i = 0; i < n; i++) {
    const item = kill();
    if (item) counts[item.rank - 1]++;
  }
  const rates = counts.map(c => 100 * c / n);
  console.log('gunman level ' + level + ', ' + n + ' kills, ranks 1–4: ' + rates.map(r => r.toFixed(3) + '%').join(', '));
  // Per kill, including the guaranteed drop after fourteen misses.
  const ranges = level ? [[7, 8.7], [2, 3.1], [0.35, 0.8], [0.02, 0.11]]
    : [[9.5, 11], [1.2, 1.8], [0.1, 0.27], [0.003, 0.035]];
  ranges.forEach(([min, max], i) => assert.ok(rates[i] >= min && rates[i] <= max, 'rank ' + (i + 1) + ': ' + rates[i]));
});

test('fourteen misses force a weapon on the next kill and reset pity', () => {
  const { p, kill } = setup(() => 0.8);
  assert.equal(p.own.dry, 8);
  for (const misses of [6, 14]) {
    for (let i = 0; i < misses; i++) assert.equal(kill(), undefined);
    assert.equal(p.own.dry, 14);
    assert.ok(kill());
    assert.equal(p.own.dry, 0);
  }
});

test('elite gunmen drop more weapons and the hangman always drops rank 3 or better', () => {
  const { kill } = setup();
  let weapons = 0;
  for (let i = 0; i < 5000; i++) if (kill('gunman', true)) weapons++;
  assert.ok(weapons >= 2600 && weapons <= 2900);
  for (let i = 0; i < 500; i++) assert.ok(kill('hangman').rank >= 3);
});

test('death reports while alive or repeated never charge losses, waits defers burial', () => {
  for (const waits of [true, false]) {
    const { p, loot } = setup();
    let calls = 0;
    loot.waits = () => { calls++; return waits; };
    p.own.goods.hide = 10;
    p.s[11] = 10;
    const report = () => loot.hear(p, { t: 'died' });
    report();
    assert.equal(calls, 0);
    p.s[11] = 0;
    report();
    report();
    assert.equal(calls, 1);
    assert.equal(loot.graves.size, waits ? 0 : 1);
    assert.equal(p.own.goods.hide, waits ? 10 : 5);
  }
});

test('digger lowers losses one step, never below half the goods', () => {
  for (const digger of [true, false]) {
    const { loot, p } = setup();
    if (digger) p.own.perks = ['hide', 'edge', 'slack', 'digger'];
    p.own.bag.push(loot.weapon('gunman', { x: 0, z: 0 }, 0, 'gun'));
    for (let death = 1; death <= 4; death++) {
      p.own.goods.hide = 9;
      loot.died(p);
      assert.equal(p.own.goods.hide, death <= (digger ? 2 : 1) ? 4 : 0);
      assert.equal(p.own.bag.length, death < (digger ? 4 : 3) ? 1 : 0);
    }
  }
});
