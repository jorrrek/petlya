// Finds, hiding places, graves and the bag: what the server says about them, and what the hand can do right now.
import { PURSE } from '../../shared/market.js';
import { createMarket } from './market.js';
import { describe } from '../../shared/forge.js';
import { STASHES } from '../../shared/trails.js';
import { SMITH } from '../../shared/trade.js';
import { createBag } from './bag.js';
import { createBoard } from './board.js';
import { createShop } from './shop.js';
import { createPortraits } from './portrait.js';
import { createThings } from './things.js';

const REACH = 2.6, POCKET = 2.1; // how close the hand must be, and how close small things jump into the pocket by themselves
const total = (goods) => Object.values(goods).reduce((a, b) => a + b, 0);

/** game: { scene, height, planks, fx, phone, ui, audio, net, ear, crowd, equip(build) } */
export function createLoot({ scene, height, planks, fx, phone, ui, audio, net, ear, crowd, equip, mountGame, folk, convoy }) {
  const things = createThings({ scene, ground: height, planks, fx, phone }), root = document.getElementById('ui');
  const drops = new Map(), graves = new Map(), opened = new Set();
  let own = null, build = '', shop = null, asked = null, waiting = null, wanted = 0, lying = null;
  things.stashes(STASHES);

  const send = (t, more) => net.send({ t, ...more });
  const market = createMarket({ ...mountGame, root, scene, height, ui, audio, net, send });
  const portraits = createPortraits();
  let counter = null; // { who, wares, hint } while standing at a merchant's
  const store = createShop({
    root, portraits, describe,
    on: {
      buy: (id) => { audio.coin({ near: 1 }); send('buy', { who: counter.who, id }); },
      sell: (id) => { audio.coin({ near: 1 }); send('sell', { who: counter.who, id }); },
      barter: (what) => { audio.coin({ near: 1 }); send('barter', { who: counter.who, what }); },
      close: () => { counter = null; store.close(); },
    },
  });
  const bag = createBag({
    root, portraits, describe,
    on: {
      equip: (id) => { audio.sheathe(); send('equip', { id }); },
      drop: (id) => send('throw', { id }),
      reforge: (id) => { audio.forge({ near: 1 }); send('reforge', { id }); },
      graft: (id, to) => { audio.forge({ near: 1 }); send('graft', { id, to }); },
      offer: (id) => send('offer', { id }),
      acceptTrade: () => send('accept', { sees: own.trade.theirs.map((i) => i.id).join() }),
      closeTrade: () => send('undeal'),
      close: () => { shop = null; },
    },
  });
  const view = () => ({ ...own, shop });
  const board = createBoard({ root, send, ui, audio });

  // The find at one's feet, in a few words: what it is and what it would change.
  const card = document.createElement('div');
  card.className = 'find';
  card.hidden = true;
  root.append(card);
  let shown = null;
  function look(item) {
    if (item?.id === shown) return;
    shown = item?.id ?? null;
    card.hidden = !item;
    if (!item) return;
    const { name, kind, lines } = describe(item);
    card.className = `find ${item.el ?? ''}`;
    card.replaceChildren(...[['b', name], ['small', kind], ...lines.filter((l) => l.tone === 'rule' || l.tone === 'curse').map((l) => ['p', l.text, l.tone])].map(([tag, text, tone]) => {
      const node = document.createElement(tag);
      node.textContent = text;
      if (tone) node.className = tone;
      return node;
    }));
  }

  function lay({ id, x, z, item, goods, coin, from }) {
    if (coin) things.gold({ id, x, z, from });
    if (item) things.drop({ id, x, z, item, from });
    const d = { id, x, z, item, goods, coin, look: item || coin ? id : things.coins({ x, z, n: Math.min(8, total(goods)), from }), asked: coin && from ? performance.now() + 520 : 0 };
    drops.set(id, d);
    if (from && item?.rank >= 3) audio.crow(ear(x, z));
  }
  function lift(id) {
    const d = drops.get(id);
    if (!d) return;
    things.take(d.look);
    drops.delete(id);
  }
  function stone(g) {
    graves.set(g.id, g);
    things.grave(g);
  }

  const HEAR = {
    loot(m) {
      for (const id of [...drops.keys()]) lift(id);
      for (const id of [...graves.keys()]) { things.dropGrave(id); graves.delete(id); }
      m.drops.forEach(lay);
      m.graves.forEach(stone);
      for (const id of opened) things.closeStash(id);
      opened.clear();
      for (const id of m.opened) { opened.add(id); things.openStash(id, { now: true }); }
    },
    paid: (m) => market.paid(m.n),
    mountKind: (m) => crowd.all.get(m.id)?.horse.select(m.kind),
    drop: lay,
    taken(m) {
      const d = drops.get(m.id);
      if (d && m.by === net.id) { if (d.item) audio.pickup({ near: 1 }); else audio.coin({ near: 1 }); }
      lift(m.id);
    },
    opened(m) { opened.add(m.id); things.openStash(m.id); audio.pickup({ near: 1 }); },
    grave: stone,
    dug(m) {
      const g = graves.get(m.id);
      if (g) audio.grave(ear(g.x, g.z));
      things.dropGrave(m.id);
      graves.delete(m.id);
    },
    bag({ t, note, ...m }) {
      market.sync(m, own);
      own = m;
      const now = JSON.stringify([m.blade, m.gun].map(({ story, ...i }) => i));
      if (now !== build) { build = now; equip({ blade: m.blade, gun: m.gun }); }
      ui.goods(m.goods);
      if (note) ui.say(note);
      if (counter && store.isOpen) store.show({ ...counter, own });
      if (m.trade && !bag.isOpen) bag.open(view()); else bag.update(view());
      if (m.trade) asked = null;
    },
    note: (m) => ui.say(m.text),
    asked(m) {
      asked = { id: m.id, until: performance.now() + 12000 };
      ui.say(`${crowd.all.get(m.id)?.name ?? 'Кто-то'} зовёт меняться.`);
    },
    lost(m) { lying = null; waiting?.(m); },
    down(m) { lying = { left: m.left, total: m.left }; },
    raised(m) { lying = null; waiting?.({ raised: true, by: m.by }); },
    wares({ who, list, hint }) { counter = { who, wares: list, hint: hint ?? (counter?.who === who ? counter.hint : null) }; bag.close(); store.show({ ...counter, own }); },
    roamer: (m) => folk.camp(m),
    convoy: (m) => convoy.tell(m.c),
    share: () => convoy.shared(),
    board: (m) => board.board(m),
    job: (m) => board.job(m),
  };

  return {
    graves, opened, bag, things, market, board,
    /** Any counter at all: a merchant's or the notice board. */
    store: { get isOpen() { return store.isOpen || board.isOpen; } },
    /** Lying on the ground while friends are about: { left, total }. */
    get lying() { return lying; },
    letGo() { send('letgo'); },
    get own() { return own; },
    /** Returns true when the message was about things. */
    hear(m) { if (!HEAR[m.t]) return false; HEAR[m.t](m); return true; },
    toggle() {
      if (board.isOpen) return board.close();
      if (store.isOpen) { counter = null; return store.close(); }
      if (bag.isOpen) { if (own?.trade) send('undeal'); bag.close(); shop = null; } else if (own) { audio.cloth({ near: 1 }); bag.open(view()); }
    },
    /** What the use button would do here: { label, run } or null. */
    offer(me) {
      const near = (o, r = REACH) => Math.hypot(o.x - me.x, o.z - me.z) < r;
      let best = null, least = REACH;
      for (const d of drops.values()) { const l = Math.hypot(d.x - me.x, d.z - me.z); if (d.item && l < least) { least = l; best = d; } }
      look(best?.item);
      // Between a grave and a thing beside it the nearer one takes the key.
      const grave = [...graves.values()].filter((g) => near(g)).sort((a, b) => Math.hypot(a.x - me.x, a.z - me.z) - Math.hypot(b.x - me.x, b.z - me.z))[0];
      if (best && !(grave && Math.hypot(grave.x - me.x, grave.z - me.z) < least)) return { label: 'Взять', run: () => send('pick', { id: best.id }) };
      if (grave) return { label: grave.own ? 'Вернуть своё' : 'Раскопать', run: () => send('dig', { id: grave.id }) };
      for (const s of STASHES) if (!opened.has(s.id) && near(s)) return { label: 'Вскрыть', run: () => send('open', { id: s.id }) };
      if (convoy.near(me)) return { label: 'Забрать груз', run: () => { audio.pickup({ near: 1 }); send('cargo'); } };
      if (board.near(me)) return { label: board.held?.ready ? 'Получить награду' : 'Доска заказов', run: () => board.ask() };
      const who = folk.near(me);
      if (who && who !== 'smith') return { label: who === 'trader' ? 'Лавка' : 'Торговец', run: () => { audio.cloth({ near: 1 }); send('wares', { who }); } };
      if (near(SMITH, SMITH.r)) return { label: 'Кузнец', run: () => { shop = 'smith'; bag.open(view()); } };
      if (market.canBuy(me)) return { pay: true, label: 'Держи · ' + market.stall.name, run() {} };
      if (asked && performance.now() > asked.until) asked = null;
      for (const o of crowd.all.values()) {
        const p = o.hero.group.position;
        if (!o.hero.group.visible || !near(p, 3)) continue;
        if (asked?.id === o.id) return { label: 'Согласиться на обмен', run: () => send('ask', { id: o.id }) };
        if (me.idle > 1.2) return { label: 'Меняться', run: () => send('ask', { id: o.id }) };
      }
      return null;
    },
    /** Asks the server what death costs. Without an answer one simply wakes in the town. */
    async bury() {
      bag.close();
      store.close();
      board.close();
      shop = counter = lying = null;
      look(null);
      send('died');
      const told = await Promise.race([new Promise((r) => (waiting = r)), new Promise((r) => { const ask = () => (lying ? setTimeout(ask, 1000) : r()); setTimeout(ask, 2500); })]);
      waiting = null;
      return told ?? { lines: [], wake: null };
    },
    update(dt, time, night, me) {
      things.update(dt, time, night, me);
      if (lying) lying.left = Math.max(0, lying.left - dt);
      if ((wanted -= dt) > 0) return;
      wanted = 0.1;
      for (const d of drops.values()) {
        if (d.coin && own?.coins >= PURSE) continue;
        if (d.item || performance.now() < d.asked || Math.hypot(d.x - me.x, d.z - me.z) > POCKET) continue;
        d.asked = performance.now() + 1000;
        send('pick', { id: d.id });
      }
      if (board.isOpen && !board.near(me)) board.close();
      if (counter && !folk.near(me)) { counter = null; store.close(); }
      if (shop && Math.hypot(SMITH.x - me.x, SMITH.z - me.z) > SMITH.r + 2) { shop = null; bag.close(); }
    },
  };
}
