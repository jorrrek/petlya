import test from 'node:test';
import assert from 'node:assert/strict';
import { RUST } from './arsenal.js';
import { Danger } from './danger.js';
import { PARRY, newFighter, stepFighter, takeBlow } from './fighter.js';
import { ACT, FOES } from './foes.js';
import { newFoot } from './move.js';
import { Realm } from './realm.js';
import { rng } from './world.js';

const DT = 1 / 60, BLOW = { dmg: 20, scar: 5, push: 2, dx: 0, dz: -1, foe: 7 }; // from the south
function hero(hand = 'blade') {
  const f = newFighter(RUST), me = newFoot(125, -85), said = [], emit = (type, e) => said.push([type, e]);
  f.hand = hand;
  const run = (seconds, input = {}, ride = null) => { for (let i = 0; i < Math.round(seconds * 60); i++) stepFighter(f, me, { x: 0, z: 0, ...(i ? {} : input) }, [], DT, emit, ride); };
  return { f, me, said, emit, run, heard: (type) => said.filter(([t]) => t === type).length };
}

test('a blow met in time does nothing, frees the hands and loads a round', () => {
  for (const hand of ['blade', 'gun']) {
    const { f, me, emit, run, heard } = hero(hand);
    run(0.1, { parry: true, aim: { x: 0, z: 1 } });
    assert.equal(f.act, 'parry');
    assert.equal(f.hand, 'blade');
    assert.equal(takeBlow(f, me, BLOW, emit), 'dodged');
    assert.equal(f.hp, 100);
    assert.equal(f.act, null);
    assert.equal(f.drum.length, 1);
    assert.equal(heard('parry'), 1);
  }
});

test('too late, or from behind, it lands', () => {
  const late = hero();
  late.run(PARRY.window + 0.06, { parry: true, aim: { x: 0, z: 1 } });
  assert.equal(takeBlow(late.f, late.me, BLOW, late.emit), 'hurt');
  const back = hero();
  back.run(0.1, { parry: true, aim: { x: 0, z: -1 } });
  assert.equal(takeBlow(back.f, back.me, BLOW, back.emit), 'hurt');
});

test('pressing without end leaves holes, and nobody parries from the saddle', () => {
  const { f, run, heard } = hero();
  let open = 0;
  for (let i = 0; i < 300; i++) { run(DT, { parry: true }); if (f.act === 'parry' && f.t <= PARRY.window) open++; }
  assert.ok(open / 300 < 0.35);
  assert.ok(heard('lower') >= 4);
  const rider = hero();
  rider.run(0.1, { parry: true }, { v: 5 });
  assert.notEqual(rider.f.act, 'parry');
});

test('a bullet can be turned aside too, but says so', () => {
  const { f, me, said, emit, run } = hero(), danger = new Danger();
  run(0.05, { parry: true, aim: { x: 0, z: 1 } });
  danger.shoot({ f: 7, x: me.x, z: me.z + 3, dx: 0, dz: -1, v: 40, far: 20, dmg: 9 });
  for (let i = 0; i < 8; i++) danger.fly(DT, f, me, emit);
  assert.equal(f.hp, 100);
  assert.ok(said.find(([t]) => t === 'parry')[1].shot);
});

test('whoever is parried staggers, once, and only while striking; the big ones stand', () => {
  for (const kind of ['cutter', 'dead', 'coyote', 'brute']) {
    const realm = new Realm({ rand: rng(3) }), p = { id: 1, x: 125, z: -85, vx: 0, vz: 0, build: RUST };
    realm.players.set(1, p);
    const f = realm.spawn(kind, 125, -83.5), hit = () => realm.hit(p, f.id, { by: 'blade', parry: true }, 0, 1);
    f.hidden = false;
    f.act = ACT.none;
    assert.equal(hit(), false, 'he does nothing');
    f.act = ACT.strike;
    f.strike = FOES[kind].strikes[0];
    f.t = f.wind + 0.05;
    assert.equal(hit(), true);
    assert.equal(f.act === ACT.stagger, kind !== 'brute', kind);
    f.act = ACT.strike;
    assert.equal(hit(), false, 'once');
  }
});
