import test from 'node:test';
import assert from 'node:assert/strict';
import { FOOT, HORSE, callHorse, jumpMount, newFoot, newHorse, startRoll, stepFoot, stepHorse, wrap } from './move.js';
import { Guide } from './nav.js';

const DT = 1 / 60;
const run = (seconds, step) => { for (let t = 0; t < seconds; t += DT) step(t); };

// The top of the gallows hill is open ground.
const OPEN = [125, -85];

test('a man reaches full speed almost at once and stops almost at once', () => {
  const p = newFoot(...OPEN);
  run(0.2, () => stepFoot(p, 1, 0, DT));
  assert.ok(Math.hypot(p.vx, p.vz) > FOOT.speed * 0.98);
  run(0.15, () => stepFoot(p, 0, 0, DT));
  assert.ok(Math.hypot(p.vx, p.vz) < 0.01);
});

test('a diagonal is not faster', () => {
  const p = newFoot(...OPEN);
  run(0.5, () => stepFoot(p, 1, 1, DT));
  assert.ok(Math.hypot(p.vx, p.vz) <= FOOT.speed + 1e-6);
});

test('a roll covers its distance, mostly early, and cannot be spammed', () => {
  const p = newFoot(...OPEN), x = p.x;
  assert.ok(startRoll(p, 1, 0));
  assert.ok(!startRoll(p, 1, 0));
  run(FOOT.roll.time / 2, () => stepFoot(p, 0, 0, DT));
  const half = p.x - x;
  run(FOOT.roll.time / 2 + DT, () => stepFoot(p, 0, 0, DT));
  assert.ok(half / FOOT.roll.dist > 0.55, `first half covers ${half}`);
  assert.ok(Math.abs(p.x - x - FOOT.roll.dist) < 0.5, `rolled ${p.x - x}`);
  assert.ok(!startRoll(p, 1, 0), 'needs a breath first');
  run(FOOT.roll.rest + DT, () => stepFoot(p, 0, 0, DT));
  assert.ok(startRoll(p, 1, 0));
});

test('a horse builds up speed, turns wide at a gallop and tight at a walk', () => {
  const h = newHorse(...OPEN);
  h.face = Math.PI;
  run(1, () => stepHorse(h, 0, -1, false, DT));
  assert.ok(h.v > 4 && h.v < HORSE.gallop * 0.75, `after a second: ${h.v}`);
  const turn = (v) => { const q = newHorse(...OPEN); q.v = v; const a = q.face; stepHorse(q, 1, 0, false, DT); return Math.abs(wrap(q.face - a)); };
  assert.ok(turn(1) > turn(HORSE.gallop) * 1.7);
});

test('asked to turn back at a gallop, the horse skids first', () => {
  const h = newHorse(...OPEN);
  h.v = HORSE.gallop;
  let skidded = false;
  run(1.6, () => { stepHorse(h, 0, -1, false, DT); skidded ||= h.skid; });
  assert.ok(skidded);
  assert.ok(Math.abs(wrap(h.face - Math.PI)) < 0.2, 'and still comes round');
});

test('a whistled horse arrives and stays', () => {
  const h = newHorse(OPEN[0] + 30, OPEN[1] + 6);
  const me = newFoot(...OPEN), guide = new Guide(0.9);
  run(9, () => callHorse(h, me, guide, DT));
  assert.ok(Math.hypot(h.x - OPEN[0], h.z - OPEN[1]) < 2.5, `stopped ${Math.hypot(h.x - OPEN[0], h.z - OPEN[1])} m away`);
  assert.ok(h.v < 0.5);
});

test('a called horse keeps beside a running man', () => {
  const me = newFoot(...OPEN), h = newHorse(OPEN[0] - 6, OPEN[1] + 3), guide = new Guide(0.9);
  run(1.5, () => { stepFoot(me, 1, 0, DT); callHorse(h, me, guide, DT); });
  run(3, () => {
    stepFoot(me, 1, 0, DT);
    assert.ok(callHorse(h, me, guide, DT) < HORSE.reach + 1);
  });
});

test('a zero or backwards time step never breaks a position', () => {
  const p = newFoot(...OPEN), h = newHorse(...OPEN);
  for (const dt of [0, -0.01]) {
    stepFoot(p, 0, 0, dt);
    stepHorse(h, 1, 0, true, dt);
    callHorse(h, p, new Guide(0.9), dt);
  }
  assert.ok([p.x, p.z, p.vx, h.x, h.z, h.v, h.lean].every(Number.isFinite));
});

test('a timed gallop jump clears a fence at different frame rates', () => {
  for (const hz of [20, 30, 60, 120]) {
    const ride = (jump) => {
      const h = newHorse(-130, 32);
      h.face = Math.PI / 2;
      h.v = HORSE.gallop;
      if (jump) assert.ok(jumpMount(h));
      for (let i = 0; i < hz; i++) stepHorse(h, 1, 0, false, 1 / hz);
      return h;
    };
    assert.ok(ride(false).x < -124);
    const h = ride(true);
    assert.ok(h.x > -121);
    assert.equal(h.jump, 0);
    assert.equal(jumpMount(h), false);
    run(0.3, () => stepHorse(h, 1, 0, false, DT));
    assert.ok(jumpMount(h));
  }
});

test('a jumping horse keeps its momentum and cannot jump again in midair', () => {
  const h = newHorse(...OPEN);
  h.v = HORSE.gallop;
  jumpMount(h);
  run(0.4, () => stepHorse(h, 0, 1, false, DT));
  const start = h.z;
  assert.equal(jumpMount(h), false);
  run(0.2, () => stepHorse(h, 0, -1, false, DT));
  assert.equal(h.face, 0);
  assert.ok(h.z > start + 2);
  assert.equal(h.v, HORSE.gallop);
});
