import test from 'node:test';
import assert from 'node:assert/strict';
import { Duels } from './duels.js';
import { RUST } from '../shared/arsenal.js';

function setup() {
  const player = id => ({ id, name: 'Игрок ' + id, ws: [], build: RUST, s: [125, -86 + id, 0, 0, 0, 0, 0, 0, 0, 0, 0, 74, 0, 0] });
  const a = player(1), b = player(2), c = player(3);
  const games = new Duels(new Map([[1, a], [2, b], [3, c]]), (ws, m) => ws.push(m));
  games.hear(a, { action: 'invite', other: 2 }, 1000);
  const id = a.duel.id;
  const act = (p, action, now, weapon = 'blade') => games.hear(p, { action, id, weapon }, now);
  return { games, a, b, c, act };
}

test('only the invited player can accept and damage starts after the countdown', () => {
  const { a, b, c, act } = setup();
  assert.equal(b.ws[0].state, 'invite');
  act(a, 'accept', 1100);
  act(c, 'accept', 1200);
  act(a, 'hit', 5000);
  assert.equal(a.duel.start, undefined);
  act(b, 'accept', 5100);
  act(a, 'hit', 8000);
  assert.equal(a.duel.hp.get(b), 100);
  act(c, 'hit', 8100);
  act(a, 'hit', 8100, 'gun');
  assert.equal(a.duel.hp.get(b), 100);
  b.evadeUntil = 8300;
  act(a, 'hit', 8200);
  assert.equal(a.duel.hp.get(b), 100);
  act(a, 'hit', 8400);
  act(a, 'hit', 8401);
  assert.equal(a.duel.hp.get(b), 83);
  for (let i = 1; i <= 5; i++) act(a, 'hit', 8400 + i * 500);
  assert.equal(a.duel, null);
  assert.equal(b.duel, null);
  assert.equal(b.s[11], 74);
  assert.equal(b.ws.at(-1).state, 'end');
  assert.equal(c.ws.length, 0);
});

test('declines, stale offers, separation and disconnects release both players', () => {
  for (const reason of ['decline', 'expire', 'leave', 'range']) {
    const { games, a, b, act } = setup();
    if (reason === 'decline') act(b, 'cancel', 2000);
    if (reason === 'expire') games.tick(a, 21000);
    if (reason === 'leave') games.leave(b);
    if (reason === 'range') {
      act(b, 'accept', 2000);
      b.s[0] += 12;
      act(a, 'hit', 5100);
      assert.equal(a.duel.hp.get(b), 100);
      b.s[0] += 30;
      games.tick(a, 5200);
    }
    assert.equal(a.duel, null);
    assert.equal(b.duel, null);
  }
});
