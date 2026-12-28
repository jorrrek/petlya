import test from 'node:test';
import assert from 'node:assert/strict';
import { ACT } from '../shared/foes.js';
import { Realm } from '../shared/realm.js';
import { CONVOY, GUARD, ROUTES } from '../shared/convoy.js';
import { rng } from '../shared/world.js';
import { Convoy } from './convoy.js';

function setup() {
  const said = [], sent = [], laid = [], people = new Map(), realm = new Realm({ rand: rng(5) });
  const loot = { at: (p) => ({ x: p.s[0], z: p.s[1] }), lay: (d) => laid.push(d), weapon: (from, at, luck, hand, least) => ({ from, least }), luckOf: () => 0 };
  const growth = { heirs: (f, by) => (by ? [people.get(by.id)] : []), earn() {} };
  const convoy = new Convoy({ realm, loot, growth, players: people, rand: rng(3), all: (m) => said.push(m), send: (p, m) => sent.push([p.id, m]) });
  realm.fallen = (f, by) => convoy.fallen(f, by);
  const join = (id, x, z) => {
    const p = { id, key: 'k' + id, s: [x, z, 0, 0, 0, 0, 0, 0, 0, 0, 0, 100] };
    people.set(id, p);
    realm.players.set(id, { id, x, z, vx: 0, vz: 0, down: false });
    return p;
  };
  const run = (seconds) => { for (let i = 0; i < seconds * 20; i++) { realm.step(0.05); convoy.step(0.05); } };
  return { realm, convoy, join, run, said, sent, laid };
}

test('sets out by itself, keeps its guard together and leaves at the end of the road', () => {
  const { convoy, join, run } = setup();
  join(1, 200, 250);
  run(CONVOY.first + 1);
  assert.ok(convoy.now);
  run(40);
  assert.ok(convoy.now.s > 60);
  for (const f of convoy.now.pack.members) assert.ok(Math.hypot(f.x - convoy.now.at.x, f.z - convoy.now.at.z) < 16, f.kind);
  run(ROUTES[convoy.now.route].length / CONVOY.speed);
  assert.equal(convoy.now, null);
});

test('stops for a fight, opens when the guard is dead, and only a fighter takes a share, once', () => {
  const { realm, convoy, join, run, laid, sent } = setup(), a = join(1, 250, 250), b = join(2, 250, 250);
  assert.ok(convoy.start(0, 60));
  run(2);
  const q = realm.players.get(1), stand = (p) => { p.s[0] = convoy.now.at.x + 1; p.s[1] = convoy.now.at.z - 2; };
  stand(a);
  Object.assign(q, { x: a.s[0] + 8, z: a.s[1] + 8 });
  run(1);
  assert.equal(convoy.now.state, 'stands');
  convoy.hear(a, { t: 'cargo' });
  assert.equal(laid.length, 0);
  for (const f of [...convoy.now.pack.members]) realm.die(f, 0, 1, q);
  run(0.1);
  assert.equal(convoy.now.state, 'open');
  stand(b);
  convoy.hear(b, { t: 'cargo' });
  assert.equal(laid.length, 0);
  convoy.hear(a, { t: 'cargo' });
  assert.equal(laid.length, 7);
  assert.equal(laid[0].item.least, 2);
  convoy.hear(a, { t: 'cargo' });
  assert.equal(laid.length, 7);
  assert.ok(sent.some(([id, m]) => id === 1 && m.t === 'share'));
  Object.assign(q, { x: 250, z: 250 });
  run(CONVOY.open + 1);
  assert.equal(convoy.now, null);
  assert.equal(realm.blocks.length, 0);
});

test('does not appear in front of anybody', () => {
  const { convoy, join } = setup();
  join(1, ...ROUTES[1].points[0]);
  assert.equal(convoy.start(1), false);
  assert.ok(convoy.start(0));
  assert.equal(convoy.now.pack.members.length, GUARD.length);
  assert.ok(convoy.now.pack.members.every((f) => f.act !== ACT.dead));
});
