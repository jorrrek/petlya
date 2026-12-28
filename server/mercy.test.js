import test from 'node:test';
import assert from 'node:assert/strict';
import { MERCY } from '../shared/mercy.js';
import { CURSED_Z, PLACES } from '../shared/world.js';
import { Mercy } from './mercy.js';
import { createTeams } from './teams.js';

const hold = MERCY.hold * 1000;
function setup(n = 2) {
  const party = Array.from({ length: n }, (_, i) => ({ id: i + 1, s: Array(11).fill(0).concat(100) }));
  const players = new Map(party.map(p => [p.id, p])), deaths = [];
  const team = new Set(party);
  if (n > 1) for (const p of party) p.team = team;
  const mercy = new Mercy({ players, send() {}, bury: p => deaths.push(p.id) });
  const teams = createTeams(players, () => {});
  teams.bound = p => mercy.bound(p);
  function down(p, now = 0) {
    p.s[11] = 0;
    p.buried = true;
    return mercy.fell(p, now);
  }
  const raise = (p, q, now = 0) => mercy.hear(p, { t: 'raise', id: q.id }, now);
  return { party, team, mercy, teams, deaths, down, raise };
}

test('no wait alone or out of range, otherwise 25 seconds and one burial', () => {
  const solo = setup(1);
  assert.equal(solo.down(solo.party[0]), false);
  const { party: [a, b], mercy, deaths, down } = setup();
  b.s[0] = 71;
  assert.equal(down(a), false);
  b.s[0] = 0;
  assert.ok(down(a));
  assert.equal(a.fallen.until, 25000);
  mercy.tick(24999);
  assert.deepEqual(deaths, []);
  mercy.tick(25001);
  mercy.tick(26000);
  assert.deepEqual(deaths, [a.id]);
});

test('when the last ally falls nobody can wait', () => {
  const { party: [a, b], mercy, deaths, down } = setup();
  assert.ok(down(a));
  assert.equal(down(b), false);
  mercy.tick(1);
  assert.deepEqual(deaths, [a.id]);
});

for (const reason of ['distance', 'fall', 'mount', 'release']) test('raise interrupted by ' + reason + ' loses progress', () => {
  const { party: [a, b], mercy, down, raise } = setup(3);
  down(a);
  raise(b, a);
  if (reason === 'distance') b.s[0] = 10;
  if (reason === 'fall') down(b, 500);
  if (reason === 'mount') b.s[8] = 1;
  if (reason === 'release') mercy.hear(b, { t: 'raise', id: 0 }, 500);
  mercy.tick(500);
  assert.equal(b.helping, null);
  b.s[0] = b.s[8] = 0;
  mercy.tick(hold);
  assert.ok(a.fallen);
  assert.equal(mercy.pool(a), MERCY.pool);
});

test('raise requires the full hold', () => {
  const { party: [a, b], mercy, down, raise } = setup();
  down(a);
  raise(b, a);
  mercy.tick(hold - 100);
  assert.ok(a.fallen);
});

test('two rescuers spend one shared life, town restores the exhausted pool', () => {
  const { party: [a, b, c], mercy, down, raise, deaths } = setup(3);
  for (let i = 0; i < 3; i++) {
    const now = i * 3000, victim = i % 2 ? b : a;
    assert.ok(down(victim, now));
    raise(c, victim, now);
    raise(victim === a ? b : a, victim, now);
    mercy.tick(now + hold - 200);
    assert.ok(victim.fallen);
    mercy.tick(now + hold);
    assert.ok(!victim.fallen && !victim.buried && victim.s[11] > 0);
    assert.equal(mercy.pool(c), 2 - i);
  }
  assert.deepEqual(deaths, []);
  assert.equal(down(a, 9000), false);
  c.s[0] = PLACES.town.x;
  c.s[1] = PLACES.town.z;
  mercy.tick(9001);
  assert.equal(mercy.pool(b), 3);
});

test('leaving the team while down or giving up ends the wait once', () => {
  for (const leave of [true, false]) {
    const { party: [a], mercy, teams, deaths, down } = setup();
    down(a);
    if (leave) teams.act(a, { action: 'leave' });
    else mercy.hear(a, { t: 'letgo' }, 100);
    mercy.tick(101);
    mercy.tick(102);
    assert.deepEqual(deaths, [a.id]);
  }
});

test('a downed player cannot leave and still use the former team pool', () => {
  const { party: [b, a], mercy, teams, deaths, down, raise } = setup(3);
  down(a);
  raise(b, a);
  mercy.tick(hold - 200);
  teams.act(a, { action: 'leave' });
  mercy.tick(hold);
  assert.deepEqual(deaths, [a.id]);
  assert.equal(mercy.pool(b), 3);
});

test('one member beyond the line binds everyone until all return', () => {
  const { party: [a, b], teams, team } = setup();
  b.s[1] = CURSED_Z - 1;
  for (const p of [a, b]) {
    teams.act(p, { action: 'leave' });
    assert.equal(p.team, team);
  }
  b.s[1] = CURSED_Z;
  teams.act(a, { action: 'leave' });
  assert.equal(a.team, null);
  assert.equal(b.team, null);
});

test('leaving the team interrupts the helper even when another ally remains', () => {
  const { party: [a, b], mercy, teams, down, raise } = setup(3);
  down(a);
  raise(b, a);
  teams.act(b, { action: 'leave' });
  mercy.tick(hold);
  assert.ok(a.fallen);
  assert.equal(b.helping, null);
  assert.equal(mercy.pool(a), MERCY.pool);
});

test('a rescue finishing after the deadline cannot win by tick order', () => {
  const { party: [b, a], mercy, down, raise, deaths } = setup();
  down(a);
  raise(b, a, 25010 - hold);
  mercy.tick(24990);
  mercy.tick(25010);
  assert.deepEqual(deaths, [a.id]);
  assert.equal(mercy.pool(b), MERCY.pool);
});
