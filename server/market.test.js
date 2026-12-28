import test from 'node:test';
import assert from 'node:assert/strict';
import { DEN, PANTHER_DEN, GRAB_MS, GRAB_RADIUS, PAY_MS, PRICE_RACCOON, PURSE } from '../shared/market.js';
import { Loot } from './loot.js';
import { Market } from './market.js';

function setup(coins) {
  const events = [];
  const loot = new Loot({ realm: { now: 0 }, rand: () => 0.4, send: (_, m) => events.push(m), all: (m) => events.push(m) });
  const market = new Market(loot);
  const p = { id: 1, s: [DEN.x, DEN.z, 0, 0, 0, 0, 0, 0, 0, 0, 0, 100] };
  loot.arrive(p, {});
  p.own.coins = coins;
  let now = Date.now();
  function act(t, dt = PAY_MS) { market.hear(p, { t }, now += dt); }
  return { p, market, loot, events, act };
}

test('buying the raccoon requires the full price, proximity and spaced payments', () => {
  const { p, act, loot, events } = setup(PRICE_RACCOON - 1);
  act('pay');
  assert.ok(!p.paid);
  p.own.coins += 2;
  p.s[0] += 10;
  act('pay');
  assert.ok(!p.paid);
  p.s[0] = DEN.x;
  act('pay');
  act('pay', 1);
  assert.equal(p.paid, 1);
  act('toss');
  assert.equal(loot.drops.size, 0);
  for (let i = 1; i < PRICE_RACCOON; i++) act('pay');
  assert.equal(p.own.coins, 1);
  assert.equal(p.own.mount, 'raccoon');
  assert.equal(events.filter((m) => m.t === 'mountKind').length, 1);
  act('pay');
  act('cancelPay');
  assert.equal(p.own.coins, 1);
  const returning = {};
  loot.arrive(returning, JSON.parse(JSON.stringify({ own: p.own })));
  assert.equal(returning.own.mount, 'raccoon');
  assert.equal(returning.own.raccoon, true);
  assert.equal(returning.own.coins, 1);
  act('switchMount');
  assert.equal(p.own.mount, 'horse');
  act('switchMount', 900);
  assert.equal(p.own.mount, 'raccoon');
  assert.equal(p.own.coins, 1);
});

test('release or walking away spills only the deposited amount once', () => {
  const { p, act, loot, market } = setup(PURSE);
  act('pay');
  act('pay');
  act('cancelPay');
  act('cancelPay');
  assert.equal(loot.drops.size, 2);
  assert.equal(p.own.coins, PURSE - 2);
  act('pay');
  p.s[1] += 10;
  market.tick(p, Date.now());
  assert.equal(loot.drops.size, 3);
  assert.equal(p.own.coins, PURSE - 3);
  assert.equal(p.own.raccoon, false);
});

test('a full purse leaves coins on the ground, and coins cannot be picked twice', () => {
  const { p, act, loot } = setup(PURSE);
  loot.lay({ coin: true }, DEN, 0);
  const id = [...loot.drops.keys()][0];
  loot.pick(p, id);
  assert.ok(loot.drops.has(id));
  act('toss');
  assert.equal(p.own.coins, PURSE - 1);
  loot.pick(p, id);
  act('toss', 500);
  loot.pick(p, id);
  assert.equal(p.own.coins, PURSE - 1);
});

test('grab only collects nearby goods and coins while riding the raccoon, respecting cooldown and capacity', () => {
  const { p, act, loot } = setup(PURSE - 1);
  const at = { x: DEN.x + GRAB_RADIUS - 1, z: DEN.z };
  loot.lay({ coin: true }, at, 0);
  loot.lay({ coin: true }, at, 0);
  loot.lay({ goods: { ash: 4 } }, at, 0);
  loot.lay({ item: { id: 'keep' } }, at, 0);
  loot.lay({ goods: { ash: 1 } }, { x: DEN.x + GRAB_RADIUS + 2, z: DEN.z }, 0);
  p.s[8] = 1;
  act('grab');
  assert.equal(loot.drops.size, 5);
  p.own.mount = 'raccoon';
  p.s[8] = 0;
  act('grab');
  assert.equal(loot.drops.size, 5);
  p.s[8] = 1;
  act('grab');
  assert.equal(p.own.coins, PURSE);
  assert.equal(p.own.goods.ash, 4);
  assert.equal(loot.drops.size, 3);
  loot.lay({ goods: { bone: 1 } }, at, 0);
  act('grab');
  assert.equal(p.own.goods.bone, 0);
  act('grab', GRAB_MS);
  assert.equal(p.own.goods.bone, 1);
});

test('panther purchase is independent of the raccoon and survives rejoining', () => {
  const { p, act, loot } = setup(15);
  p.s[0] = PANTHER_DEN.x;
  p.s[1] = PANTHER_DEN.z;
  for (let i = 0; i < 11; i++) act('pay');
  assert.equal(p.own.mount, 'horse');
  act('pay');
  assert.equal(p.own.coins, 3);
  assert.equal(p.own.panther, true);
  assert.equal(p.own.raccoon, false);
  assert.equal(p.own.mount, 'panther');
  const returning = {};
  loot.arrive(returning, JSON.parse(JSON.stringify({ own: p.own })));
  assert.equal(returning.own.mount, 'panther');
  assert.equal(returning.own.panther, true);
  act('switchMount');
  assert.equal(p.own.mount, 'horse');
  act('switchMount', 900);
  assert.equal(p.own.mount, 'panther');
  assert.equal(p.own.coins, 3);
});
