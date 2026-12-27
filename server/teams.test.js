import test from 'node:test';
import assert from 'node:assert/strict';
import { createTeams } from './teams.js';

test('team invitations expire and cannot be accepted after expiry or disconnect', () => {
  const players = new Map([1, 2, 3].map(id => [id, { id, s: [0, 0, ...Array(9).fill(0), 100] }]));
  const teams = createTeams(players, () => {});
  const [a, b, c] = players.values();
  teams.act(a, { action: 'invite', id: b.id });
  assert.equal(b.invite.from, a);
  teams.tick(b.invite.until);
  assert.equal(a.invite, null);
  assert.equal(b.invite, null);
  teams.act(b, { action: 'accept', id: a.id });
  assert.ok(!b.team);
  teams.act(c, { action: 'invite', id: b.id });
  teams.leave(c);
  players.delete(c.id);
  assert.equal(b.invite, null);
  teams.act(b, { action: 'accept', id: c.id });
  assert.ok(!b.team);
});
