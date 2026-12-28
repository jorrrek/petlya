import test from 'node:test';
import assert from 'node:assert/strict';
import { BLADES, GUNS, ROUND, RUST, hitPower } from './arsenal.js';
import { newFighter, stepFighter } from './fighter.js';
import { loadRounds } from './hands.js';
import { newFoot } from './move.js';
import { PROPS, TREES } from './world.js';

const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, `${a} expected ${b}`);
const target = (z, x = 0) => ({ id: x + ',' + z, x: 125 + x, z: -85 + z, r: 0.35, face: Math.PI });

function range(type = 'revolver', targets = [target(3)], rounds = GUNS[type].room) {
  const f = newFighter({ blade: RUST.blade, gun: { type, power: 1 } });
  f.hand = 'gun';
  f.drum = Array(rounds).fill('hot');
  const me = newFoot(125, -85), hits = [], shots = [], events = [];
  let frame = 0;
  function emit(name, data) {
    events.push(name);
    if (name === 'shot') shots.push({ ...data, frame });
    if (name === 'hit') hits.push({ ...data, ...hitPower(f.build, data.hit) });
  }
  function run(n, input = {}) {
    for (let i = 0; i < n; i++) {
      frame++;
      stepFighter(f, me, { x: 0, z: 0, ...input, attack: !i && input.attack, swap: !i && input.swap }, targets, 1/60, emit);
    }
  }
  return { f, me, hits, shots, events, run };
}

const tap = { attack: true }, hold = { ...tap, held: true };
test('revolver taps spend one round each and hit only the first body', () => {
  const { f, run, hits, shots } = range('revolver', [target(6), target(3)]);
  f.drum = ['hot', 'hot', 'hot'];
  run(40, tap);
  run(40, tap);
  assert.deepEqual(shots.map(s => s.hot), [1, 1]);
  assert.deepEqual(f.drum, ['hot']);
  assert.deepEqual(hits.map(h => [h.foe.z, h.hit.aimed, h.sharp]), [[-82,false,true], [-82,false,true]]);
  hits.forEach(h => close(h.dmg, 17 * ROUND.hot));
});

const sights = { precise: true, aim: { x: 0, z: 1 } };
test('sighting holds fire, signals once and prepares exactly one revolver shot', () => {
  const { f, run, shots, hits, events } = range();
  const rounds = f.drum.length;
  run(70, sights);
  assert.equal(f.drum.length, rounds);
  assert.equal(events.filter(e => e === 'steady').length, 1);
  run(1, { ...sights, ...hold });
  assert.equal(f.focus, 0);
  assert.equal(f.drum.length, rounds - 1);
  assert.equal(shots[0].aimed, true);
  close(hits[0].dmg, GUNS.revolver.dmg * ROUND.hot * GUNS.revolver.aimed);
  run(30);
  run(12, tap);
  assert.equal(shots[1].aimed, false);
});

test('a prepared musket fires on the click without a second wait', () => {
  const { f, run, shots } = range('musket');
  run(28, sights);
  assert.equal(f.focus, 1);
  run(1, { ...sights, ...tap });
  assert.equal(shots.length, 1);
  assert.equal(shots[0].aimed, false);
  assert.equal(f.drum.length, 0);
});

test('lowering the sights, rolling and switching weapons cancel focus', () => {
  for (const action of [{}, { ...sights, roll: true }, { ...sights, swap: true }]) {
    const { f, run, shots } = range();
    run(18, sights);
    assert.ok(f.focus > 0 && f.focus < 1);
    run(1, action);
    assert.equal(f.focus, 0);
    assert.equal(shots.length, 0);
  }
  const empty = range('revolver', [], 0);
  empty.run(60, sights);
  assert.equal(empty.f.focus, 0);
});

test('dragging on touch holds the charged revolver until release', () => {
  const { f, run, shots } = range();
  const drag = { ...sights, loose: true };
  run(60, { ...drag, ...hold });
  assert.equal(shots.length, 0);
  assert.equal(f.focus, 1);
  run(1, drag);
  assert.equal(shots[0].aimed, true);
  assert.equal(f.focus, 0);
});

test('revolver holds steady until release', () => {
  const { run, events, shots, hits } = range();
  run(39, hold);
  assert.ok(events.includes('aim') && !events.includes('steady'));
  run(12, { held: true });
  assert.ok(events.includes('steady'));
  assert.equal(shots.length, 0);
  run(1);
  assert.equal(shots[0].aimed, true);
  close(hits[0].dmg, 30.6 * ROUND.hot);
});

test('pistols keep firing while held, then stop', () => {
  const { run, shots, hits, f } = range('pistols');
  run(32, hold);
  run(30);
  assert.equal(shots.length, 3);
  assert.equal(f.drum.length, GUNS.pistols.room - 3);
  hits.forEach(h => close(h.dmg, 10 * ROUND.hot));
  for (let i = 1; i < shots.length; i++) assert.ok(Math.abs(shots[i].frame - shots[i-1].frame - 9) <= 1);
});

test('sawn-off hits both edges and centre, excludes wide and distant bodies', () => {
  const { run, hits, f, me } = range('sawnoff', [target(2), target(5,1.4), target(5,-1.4), target(4,3), target(7)]);
  run(45, tap);
  assert.equal(f.drum.length, GUNS.sawnoff.room - 1);
  assert.deepEqual(hits.map(h => h.foe.x), [125,126.4,123.6]);
  assert.ok(me.z < -85);
});

test('musket tap waits for aim and pierces in distance order', () => {
  const { run, shots, hits, f } = range('musket', [target(7), target(3)]);
  run(32, tap);
  assert.equal(f.act, 'aim');
  assert.equal(shots.length, 0);
  run(10);
  assert.equal(f.drum.length, 0);
  assert.deepEqual(hits.map(h => h.foe.z), [-82,-78]);
  close(hits[0].dmg, 98 * ROUND.hot);
  close(hits[1].dmg, 98 * 0.7 * ROUND.hot);
});

test('every gun keeps its rounds in its own way, and a blade feeds each at its own rate', () => {
  assert.deepEqual(Object.values(GUNS).map(g => g.room), [6, 10, 2, 1]);
  for (const [type, g] of Object.entries(GUNS)) {
    const f = newFighter({ blade: RUST.blade, gun: { type, power: 1 } });
    assert.deepEqual(f.drum, []);
    for (let i = 0; i < 4; i++) loadRounds(f, 1, () => {});
    assert.deepEqual(f.drum, Array(Math.min(g.room, 4 / g.feed)).fill('hot'));
  }
});

for (const kind of ['tree', 'building', 'corner']) test(kind + ' blocks bullets', () => {
  const tree = PROPS.find(p => p.r && TREES.includes(p.kind));
  // Shoot diagonally across the northwest corner of the saloon for the short cone.
  const [x,z,dx,dz] = kind === 'tree' ? [tree.x,tree.z-2,0,4] :
    kind === 'building' ? [-19,170,0,16] : [-25,174,4,-4];
  const body = { ...target(1), x: x+dx, z: z+dz };
  const { run, me, hits, shots } = range(kind === 'building' ? 'musket' : 'sawnoff', [body]);
  Object.assign(me, { x,z });
  run(50, { ...tap, aim: { x: dx, z: dz } });
  assert.equal(shots[0].wall, true);
  assert.equal(hits.length, 0);
});

test('dry attack with somebody close draws the blade and strikes in the same press', () => {
  const { run, f, hits, shots } = range('revolver', undefined, 0);
  run(30, tap);
  assert.equal(f.hand, 'blade');
  assert.equal(hits[0].hit.by, 'blade');
  assert.equal(shots.length, 0);
});

/** warm: blows landed before the one that is swapped out of. */
function quickDraw(targets, warm = 1) {
  const r = range('revolver', targets);
  r.f.warm = warm;
  r.f.hand = 'blade';
  r.run(20, tap);
  r.run(11, { swap: true, ...hold });
  return r;
}

test('a swap after two landed cuts skips raising even while held and boosts only one shot', () => {
  const { shots, hits, run } = quickDraw([target(1.2)]);
  assert.equal(shots.length, 1);
  close(hits[1].dmg, 22.1 * ROUND.hot);
  run(35);
  run(10, tap);
  close(hits[2].dmg, 17 * ROUND.hot);
});

test('a single landed cut does not earn a quick draw', () => {
  const { shots, run } = quickDraw([target(1.2)], 0);
  run(12);
  assert.equal(shots[0].drawn, false);
});

test('missing cannot earn quick draw', () => {
  const { shots, run } = quickDraw([]);
  run(12);
  assert.equal(shots[0].drawn, false);
});

test('drawing the sabre reaches beyond normal lunge', () => {
  for (const swap of [false,true]) {
    const { run, f, hits, me } = range('revolver', [target(5)], 0);
    if (!swap) f.hand = 'blade';
    run(45, { swap, ...tap });
    assert.equal(hits.length, Number(swap));
    if (swap) assert.ok(me.z + 85 > BLADES.sabre.lunge);
  }
});

for (const [type, damage, poise] of [['knife',7,4], ['sabre',12,9], ['axe',23,19], ['greatsword',28,25]]) {
  const build = { blade: { type, power: 1 } };
  const power = hit => hitPower(build, { by: 'blade', step: 0, ...hit });
  test(type + ' base damage and poise', () => {
    assert.deepEqual([power().dmg, power().poise], [damage, poise]);
  });
  test(type + ' heavy multipliers and backstab', () => {
    close(power({ charge: 1 }).dmg, power().dmg * 2.2);
    close(power({ charge: 1 }).poise, power().poise * 2.5);
    if (type === 'knife') close(power({ back: true }).dmg, 11.2);
  });
  test(type + ' slower 1.5x finisher', () => {
    const chain = BLADES[type].chain;
    assert.ok(chain.at(-1).wind > chain[0].wind);
    close(power({ step: chain.length-1 }).dmg, power().dmg * 1.5);
  });
}

test('stationary sawn-off recoil travels 1.3 m', { todo: '60 Hz recoil travels 1.198 m' }, () => {
  const { run,me } = range('sawnoff',[]);
  run(60,tap);
  close(-85-me.z,1.3);
});

test('held pistols sustain 0.15 s between shots', () => {
  const { run,shots } = range('pistols',[]);
  run(110,hold);
  assert.equal(shots.length,10);
  assert.equal(shots.at(-1).frame-shots[0].frame,81);
});

test('a minute idle loads nothing in either hand', () => {
  for (const hand of ['blade', 'gun']) {
    const { f, run } = range('revolver', [], 0);
    f.hand = hand;
    run(60 * 60);
    assert.equal(f.drum.length + f.part, 0);
  }
});

test('a dry gun swings the blade even with nobody nearby', () => {
  const { f, run, events } = range('revolver', [], 0);
  run(30, tap);
  assert.equal(f.hand, 'blade');
  assert.ok(events.includes('swing'));
  assert.equal(f.drum.length + f.part, 0);
});
