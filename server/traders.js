// The shopkeeper in the town and the one who wanders. Their goods are the same for everybody and change every game day: who comes first takes the best.
import { BAG, handOf, isRust, makeItem } from '../shared/forge.js';
import { PURSE } from '../shared/market.js';
import { STALLS } from '../shared/stalls.js';
import { ASK, BARTER, GIVES, ROAMER, STOCK, TRADER } from '../shared/trade.js';
import { rng } from '../shared/world.js';

export class Traders {
  constructor(loot) { Object.assign(this, { loot, day: 0, shelves: {}, post: null }); }

  /** Turns the page when a new day has begun. True when it has. */
  dawn() {
    const { day } = this.loot;
    if (day === this.day) return false;
    this.day = day;
    const r = rng(day * 7919 + 13);
    this.post = STALLS[Math.floor(r() * STALLS.length)];
    for (const [who, ranks] of Object.entries(STOCK)) {
      this.shelves[who] = ranks.map((rank, i) => makeItem(r, { id: `${who}-${day}-${i}`, rank, hand: i % 2 ? 'gun' : 'blade', from: 'chest', place: who === 'trader' ? 'Лавка' : 'Повозка торговца', day }))
        .map((item) => ({ item: { ...item, curse: who === 'trader' ? null : item.curse }, price: ASK[item.rank] }));
    }
    return true;
  }
  where() { this.dawn(); const { x, z, rot } = this.post; return { t: 'roamer', x, z, rot }; }
  near(p, who) {
    const at = who === 'trader' ? TRADER : who === 'roamer' ? { ...ROAMER, x: this.post.x, z: this.post.z } : null;
    return at && p.s[11] > 0 && Math.hypot(p.s[0] - at.x, p.s[1] - at.z) < at.r + 2.5;
  }
  show(p, who) { this.loot.send(p, { t: 'wares', who, list: this.shelves[who], hint: who === 'trader' ? `Говорят, бродячий торговец сегодня ${this.post.name}.` : null }); }

  hear(p, m) {
    if (!['wares', 'buy', 'sell', 'barter'].includes(m.t)) return false;
    this.dawn();
    const { who } = m, { loot } = this, { own } = p;
    if (typeof who !== 'string' || !Object.hasOwn(STOCK, who) || !this.near(p, who) || p.deal) return true;
    const say = (text) => loot.send(p, { t: 'note', text });
    if (m.t === 'buy') {
      const i = this.shelves[who].findIndex((o) => o.item.id === m.id), w = this.shelves[who][i];
      if (!w) say('Уже продано.');
      else if (own.coins - (p.paid ?? 0) < w.price) say(`Не хватает монет: ${w.price - own.coins + (p.paid ?? 0)}.`);
      else if (own.bag.length >= BAG && !isRust(own[handOf(w.item)])) say('Сумка полна.');
      else {
        own.coins -= w.price;
        this.shelves[who].splice(i, 1);
        loot.receive(p, { ...w.item, id: loot.id() });
        loot.tell(p);
        for (const q of loot.players.values()) if (this.near(q, who)) this.show(q, who);
        return true;
      }
    } else if (m.t === 'sell') {
      const item = own.bag.find((i) => i.id === m.id);
      if (!item) return true;
      if (own.coins >= PURSE) { say('Кошель полон. Потрать сначала.'); return true; }
      own.bag = own.bag.filter((i) => i !== item);
      own.coins = Math.min(PURSE, own.coins + GIVES[item.rank]);
      // What people bring stands on the shelf until the evening.
      this.shelves[who].push({ item, price: ASK[item.rank] });
      if (this.shelves[who].length > 8) this.shelves[who].splice(STOCK[who].length, 1);
      loot.tell(p);
    } else if (m.t === 'barter') {
      const need = typeof m.what === 'string' && Object.hasOwn(BARTER, m.what) ? BARTER[m.what] : 0;
      if (!need || own.goods[m.what] < need) return true;
      if (own.coins >= PURSE) { say('Кошель полон. Потрать сначала.'); return true; }
      own.goods[m.what] -= need;
      own.coins++;
      loot.tell(p);
    }
    this.show(p, who);
    return true;
  }
}
