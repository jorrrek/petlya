import test from 'node:test';
import assert from 'node:assert/strict';
import { ACT } from '../shared/foes.js';
import { HILL } from '../shared/hangman.js';
import { Realm } from '../shared/realm.js';
import { PLACES, rng } from '../shared/world.js';
import { Wild } from './wild.js';

const gap = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

function setup(seed = 17) {
  const realm = new Realm({ rand: rng(seed + 1) });
  const wild = new Wild(realm, rng(seed));
  const p = { id: 1, x: -150, z: 0, vx: 0, vz: 0 };
  realm.players.set(p.id, p);
  function advance(seconds) {
    for (let i = 0; i < seconds * 2; i++) {
      realm.now += 0.5;
      wild.step(0.5, realm.now);
    }
  }
  return { realm, wild, p, advance };
}

test('passing company arrives within 40 seconds and disappears when far away', () => {
  for (let seed = 1; seed <= 32; seed++) {
    const { realm, wild, p, advance } = setup(seed);
    wild.spots = []; // no camps or regular patrols
    while (!realm.foes.size && realm.now < 40) advance(0.5);
    assert.ok(realm.foes.size >= 2);
    assert.ok(wild.spots[0].passing);
    for (const f of realm.foes.values()) {
      assert.ok(gap(f, p) >= 40 && gap(f, p) <= 85);
      assert.ok(gap(f, PLACES.town) >= 75);
    }
    p.x = 200;
    advance(1);
    assert.equal(realm.foes.size, 0);
    assert.equal(wild.spots.length, 0);
  }
});

test('no passing company or hunts within 90 m of town', () => {
  for (const offset of [0, 50, 89]) {
    const { realm, wild, p, advance } = setup();
    wild.spots = [];
    Object.assign(p, { x: PLACES.town.x + offset, z: PLACES.town.z, hunted: true });
    advance(120);
    assert.equal(realm.foes.size, 0);
  }
});

test('only a marked player attracts a targeted band of hunters', () => {
  for (const hunted of [true, false]) {
    const { realm, wild, p, advance } = setup();
    wild.spots = [];
    p.hunted = hunted;
    const hunters = () => [...realm.foes.values()].filter(f => f.hunts);
    advance(59.5);
    assert.equal(hunters().length, 0);
    advance(0.5);
    const band = hunters();
    if (!hunted) assert.equal(band.length, 0);
    else {
      assert.ok([3, 4].includes(band.length));
      for (const f of band) {
        assert.equal(f.target, p.id);
        assert.ok(['gunman', 'cutter'].includes(f.kind));
      }
    }
  }
});

test('walking dead start above ground with at most one elite per group', () => {
  const { wild, p } = setup();
  let elites = 0;
  for (let i = 0; i < 100; i++) {
    const s = { x: p.x, z: p.z, kind: 'dead', count: [4, 4] };
    wild.gather(s, { points: [[p.x, p.z], [0, 0]] }, 0, 1);
    const group = s.pack.members;
    assert.equal(group.length, 4);
    assert.ok(group.every(f => !f.hidden && f.act === ACT.none));
    const count = group.filter(f => f.elite).length;
    assert.ok(count <= 1);
    elites += count;
  }
  assert.ok(elites > 0 && elites < 100);
});

test('each member of a camp spawns at least 40 m from the player', () => {
  const { wild, p } = setup();
  const s = { kind: 'bandits', x: p.x + 40, z: p.z, count: [4, 4], r: 5 };
  wild.fill(s, at => gap(at, p));
  for (const f of s.pack?.members ?? []) assert.ok(gap(p, f) >= 40, 'spawn at ' + gap(p, f));
});

test('ten minutes of walking with live enemy movement keeps nearby numbers bounded', () => {
  const { realm, wild, p } = setup();
  const dt = 0.05, radius = 180, speed = 4;
  let peak = 0, total = 0;
  for (let i = 0; i < 600 / dt; i++) {
    const angle = i * dt * speed / radius;
    p.x = radius * Math.cos(angle);
    p.z = radius * Math.sin(angle) - 50;
    p.vx = -speed * Math.sin(angle);
    p.vz = speed * Math.cos(angle);
    realm.step(dt);
    wild.step(dt, realm.now);
    let near = 0;
    for (const f of realm.foes.values()) if (f.act !== ACT.dead && gap(p, f) <= 85) near++;
    peak = Math.max(peak, near);
    total += near;
  }
  console.log('600 s walk, living enemies within 85 m, peak ' + peak + ', mean ' + (total * dt / 600).toFixed(2));
  assert.ok(peak > 0 && peak <= 50);
});

test('passing enemies stay outside the town buffer', () => {
  const { realm, wild, p, advance } = setup(118);
  wild.spots = [];
  Object.assign(p, { x: PLACES.town.x + 91, z: PLACES.town.z });
  advance(6);
  for (const f of realm.foes.values()) assert.ok(gap(f, PLACES.town) >= 75, 'town distance ' + gap(f, PLACES.town));
});

test('the Hangman stands on the hill by day and rises again three minutes after his death', () => {
  const { realm, wild, p, advance } = setup();
  wild.spots = [];
  Object.assign(p, { x: HILL.x - 70, z: HILL.z });
  advance(1);
  const first = wild.boss;
  assert.ok(first, 'there at noon');
  realm.die(first, 0, 0, null);
  advance(1);
  assert.equal(wild.boss, null);
  assert.equal(wild.call(), false, 'the bell cannot hurry him');
  assert.ok(wild.bossIn > 170 && wild.bossIn <= 180);
  advance(181);
  assert.ok(wild.boss && wild.boss !== first && wild.boss.act !== ACT.dead);
  assert.equal(wild.boss.hp, first.max);
});

test('the wounded Hangman walks home and keeps his broken arm after ten minutes alone', () => {
  const { realm, wild, p, advance } = setup();
  wild.spots = [];
  Object.assign(p, { x: HILL.x - 70, z: HILL.z });
  advance(1);
  const boss = wild.boss;
  p.x = HILL.x - 10;
  realm.step(0.05);
  assert.ok(boss.mind.ready);
  boss.x += 12;
  boss.hp -= boss.mind.wound('arm', 100, 200, p);
  const { hp } = boss;
  assert.ok(hp < boss.max && boss.mind.broken.arm);
  p.x = HILL.x - 200;
  for (let i = 0; i < 600 * 20; i++) {
    realm.step(0.05);
    wild.step(0.05, realm.now);
  }
  assert.equal(wild.boss, boss);
  assert.equal(realm.foes.get(boss.id), boss);
  assert.equal(boss.hp, hp);
  assert.deepEqual(boss.mind.broken, { arm: true });
  assert.ok(gap(boss, HILL) < 2);
});
