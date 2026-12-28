import test from 'node:test';
import assert from 'node:assert/strict';
import { HORSE, newHorse, wrap } from './move.js';
import { idleSteed, newMind, rideSteed } from './steed.js';
import { collide, rng } from './world.js';

const DT = 1/60, OPEN = [125, -85], DOWN = { x: 0, z: 1 }, LOOSE = { x: 0, z: 0 };
function rider(x = OPEN[0], z = OPEN[1]) {
  const h = newHorse(x, z), m = newMind(), said = [];
  const run = (seconds, cmd, sense = {}) => { for (let i = 0; i < seconds * 60; i++) rideSteed(h, m, cmd, sense, DT, (w) => said.push(w)); };
  return { h, m, said, run };
}

test('with loose reins the horse slows through its gaits and stands within two and a half seconds', () => {
  const { h, run } = rider();
  run(2, DOWN);
  assert.ok(h.v > 9);
  run(0.8, LOOSE);
  assert.ok(h.v > 3, 'not nailed to the spot');
  run(1.7, LOOSE);
  assert.equal(h.v, 0);
});

test('it goes where it is told: a quarter turn at a gallop within a second and a quarter, a full one within two', () => {
  for (const [cmd, way, time] of [[{ x: 1, z: 0 }, Math.PI / 2, 1.25], [{ x: 0, z: -1 }, Math.PI, 2]]) {
    const { h, run } = rider();
    run(2, DOWN);
    run(time, cmd);
    assert.ok(Math.abs(wrap(h.face - way)) < 0.2, `${h.face}`);
  }
});

test('a pack at its heels does not take the reins out of the hands', () => {
  const { h, said, run } = rider(), threats = [0, 1, 2].map((i) => ({ x: OPEN[0] + i, z: OPEN[1] + 9, k: 1.6 }));
  run(1, LOOSE, { threats });
  assert.equal(h.v, 0);
  run(1, DOWN, { threats });
  assert.ok(Math.abs(wrap(h.face)) < 0.1);
  assert.deepEqual(said, []);
});

test('a tap of the reins only leans it that way, a held one brings it round smoothly', () => {
  for (const [time, least, most] of [[0.08, 0, 0.2], [0.3, 0.2, 0.9]]) {
    const { h, run } = rider();
    run(2.5, DOWN);
    run(time, { x: 1, z: 0 });
    run(0.8, LOOSE);
    assert.ok(h.face >= least && h.face < most, `${time}: ${h.face}`);
  }
  const { h, run } = rider();
  run(2.5, DOWN);
  let was = 0;
  for (let i = 0; i < 60; i++) { const f = h.face; run(DT, { x: 1, z: 0 }); const spin = wrap(h.face - f) / DT; assert.ok(Math.abs(spin - was) < 0.25, 'no jerk'); was = spin; }
});

test('a short push sets a walk, a longer one a trot, a held one a gallop', () => {
  const { h, run } = rider();
  run(0.18, DOWN);
  assert.ok(h.v > 0 && h.v <= 2.6);
  run(0.4, DOWN);
  assert.ok(h.v <= HORSE.trot);
  run(1.5, LOOSE);
  assert.equal(h.v, 0);
  run(2.5, DOWN);
  assert.equal(h.v, HORSE.gallop);
});

test('a pull against the run reins it in, and it stays there', () => {
  const { h, run } = rider();
  run(2, DOWN);
  let least = h.v;
  for (let i = 0; i < 60 && least > 2; i++) { run(DT, { x: 0, z: -1 }); least = h.v; }
  run(1.5, LOOSE);
  assert.ok(h.v < 1);
});

test('spurs cost breath, and a blown horse gallops no faster than it can', () => {
  const { h, m, said, run } = rider(0, 0);
  const at = (seconds) => { for (let i = 0; i < seconds * 60; i++) { Object.assign(h, { x: OPEN[0], z: OPEN[1] }); rideSteed(h, m, { ...DOWN, spur: true }, {}, DT, (w) => said.push(w)); } };
  at(4);
  assert.equal(h.v, HORSE.spur);
  at(8);
  assert.ok(said.includes('blown'));
  assert.ok(h.v <= HORSE.gallop + 0.1);
});

test('left alone with something terrible it runs from it; driven at it, it rears', () => {
  const threats = [{ x: OPEN[0], z: OPEN[1] + 5, k: 2.8 }];
  const bolt = rider();
  bolt.run(3, LOOSE, { threats });
  assert.ok(bolt.h.z < OPEN[1] - 4);
  const pushed = rider();
  for (let i = 0; i < 240 && !pushed.said.length; i++) { Object.assign(pushed.h, { x: OPEN[0], z: OPEN[1] }); rideSteed(pushed.h, pushed.m, DOWN, { threats }, DT, (w) => pushed.said.push(w)); }
  assert.deepEqual(pushed.said, ['rear']);
});

test('it finds its own way: seldom stands against something on sixty rides across the county', () => {
  const r = rng(4);
  let slow = 0, all = 0;
  for (let k = 0; k < 60; k++) {
    const q = { x: (r() - 0.5) * 560, z: (r() - 0.5) * 560 };
    collide(q, 1.2);
    const h = newHorse(q.x, q.z), m = Object.assign(newMind(), { jig: k });
    let a = r() * 6.28;
    h.face = a;
    for (let i = 0; i < 900; i++) {
      if (Math.max(Math.abs(h.x), Math.abs(h.z)) > 275) a = Math.atan2(-h.x, -h.z);
      rideSteed(h, m, { x: Math.sin(a), z: Math.cos(a) }, {}, DT);
      assert.ok(Number.isFinite(h.x + h.z + h.v + h.face + m.nerve + m.wind));
      if (i > 150) { all++; if (h.v < 3) slow++; }
    }
  }
  // The rider here never steers: he leans into a wall or a corner for the whole ride. Measured 4 to 8.3 % over six seeds before the reins were tightened.
  assert.ok(slow / all < 0.09, `slow for ${(slow / all * 100).toFixed(1)}% of the time`);
});

test('without a rider it stays about, and comes after an owner who has walked off', () => {
  const h = newHorse(...OPEN), m = newMind(), home = { x: OPEN[0], z: OPEN[1] };
  for (let i = 0; i < 60 * 40; i++) idleSteed(h, m, home, {}, DT);
  assert.ok(Math.hypot(h.x - home.x, h.z - home.z) < 20);
  home.x += 28;
  for (let i = 0; i < 60 * 12; i++) idleSteed(h, m, home, {}, DT);
  assert.ok(Math.hypot(h.x - home.x, h.z - home.z) < 20);
  assert.ok(Math.abs(wrap(h.face)) <= Math.PI);
});
