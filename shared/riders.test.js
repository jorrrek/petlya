import test from 'node:test';
import assert from 'node:assert/strict';
import { ACT, FOES } from './foes.js';
import { Realm } from './realm.js';
import { RUST } from './arsenal.js';
import { wrap } from './move.js';
import { rng } from './world.js';

function arena(kinds, seed = 1) {
  const events = [], realm = new Realm({ rand: rng(seed), say: (e) => events.push(e) }), pack = { members: [] };
  const p = { id: 1, x: 125, z: -85, vx: 0, vz: 0, build: RUST, down: false };
  realm.players.set(1, p);
  return { realm, p, events, foes: kinds.map((k, i) => realm.spawn(k, p.x + 18 + 3 * i, p.z, pack)) };
}

test('a horse turns in an arc and never jumps, and both riders attack a standing man', () => {
  for (let seed = 1; seed <= 6; seed++) {
    const { realm, events, foes } = arena(['rider', 'raider'], seed);
    for (let i = 0; i < 600; i++) {
      const was = foes.map((f) => ({ way: f.way, x: f.x, z: f.z }));
      realm.step(0.05);
      foes.forEach((f, j) => {
        assert.ok(Math.abs(wrap(f.way - was[j].way)) <= 3.2 * 0.05 + 1e-9);
        assert.ok(Math.hypot(f.x - was[j].x, f.z - was[j].z) < 1.4);
        assert.ok(Math.abs(wrap(f.face - f.way)) < 2.11);
      });
    }
    assert.ok(events.filter((e) => e.e === 'heavy').length >= 2);
    assert.ok(events.filter((e) => e.t === 'bullet').length >= 4);
  }
});

test('a broken rider falls and goes on fighting on foot with the same wounds', () => {
  for (const kind of ['rider', 'raider']) {
    const { realm, p, events, foes: [f] } = arena([kind]);
    for (let i = 0; i < 40; i++) realm.step(0.05);
    realm.wound(f, { dmg: 20, poise: 200 }, 1, 0, p);
    assert.equal(f.kind, FOES[kind].thrown);
    assert.equal(f.was, kind);
    assert.equal(f.act, ACT.stagger);
    assert.equal(f.hp, f.max - 20);
    assert.ok(events.some((e) => e.e === 'thrown'));
    for (let i = 0; i < 400; i++) realm.step(0.05);
    assert.ok(f.act >= ACT.none && Number.isFinite(f.x) && f.target === 1);
  }
});
