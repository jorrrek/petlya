import test from 'node:test';
import assert from 'node:assert/strict';
import { CAMPFIRE } from '../shared/yard.js';
import { Growth } from './growth.js';

function setup() {
  const party = [100, 2, 69, 71, 0].map((x, id) => ({ id, s: [x, 0], own: {} }));
  const players = new Map(party.map(p => [p.id, p]));
  const changes = [], events = [];
  const growth = new Growth({ players, changed: p => changes.push([...p.own.perks]), send: (p, m) => events.push([p.id, m]) });
  for (const p of party) growth.arrive(p);
  return { growth, party, changes, events };
}

test('contributors and nearby allies get full XP once, tripled for elites', () => {
  const { growth, party, events } = setup();
  const team = new Set(party.slice(0, 4));
  for (const p of team) p.team = team;
  const foe = { x: 0, z: 0, kind: 'gunman', hurtBy: new Set([0, 1, 99]) };
  growth.fallen(foe, party[1]);
  assert.deepEqual(party.map(p => p.own.xp), [13, 13, 13, 0, 0]);
  growth.fallen({ ...foe, elite: true }, party[1]);
  assert.deepEqual(party.map(p => p.own.xp), [52, 52, 52, 0, 0]);
  assert.equal(events.length, 6);
});

test('knots require a point and a parent, reset only at the town fire', () => {
  const { growth, party: [p], changes, events } = setup();
  const tie = id => growth.hear(p, { t: 'tie', id });
  tie('warm');
  assert.deepEqual(changes, []);
  growth.earn(p, 158);
  assert.equal(events.at(-1)[1].level, 2);
  for (const id of ['moment', '__proto__', 'warm', 'warm', 'moment', 'hide']) tie(id);
  growth.hear(p, { t: 'untie' });
  assert.deepEqual(changes, [['warm'], ['warm', 'moment']]);
  assert.deepEqual(p.own.perks, ['warm', 'moment']);
  p.s = [CAMPFIRE.x, CAMPFIRE.z];
  growth.hear(p, { t: 'untie' });
  assert.deepEqual(p.own.perks, []);
  assert.equal(changes.length, 3);
  tie('hide');
  assert.deepEqual(p.own.perks, ['hide']);
});

test('arrival removes unknown, disconnected, repeated and excess knots', () => {
  const { growth, party: [p] } = setup();
  p.own = { xp: 158, perks: ['moment', 'bogus', 'warm', 'warm', 'steady', 'hide'] };
  growth.arrive(p);
  assert.deepEqual(p.own.perks, ['warm', 'steady']);
  p.own.xp = -1;
  growth.arrive(p);
  assert.deepEqual(p.own, { xp: 0, perks: [] });
});
