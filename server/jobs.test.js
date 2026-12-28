import test from 'node:test';
import assert from 'node:assert/strict';
import { BOARD, WORK, jobsOf } from '../shared/jobs.js';
import { PURSE } from '../shared/market.js';
import { Growth } from './growth.js';
import { Jobs } from './jobs.js';
import { Loot } from './loot.js';

const DAY = 7;
function setup() {
  const players = new Map(), events = [], send = (p, m) => events.push([p.id, structuredClone(m)]);
  const loot = new Loot({ players, all() {}, send });
  Object.defineProperty(loot, 'day', { value: DAY, writable: true });
  const growth = new Growth({ players, send, changed() {} }), jobs = new Jobs({ loot, growth, send });
  const player = (id, own = {}) => {
    const p = { id, name: String(id), s: [BOARD.x, BOARD.z, ...Array(9).fill(0), 100, 0] };
    players.set(id, p);
    loot.arrive(p, { own });
    growth.arrive(p);
    jobs.arrive(p);
    return p;
  };
  const take = (p, i = 0, day = loot.day) => jobs.hear(p, { t: 'takeJob', i, day });
  const kill = (p, kind, n = 1) => { for (let k = 0; k < n; k++) jobs.fallen({ kind, x: p.s[0], z: p.s[1], hurtBy: new Set([p.id]) }, p); };
  return { loot, jobs, events, player, take, kill };
}
const [first] = jobsOf(DAY), quarry = WORK[first.kind].kinds[0], other = first.kind === 'dead' ? 'brute' : 'dead';

test('a sheet is taken, worked off by the right enemies only, and paid once', () => {
  const { jobs, player, take, kill } = setup(), p = player(1);
  kill(p, quarry);
  take(p);
  assert.deepEqual(p.own.job, { day: DAY, i: 0, done: 0 });
  kill(p, other, 9);
  assert.equal(p.own.job.done, 0);
  kill(p, quarry, first.need - 1);
  jobs.hear(p, { t: 'payJob' });
  assert.equal(p.own.coins, 0);
  kill(p, quarry, 5);
  assert.equal(p.own.job.done, first.need);
  for (let i = 0; i < 3; i++) jobs.hear(p, { t: 'payJob' });
  assert.deepEqual([p.own.coins, p.own.xp, p.own.job], [first.pay, first.xp, null]);
  take(p);
  assert.equal(p.own.job, null); // once a day
  take(p, 1);
  assert.equal(p.own.job.i, 1);
});

test('one sheet at a time, from the page that hangs there now, with living hands at the board', () => {
  const { jobs, player, take } = setup(), p = player(1);
  for (const [i, day] of [[3], ['0'], [null], ['__proto__'], [0, DAY - 1], [0, DAY + 1]]) take(p, i, day ?? DAY);
  assert.equal(p.own.job, null);
  p.s[0] += 30; take(p); p.s[0] -= 30;
  p.s[11] = 0; take(p); p.s[11] = 100;
  p.deal = {}; take(p); p.deal = null;
  assert.equal(p.own.job, null);
  take(p, 1); take(p, 2);
  assert.equal(p.own.job.i, 1);
  jobs.hear(p, { t: 'leaveJob' });
  take(p, 2);
  assert.equal(p.own.job.i, 2);
});

test('friends near by work off their sheets together, a stranger does not', () => {
  const { player, take, kill } = setup(), [a, b, c] = [1, 2, 3].map((id) => player(id));
  a.team = b.team = new Set([a, b]);
  for (const p of [a, b, c]) take(p);
  kill(a, quarry);
  assert.deepEqual([a, b, c].map((p) => p.own.job.done), [1, 1, 0]);
});

test('a full purse waits, and the sheet survives the night and the save', () => {
  const { loot, jobs, player, take, kill } = setup(), p = player(1);
  take(p);
  kill(p, quarry, first.need);
  p.own.coins = PURSE;
  jobs.hear(p, { t: 'payJob' });
  assert.equal(p.own.coins, PURSE);
  loot.day++;
  const back = player(2, JSON.parse(JSON.stringify(p.own)));
  back.own.coins = 0;
  jobs.hear(back, { t: 'payJob' });
  assert.equal(back.own.coins, first.pay);
  take(back); // yesterday's pay does not close today's sheet
  assert.equal(back.own.job.day, DAY + 1);
});

test('old and damaged saves open', () => {
  const { player } = setup();
  let id = 1;
  for (const own of [{}, { job: 5, jobbed: 'x' }, { job: { day: -1, i: 9 }, jobbed: { day: DAY, done: [0, 0, 7, 'x'] } }, { jobbed: { day: DAY } }]) {
    const p = player(id++, own);
    assert.equal(p.own.job, null);
    assert.ok(p.own.jobbed.done.every((i) => [0, 1, 2].includes(i)));
  }
});
