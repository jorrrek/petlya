import test from 'node:test';
import assert from 'node:assert/strict';
import { FOES } from './foes.js';
import { WORK, jobOf, jobsOf } from './jobs.js';
import { PLACES } from './world.js';

test('every day has three different sheets, the first of them near the town', () => {
  for (let day = 1; day <= 9999; day++) {
    const jobs = jobsOf(day);
    assert.deepEqual(jobs.map((j) => j.i), [0, 1, 2]);
    assert.equal(new Set(jobs.map((j) => j.kind)).size, 3);
    assert.ok(Math.hypot(jobs[0].x - PLACES.town.x, jobs[0].z - PLACES.town.z) < 190);
    for (const j of jobs) assert.ok(j.place && j.text && j.need > 0 && j.pay > 0);
  }
  assert.deepEqual(jobsOf(7), jobsOf(7));
  assert.notDeepEqual(jobsOf(7), jobsOf(8));
  for (const { kinds } of Object.values(WORK)) for (const k of kinds) assert.ok(FOES[k]);
});

test('a damaged sheet is no sheet, a strange count is put in its bounds', () => {
  for (const bad of [null, undefined, 1, 'x', [], {}, { day: 0, i: 0 }, { day: 1.5, i: 0 }, { day: 3, i: 3 }, { day: 3, i: '1' }, { day: 3, i: -1 }]) assert.equal(jobOf(bad), null);
  for (const [done, want] of [[-4, 0], [NaN, 0], ['x', 0], [1.9, 1], [1e9, jobsOf(3)[0].need]]) assert.equal(jobOf({ day: 3, i: 0, done }).done, want);
  assert.equal(jobOf({ day: 3, i: 2, done: 1 }).ready, true);
});
