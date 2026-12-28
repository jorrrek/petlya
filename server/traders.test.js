import test from 'node:test';
import assert from 'node:assert/strict';
import { BAG } from '../shared/forge.js';
import { PURSE } from '../shared/market.js';
import { BARTER, TRADER } from '../shared/trade.js';
import { rng } from '../shared/world.js';
import { Loot } from './loot.js';
import { Traders } from './traders.js';

function setup() {
  const players = new Map(), events = [];
  const loot = new Loot({ players, rand: rng(23), all() {}, send: (_, m) => events.push(m) });
  loot.serial = 100;
  Object.defineProperty(loot, 'day', { value: 7, writable: true });
  const shop = new Traders(loot);
  shop.dawn();
  function player(id) {
    const p = { id, name: String(id), s: [TRADER.x, TRADER.z, ...Array(9).fill(0), 100] };
    players.set(id, p);
    loot.arrive(p, {});
    p.own.coins = PURSE;
    for (const hand of ['blade', 'gun']) loot.receive(p, loot.weapon('chest', TRADER, 0, hand));
    return p;
  }
  const a = player(1), b = player(2), shelf = shop.shelves.trader;
  const act = (p, t, id) => shop.hear(p, { t, who: 'trader', id });
  return { a, b, shelf, shop, loot, events, act };
}

test('both shops and the wagon repeat on the same day and refresh at dawn', () => {
  const { shop, loot } = setup(), other = setup().shop;
  assert.deepEqual(shop.where(), other.where());
  assert.deepEqual(shop.shelves, other.shelves);
  const goods = s => Object.values(s.shelves).flat().map(({ item }) => [item.type, item.power, item.el]);
  loot.day++;
  assert.ok(shop.dawn());
  assert.notDeepEqual(goods(shop), goods(other));
  assert.equal(shop.dawn(), false);
});

for (const reason of ['far', 'dead', 'poor', 'full', 'reserved']) test('no purchase when ' + reason, () => {
  const { a, act, shelf } = setup();
  const { item, price } = shelf[0];
  if (reason === 'far') a.s[0] += 20;
  if (reason === 'dead') a.s[11] = 0;
  if (reason === 'poor') a.own.coins = price - 1;
  if (reason === 'full') a.own.bag = Array.from({ length: BAG }, (_, i) => ({ id: 'bag' + i }));
  if (reason === 'reserved') { a.own.coins = price + 1; a.paid = 2; }
  const before = structuredClone([a.own, shelf]);
  act(a, 'buy', item.id);
  assert.deepEqual([a.own, shelf], before);
});

test('insufficient funds message counts reserved coins', () => {
  const { a, act, shelf, events } = setup();
  a.own.coins = shelf[0].price + 1;
  a.paid = 2;
  act(a, 'buy', shelf[0].item.id);
  assert.match(events.find(m => m.t === 'note').text, /: 1\./);
});

test('a shelf entry can be bought once, sold once and bought back by someone else', () => {
  const { a, b, shelf, act } = setup();
  const { item, price } = shelf[0], size = shelf.length;
  function unique() {
    const ids = [a, b].flatMap(({ own }) => [own.blade, own.gun, ...own.bag]).map(i => i.id);
    assert.equal(new Set(ids).size, ids.length);
  }
  act(a, 'buy', item.id);
  for (const p of [a, b]) act(p, 'buy', item.id);
  assert.equal(shelf.length, size - 1);
  assert.equal(a.own.coins, PURSE - price);
  assert.equal(b.own.coins, PURSE);
  assert.equal(a.own.bag.length, 1);
  assert.equal(b.own.bag.length, 0);
  unique();
  const sold = a.own.bag[0];
  act(a, 'sell', sold.id);
  act(a, 'sell', sold.id);
  assert.equal(a.own.coins, PURSE - price + 1);
  assert.equal(a.own.bag.length, 0);
  assert.equal(shelf.length, size);
  assert.deepEqual(shelf.at(-1).item, sold);
  act(b, 'buy', sold.id);
  act(a, 'buy', sold.id);
  assert.equal(b.own.bag.length, 1);
  assert.equal(b.own.bag[0].type, sold.type);
  assert.equal(a.own.bag.length, 0);
  unique();
});

test('sales and barter respect purse capacity without destroying surplus goods', () => {
  const { a, act, shop, loot } = setup();
  const item = loot.weapon('hangman', TRADER, 0, 'blade', 3);
  a.own.bag.push(item);
  a.own.goods.hide = BARTER.hide;
  const barter = () => shop.hear(a, { t: 'barter', who: 'trader', what: 'hide' });
  act(a, 'sell', item.id);
  assert.equal(a.own.bag.length, 1);
  a.own.coins--;
  act(a, 'sell', item.id);
  assert.equal(a.own.bag.length, 0);
  assert.equal(a.own.coins, PURSE);
  barter();
  assert.equal(a.own.goods.hide, BARTER.hide);
  a.own.coins--;
  barter();
  assert.equal(a.own.goods.hide, 0);
  assert.equal(a.own.coins, PURSE);
});

test('missing fields, inherited names and object ids cannot move stock or money', () => {
  const { a, shop, shelf } = setup();
  a.own.coins--;
  a.own.goods.hide = BARTER.hide;
  a.own.bag.push({ id: 'mine', rank: 1 });
  const before = structuredClone([a.own, shop.shelves]);
  for (const t of ['buy', 'sell', 'barter']) {
    shop.hear(a, { t });
    shop.hear(a, { t, who: 'trader' });
    for (const id of ['__proto__', 'constructor', {}, null, { id: 'mine' }]) {
      shop.hear(a, { t, who: id, id: shelf[0].item.id, what: 'hide' });
      shop.hear(a, { t, who: 'trader', id, what: id });
    }
  }
  assert.deepEqual([a.own, shop.shelves], before);
});

for (const field of ['who', 'what']) test('uncoercible object in ' + field + ' is ignored',
  () => {
    const { a, shop } = setup();
    shop.hear(a, { t: 'barter', who: 'trader', what: 'hide', [field]: { toString: 0 } });
  });

test('barter rejects an array masquerading as a resource', () => {
  const { a, shop } = setup();
  a.own.coins--;
  a.own.goods.hide = BARTER.hide;
  shop.hear(a, { t: 'barter', who: 'trader', what: ['hide'] });
  assert.equal(a.own.goods.hide, BARTER.hide);
  assert.equal(a.own.coins, PURSE - 1);
});
