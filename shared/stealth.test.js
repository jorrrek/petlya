import test from 'node:test';
import assert from 'node:assert/strict';
import { RUST, hitPower } from './arsenal.js';
import { Realm } from './realm.js';
import { newFoot, newHorse, stepFoot, stepHorse } from './move.js';
import { AMBUSH, SNEAK_SPEED, senses } from './stealth.js';
import { PROPS } from './world.js';
import { newFighter, stepFighter } from './fighter.js';

function setup() {
  const events = [], realm = new Realm({ rand: () => .5, say: m => events.push(m) });
  const f = realm.spawn('cutter', 125, -85);
  f.face = 0;
  f.pause = 50;
  const p = { ...newFoot(f.x, f.z - 2), id: 8, sneaking: true, build: RUST };
  realm.players.set(p.id, p);
  return { realm, events, p, f, tick(n) { for (let i = 0; i < n; i++) realm.step(.05); } };
}

test('quiet movement on foot and in saddle respects the speed limit', () => {
  const p = newFoot(125, -85), h = newHorse(125, -85);
  p.sneaking = true;
  for (let i = 0; i < 10; i++) {
    stepFoot(p, 0, 1, .05);
    stepHorse(h, 0, 1, true, .05, true);
  }
  assert.equal(p.vz, SNEAK_SPEED);
  assert.equal(h.v, SNEAK_SPEED);
});

test('night, obstacles, sound and facing affect detection', () => {
  const { p, f } = setup();
  p.z = f.z + 10;
  assert.ok(senses(f, p, 10, 0, false) > senses(f, p, 10, 1, false));
  const tree = PROPS.find(o => o.r > .4 && !o.low);
  f.x = p.x = tree.x;
  f.z = tree.z - 3;
  p.z = tree.z + 3;
  assert.equal(senses(f, p, 6, 0, false), 0);
  p.z = f.z - 1.5;
  assert.equal(senses(f, p, 1.5, 0, false), 0);
  p.vz = 1.9;
  assert.ok(senses(f, p, 1.5, 0, false) > 0);
});

test('suspicion builds, fades, then becomes a search at the last known position', () => {
  const { p, f, tick } = setup();
  tick(30);
  assert.equal(p.alert, 0);
  p.z = f.z + 5;
  tick(8);
  assert.ok(p.alert > 0 && p.alert < 1);
  p.z = f.z - 5;
  tick(20);
  assert.equal(p.alert, 0);
  p.z = f.z + 5;
  tick(30);
  assert.equal(f.target, p.id);
  assert.equal(p.alert, 1);
  p.x += 50;
  tick(1);
  assert.equal(p.searching, true);
  assert.ok(f.lastSeen.x < p.x - 45);
  tick(55);
  assert.equal(f.target, null);
  assert.equal(p.alert, 0);
});

test('an unseen player cannot mask a visible player or inherit their alert', () => {
  const { realm, p, f, tick } = setup();
  realm.players.set(2, { ...p, id: 2, sneaking: false, z: f.z + 6 });
  tick(2);
  assert.equal(f.target, 2);
  assert.equal(p.alert, 0);
  realm.players.delete(2);
  tick(2);
  realm.noise(p, 12);
  tick(1);
  assert.equal(f.target, p.id);
  assert.equal(p.alert, 1);
});

test('a rear ambush doubles the first back strike only', () => {
  const { p, f, realm, events, tick } = setup();
  const hit = { by: 'blade', step: 0, back: true };
  tick(1);
  const hp = f.hp;
  realm.hit(p, f.id, hit, 0, 1);
  assert.ok(Math.abs(hp - f.hp - hitPower(p.build, hit).dmg * AMBUSH) < 1e-8);
  realm.hit(p, f.id, hit, 0, 1);
  assert.equal(events.filter(m => m.ambush).length, 1);
});

test('manual sight fires down the indicated line and never snaps to a nearby enemy', () => {
  const me = newFoot(125, -85), f = newFighter(RUST), events = [];
  f.hand = 'gun';
  f.drum.push('hot');
  const rounds = f.drum.length;
  const target = { x: me.x + .7, z: me.z + 6, r: .4, id: 5 };
  for (let i = 0; i < 35; i++) {
    stepFighter(f, me, { x: 0, z: 0, precise: true, aim: { x: 0, z: 1 }, attack: i === 6 },
      [target], 1 / 60, (t, e) => events.push({ t, ...e }));
    if (i < 6) assert.equal(f.drum.length, rounds);
  }
  assert.equal(events.find(m => m.t === 'shot').dx, 0);
  assert.equal(events.some(m => m.t === 'hit'), false);
});
