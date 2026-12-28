// Everything that changes hands: finds on the ground, hiding places, graves, the smith and trades between people.
import fs from 'node:fs/promises';
import path from 'node:path';
import { PURSE } from '../shared/market.js';
import { scatter } from './market.js';
import { CURSED_WAKES } from '../shared/cursed.js';
import { BLADES, GUNS } from '../shared/arsenal.js';
import { BAG, PRICE, graft, graftTrouble, handOf, isRust, makeItem, rankOf, reforge, rusty } from '../shared/forge.js';
import { levelOf } from '../shared/tree.js';
import { STASHES } from '../shared/trails.js';
import { CURSED_Z, DAY_LENGTH, PLACES, collide, nightness, placeAt } from '../shared/world.js';

const REFILL = 2 * DAY_LENGTH * 1000; // ms until a hiding place is worth opening again
const LIES = 600; // seconds a find stays on the ground
const REACH = 3.6; // a little more than the client allows, for the road
const SMITH = { x: 12.5, z: 172, r: 7 };
const GOODS = ['ash', 'hide', 'bone', 'brand'];
const LOOT = {
  coyote: { weapon: 0.015, goods: { hide: [0.8, 1, 1], bone: [0.5, 1, 1] } },
  gunman: { weapon: 0.09, hand: 'gun', goods: { hide: [0.35, 1, 1], ash: [0.2, 1, 1] } },
  cutter: { weapon: 0.09, hand: 'blade', goods: { hide: [0.35, 1, 1], ash: [0.2, 1, 1] } },
  dead: { weapon: 0.05, goods: { ash: [0.85, 1, 2], bone: [0.3, 1, 1] } },
  brute: { weapon: 0.6, luck: 0.8, goods: { ash: [1, 3, 5], hide: [1, 1, 3], bone: [1, 1, 3] } },
  rider: { weapon: 0.14, luck: 0.3, hand: 'blade', goods: { hide: [0.7, 1, 2], ash: [0.3, 1, 1] } },
  raider: { weapon: 0.14, luck: 0.3, hand: 'gun', goods: { hide: [0.7, 1, 2], ash: [0.3, 1, 1] } },
  hangman: { weapon: 1, luck: 5, least: 3, goods: { ash: [1, 8, 12], brand: [1, 1, 1] } },
};
const PITY = 14; // kills without a weapon after which some plain one is certain
const ELITE = { weapon: 0.55, luck: 1.5 };

const none = () => ({ ash: 0, hide: 0, bone: 0, brand: 0 });
const total = (goods) => GOODS.reduce((n, g) => n + (goods[g] ?? 0), 0);
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

const count = (v) => Math.max(0, Number.isFinite(+v) ? +v : 0);
const real = (item, slot) => !!item && typeof item === 'object' && item.id != null && (slot === 'blade' ? BLADES : slot === 'gun' ? GUNS : { ...BLADES, ...GUNS })[item.type] !== undefined && Array.isArray(item.rules) && Array.isArray(item.story?.owners);
/** A save damaged by a crash or by hand must not take the server down. What makes no sense is laid aside in `odd`, never thrown away. */
function sound(own) {
  const rust = rusty(), odd = [...(Array.isArray(own.odd) ? own.odd : [])];
  for (const slot of ['blade', 'gun']) if (!real(own[slot], slot)) { if (own[slot]) odd.push(own[slot]); own[slot] = rust[slot]; }
  const bag = Array.isArray(own.bag) ? own.bag : [];
  own.bag = bag.filter((i) => real(i));
  odd.push(...bag.filter((i) => i && !real(i)));
  own.goods = Object.fromEntries(GOODS.map((g) => [g, count(own.goods?.[g])]));
  for (const k of ['coins', 'grabReady', 'streak', 'kills', 'xp', 'dry']) own[k] = count(own[k]);
  if (!own.opened || typeof own.opened !== 'object') own.opened = {};
  if (odd.length) own.odd = odd;
  return own;
}

export class Loot {
  /** host: { players, realm, send(p, msg), all(msg, except), clock(), file, friends(p, q), rand } */
  constructor(host) {
    Object.assign(this, { rand: Math.random, friends: () => false, waits: () => false }, host);
    this.drops = new Map();
    this.graves = new Map();
    this.serial = Date.now();
  }

  async restore() {
    try { for (const g of JSON.parse(await fs.readFile(this.file, 'utf8'))) if (g?.id != null && Array.isArray(g.items) && g.goods) this.graves.set(g.id, g); } catch { /* the first evening: nobody has died yet */ }
  }
  /** Graves are forever, so they go to the disk at once. Writes queue up behind each other. */
  keep() {
    this.writing = (this.writing ?? Promise.resolve()).then(async () => {
      await fs.mkdir(path.dirname(this.file), { recursive: true });
      await fs.writeFile(`${this.file}.tmp`, JSON.stringify([...this.graves.values()]));
      await fs.rename(`${this.file}.tmp`, this.file);
    }).catch((e) => console.error('graves not saved:', e.message));
    return this.writing;
  }

  id() { return (this.serial++).toString(36); }
  get night() { return nightness((this.clock() / DAY_LENGTH) % 1) > 0.5; }
  get day() { return 1 + Math.floor(Date.now() / 1000 / DAY_LENGTH) % 9999; }
  at(p) { return { x: p.s[0], z: p.s[1] }; }

  // ---------- one person's things ----------

  /** old: what the save file remembers. */
  arrive(p, old) {
    p.own = sound({ ...rusty(), bag: [], goods: none(), coins: 0, mount: 'horse', raccoon: false, panther: false, grabReady: 0, streak: 0, opened: {}, dry: 8, kills: 0, xp: 0, perks: [], ...(old.own ?? {}) });
    p.build = { blade: p.own.blade, gun: p.own.gun };
  }
  greet(p) {
    this.send(p, { t: 'loot', drops: [...this.drops.values()], graves: [...this.graves.values()].map((g) => this.stone(g, p)), opened: this.openedBy(p) });
    this.tell(p);
  }
  openedBy(p) { return Object.keys(p.own.opened).filter((id) => Date.now() - p.own.opened[id] < REFILL); }
  stone(g, p) { return { id: g.id, x: g.x, z: g.z, name: g.name, own: g.owner === p.key, rich: g.items.length > 0 }; }

  /** The bag as its owner sees it. */
  tell(p, note = null) {
    const { blade, gun, bag, goods } = p.own, d = p.deal;
    const trade = d && { name: d.with.name, mine: d.mine, mineOk: d.ok, theirs: d.with.deal.mine.map((id) => d.with.own.bag.find((i) => i.id === id)).filter(Boolean), theirsOk: d.with.deal.ok };
    const { coins, raccoon, panther, mount, grabReady } = p.own;
    this.send(p, { t: 'bag', blade, gun, bag, goods, coins, raccoon, panther, mount, paid: p.paid ?? 0, grabWait: Math.max(0, grabReady - Date.now()), trade: trade ?? null, price: PRICE, ...(note ? { note } : {}) });
  }

  give(p, goods) {
    for (const g of GOODS) p.own.goods[g] += goods[g] ?? 0;
  }

  hold(p, item) {
    const slot = handOf(item), was = p.own[slot];
    p.own.bag = p.own.bag.filter((i) => i.id !== item.id);
    if (!isRust(was)) p.own.bag.push(was);
    p.own[slot] = item;
    this.dressed(p);
  }
  dressed(p) {
    p.build = { blade: p.own.blade, gun: p.own.gun };
    this.all({ t: 'gear', id: p.id, build: p.build });
  }

  /** A find goes into the hands at once if only rust is there. */
  receive(p, item) {
    if (item.story.owners.at(-1) !== p.name) item.story.owners = [...item.story.owners, p.name].slice(-6);
    if (isRust(p.own[handOf(item)])) this.hold(p, item);
    else p.own.bag.push(item);
  }

  // ---------- on the ground ----------

  lay(thing, from, spread = 1.1) {
    const a = this.rand() * 6.28, p = { x: from.x + Math.sin(a) * spread, z: from.z + Math.cos(a) * spread * 0.8 };
    collide(p, 0.5);
    const d = { id: this.id(), x: Math.round(p.x * 100) / 100, z: Math.round(p.z * 100) / 100, ...thing };
    this.drops.set(d.id, { ...d, until: this.realm.now + LIES * (thing.item?.rank > 2 ? 6 : 1) });
    this.all({ t: 'drop', ...d, from: { x: from.x, z: from.z } });
  }
  pick(p, id) {
    const d = this.drops.get(id);
    if (!d || dist(d, this.at(p)) > REACH + 2) return;
    if (d.coin) {
      if (p.own.coins >= PURSE || p.s[11] <= 0 || dist(d, this.at(p)) > 2.8) return;
      p.own.coins++;
    } else if (d.item) {
      if (p.own.bag.length >= BAG && !isRust(p.own[handOf(d.item)])) return this.send(p, { t: 'note', text: 'Сумка полна.' });
      this.receive(p, d.item);
    } else this.give(p, d.goods);
    this.drops.delete(id);
    this.all({ t: 'taken', id, by: p.id });
    this.tell(p);
  }

  /** People who have been here for long are told where to look. */
  luckOf(p) { return (levelOf(p.own.xp ?? 0).level / 18) * 1.5 + (this.night ? 0.4 : 0); }
  weapon(from, spot, luck, hand, least = 1) {
    return makeItem(this.rand, { id: this.id(), rank: Math.max(least, rankOf(this.rand, luck)), hand, from, place: placeAt(spot.x, spot.z), day: this.day });
  }

  /** An enemy died. Good things happen more often at night, in the Cursed Lands and to those who are being hunted. */
  fallen(f, by) {
    const p = by && this.players.get(by.id), table = LOOT[f.was ?? f.kind];
    if (!p || !table) return;
    const { h } = this.realm.how, hand = h === 'charm' ? null : h;
    if (hand) { const w = p.own[hand]; if (!isRust(w)) w.story.kills++; }
    p.own.kills++;
    scatter(this, f, f.kind === 'hangman' ? 8 : f.kind === 'brute' ? 4 : f.elite ? 3 : f.was || f.k?.mounted ? 2 : 1);
    const greedy = p.build.blade.curse === 'greed' || p.build.gun.curse === 'greed', luck = (table.luck ?? 0) + this.luckOf(p) + (f.z < CURSED_Z ? 0.7 : 0) + (f.hunts ? 1 : 0) + (f.elite ? ELITE.luck : 0), chance = f.elite ? Math.max(ELITE.weapon, table.weapon) : table.weapon;
    const sure = p.own.dry >= PITY;
    if (sure || this.rand() < chance * (this.night ? 1.4 : 1) * (greedy ? 2 : 1) * (f.hunts ? 2 : 1)) {
      p.own.dry = 0;
      this.lay({ item: this.weapon(f.k?.thrown ?? f.kind, f, luck, table.hand, table.least) }, f);
    } else p.own.dry++;
    const goods = {};
    for (const [g, [chance, a, b]] of Object.entries(table.goods)) if (this.rand() < chance) goods[g] = (a + Math.floor(this.rand() * (b - a + 1))) * (greedy ? 2 : 1);
    if (total(goods)) this.lay({ goods }, f, 0.5);
  }

  open(p, id) {
    const s = STASHES.find((o) => o.id === id);
    if (!s || dist(s, this.at(p)) > REACH + 1 || this.openedBy(p).includes(id)) return;
    p.own.opened[id] = Date.now();
    this.send(p, { t: 'opened', id });
    const luck = (s.rank - 1) * 0.8 + this.luckOf(p) + (s.z < CURSED_Z ? 0.5 : 0), from = { x: s.x, z: s.z + 0.5 };
    if (this.rand() < [0, 0.35, 0.6, 1][s.rank]) this.lay({ item: this.weapon(s.look, s, luck, null, s.rank === 3 ? 2 : 1) }, from, 1.5);
    scatter(this, from, s.rank + 1);
    this.lay({ goods: { ash: s.rank + Math.floor(this.rand() * 3), hide: 1 + Math.floor(this.rand() * 2), bone: Math.floor(this.rand() * 3) } }, from, 1.2);
  }

  // ---------- death ----------

  /** Losses grow with every death in a row; coming back to the town alive forgives them. */
  died(p) {
    const { own } = p, at = this.at(p);
    this.leaveDeal(p);
    own.streak++;
    const level = [own.blade, own.gun].some((i) => i.curse === 'greed') ? 4 : Math.max(1, Math.min(4, own.streak) - (own.perks?.includes('digger') ? 1 : 0)), goods = none(), items = [], lines = [];
    for (const g of GOODS) { goods[g] = level === 1 ? Math.ceil(own.goods[g] / 2) : own.goods[g]; own.goods[g] -= goods[g]; }
    if (level >= 3) items.push(...own.bag.splice(0));
    if (level >= 4) {
      const held = ['blade', 'gun'].filter((s) => !isRust(own[s]));
      if (held.length) {
        const slot = held[Math.floor(this.rand() * held.length)];
        items.push(own[slot]);
        own[slot] = rusty()[slot];
        this.dressed(p);
        lines.push(`${items.at(-1).nick}: выпало из руки.`);
      }
    }
    const cursed = at.z < CURSED_Z, spot = cursed ? CURSED_WAKES.reduce((a, b) => (dist(b, at) < dist(a, at) ? b : a)) : { x: PLACES.town.x + 2, z: PLACES.town.z + 6 };
    if (total(goods) || items.length) {
      const g = { id: this.id(), owner: p.key, name: p.name, x: Math.round(at.x * 10) / 10, z: Math.round(at.z * 10) / 10, goods, items };
      this.graves.set(g.id, g);
      this.keep();
      for (const q of this.players.values()) this.send(q, { t: 'grave', ...this.stone(g, q) });
      if (total(goods)) lines.push(level === 1 ? 'Половина добычи осталась в могиле.' : 'Вся добыча осталась в могиле.');
      if (level >= 3 && items.length) lines.push('Оружие из сумки осталось в могиле.');
    } else lines.push('Терять было нечего.');
    lines.push(level < 4 ? `Умрёшь ещё раз, потеряешь больше. Смертей подряд: ${own.streak}.` : `Смертей подряд: ${own.streak}.`);
    if (cursed) lines.push('Могилу в Проклятых землях откроет любой.');
    this.send(p, { t: 'lost', lines, wake: { x: spot.x, z: spot.z } });
    this.tell(p);
  }

  dig(p, id) {
    const g = this.graves.get(id);
    if (!g || dist(g, this.at(p)) > REACH + 1) return;
    if (g.owner !== p.key && g.z >= CURSED_Z && !this.friends(p, g.owner)) return this.send(p, { t: 'note', text: 'Чужая могила. Здесь её не тронуть.' });
    this.give(p, g.goods);
    g.goods = none();
    const mine = g.owner === p.key;
    while (g.items.length && (p.own.bag.length < BAG || isRust(p.own[handOf(g.items[0])]))) this.receive(p, g.items.shift());
    if (g.items.length) this.send(p, { t: 'note', text: 'Сумка полна. Остальное ждёт в могиле.' });
    else { this.graves.delete(id); this.all({ t: 'dug', id }); }
    this.keep();
    if (mine) this.send(p, { t: 'note', text: 'Ты вернул своё.' });
    this.tell(p);
  }

  /** Once a second: old finds vanish, and the living who made it home are forgiven. */
  tick() {
    for (const d of this.drops.values()) if (d.until < this.realm.now) { this.drops.delete(d.id); this.all({ t: 'taken', id: d.id, by: 0 }); }
    for (const p of this.players.values()) {
      const home = p.s[11] > 0 && dist(this.at(p), PLACES.town) < 40;
      if (home && p.own.streak && p.outside) { p.own.streak = 0; this.send(p, { t: 'note', text: 'Дошёл живым. Долг смерти списан.' }); }
      p.outside = !home;
      if (p.deal && dist(this.at(p), this.at(p.deal.with)) > 9) this.leaveDeal(p);
    }
  }

  // ---------- the smith and trades ----------

  atSmith(p) { return dist(this.at(p), SMITH) < SMITH.r; }
  pay(p, price) {
    if (GOODS.some((g) => p.own.goods[g] < (price[g] ?? 0))) return false;
    for (const g of GOODS) p.own.goods[g] -= price[g] ?? 0;
    return true;
  }
  swap(p, next) {
    if (p.own.blade.id === next.id || p.own.gun.id === next.id) { p.own[handOf(next)] = next; this.dressed(p); } else p.own.bag = p.own.bag.map((i) => (i.id === next.id ? next : i));
  }
  find(p, id) { return [p.own.blade, p.own.gun, ...p.own.bag].find((i) => i.id === id); }

  static differ(a, b) {
    const say = (name, x, y) => `${name}: ${y > x ? '+' : '−'}${Math.abs(Math.round((y - x) * 100))}%`;
    return [say('Урон', a.power, b.power), ...a.rules.map((r, i) => say(i ? 'Второе правило' : 'Правило', r.k, b.rules[i].k))].join('. ') + '.';
  }

  leaveDeal(p) {
    if (!p.deal) return;
    const q = p.deal.with;
    p.deal = q.deal = null;
    p.asks = q.asks = null;
    this.tell(p);
    this.tell(q);
  }

  // ---------- requests ----------

  /** Returns true when the message was one of ours. */
  hear(p, m) {
    const id = String(m.id ?? '').slice(0, 24), item = m.id && this.find(p, id);
    switch (m.t) {
      case 'pick': this.pick(p, id); return true;
      case 'open': this.open(p, id); return true;
      case 'dig': this.dig(p, id); return true;
      case 'died': if (p.s[11] <= 0 && !p.buried) { p.buried = true; if (!this.waits(p)) this.died(p); } return true;
      case 'equip': if (item && !isRust(item) && p.own.bag.includes(item) && !p.deal) { this.hold(p, item); this.tell(p); } return true;
      case 'throw':
        if (item && p.own.bag.includes(item) && !p.deal) { p.own.bag = p.own.bag.filter((i) => i !== item); this.lay({ item }, this.at(p)); this.tell(p); }
        return true;
      case 'reforge':
        if (item && !isRust(item) && this.atSmith(p) && this.pay(p, PRICE.reforge)) { const next = reforge(this.rand, item); this.swap(p, next); this.tell(p, Loot.differ(item, next)); }
        return true;
      case 'graft': {
        const to = this.find(p, String(m.to ?? ''));
        if (!item || !to || item === to || isRust(item) || !this.atSmith(p)) return true;
        const no = graftTrouble(item, to);
        if (no) { this.tell(p, no); return true; }
        if (!this.pay(p, PRICE.graft)) return true;
        p.own.bag = p.own.bag.filter((i) => i !== item);
        for (const s of ['blade', 'gun']) if (p.own[s] === item) { p.own[s] = rusty()[s]; this.dressed(p); }
        this.swap(p, graft(this.rand, item, to));
        this.tell(p, 'Правило прижилось.');
        return true;
      }
      case 'ask': {
        // Both must press: the first one asks, the second one agrees.
        const q = this.players.get(Number(m.id));
        if (!q || q === p || p.deal || q.deal || dist(this.at(p), this.at(q)) > 7) return true;
        if (q.asks !== p.id) { p.asks = q.id; this.send(q, { t: 'asked', id: p.id }); this.send(p, { t: 'note', text: `${q.name} увидит, что ты зовёшь меняться.` }); return true; }
        p.asks = q.asks = null;
        p.deal = { with: q, mine: [], ok: false };
        q.deal = { with: p, mine: [], ok: false };
        this.tell(p);
        this.tell(q);
        return true;
      }
      case 'offer':
        if (p.deal && item && p.own.bag.includes(item)) {
          const { mine } = p.deal;
          p.deal.mine = mine.includes(id) ? mine.filter((i) => i !== id) : [...mine, id];
          p.deal.ok = p.deal.with.deal.ok = false;
          this.tell(p);
          this.tell(p.deal.with);
        }
        return true;
      case 'accept': {
        // `sees` is what the player had on the screen when he agreed.
        const d = p.deal, q = d?.with;
        if (!d || String(m.sees) !== q.deal.mine.join()) return true;
        d.ok = true;
        if (q.deal.ok) {
          const take = (a) => a.deal.mine.map((i) => a.own.bag.find((o) => o.id === i)).filter(Boolean), a = take(p), b = take(q);
          if (p.own.bag.length - a.length + b.length > BAG || q.own.bag.length - b.length + a.length > BAG) { d.ok = q.deal.ok = false; this.tell(p, 'Не влезет в сумку.'); this.tell(q, 'Не влезет в сумку.'); return true; }
          p.own.bag = p.own.bag.filter((i) => !a.includes(i));
          q.own.bag = q.own.bag.filter((i) => !b.includes(i));
          b.forEach((i) => this.receive(p, i));
          a.forEach((i) => this.receive(q, i));
          p.deal = q.deal = null;
          this.tell(p, 'Сделка есть.');
          this.tell(q, 'Сделка есть.');
        } else { this.tell(p); this.tell(q); }
        return true;
      }
      case 'undeal': this.leaveDeal(p); return true;
      default: return false;
    }
  }

  leave(p) { this.leaveDeal(p); }
}
