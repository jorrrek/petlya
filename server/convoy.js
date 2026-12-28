// The guarded wagon on the roads: sets out by itself, stops when its guard is attacked, and once the guard is dead
// everybody who fought may take his own share. Nobody has to hurry ahead of a friend.
import { ACT } from '../shared/foes.js';
import { CONVOY, GUARD, ROUTES, placeBy, wagonAt, wagonBlocks } from '../shared/convoy.js';
import { scatter } from './market.js';

const gap = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

export class Convoy {
  /** host: { realm, loot, growth, players, all(msg), send(p, msg), rand } */
  constructor(host) {
    Object.assign(this, { rand: Math.random }, host);
    this.now = null; // the one on the road
    this.wait = CONVOY.first;
    this.serial = 0;
    this.due = 0;
  }

  /** What everybody is told: enough to work out the place for oneself. */
  where() {
    const c = this.now;
    return { t: 'convoy', c: c && { id: c.id, route: c.route, s: Math.round(c.s * 100) / 100, v: c.v, state: c.state, guard: this.guard().length } };
  }
  greet(p) { this.send(p, this.where()); if (this.now?.took.has(p.key)) this.send(p, { t: 'share' }); }
  tell() { this.due = 2; this.all(this.where()); }
  guard() { return this.now.pack.members.filter((f) => f.act !== ACT.dead); }

  /** Sets out, unless somebody stands right where it would appear. */
  start(route = Math.floor(this.rand() * ROUTES.length), s = 0) {
    const at = wagonAt(route, s), { realm } = this;
    if (this.now || [...realm.players.values()].some((p) => gap(p, at) < 45)) return false;
    const pack = { members: [] }, c = (this.now = { id: ++this.serial, route, s, v: CONVOY.speed, state: 'rolls', at, pack, helped: new Set(), took: new Set(), left: 0 });
    pack.post = (f) => ({ ...placeBy(c.at, f.post.ahead, f.post.left), face: c.at.face, v: c.v });
    for (const post of GUARD) {
      const spot = placeBy(at, post.ahead, post.left), f = realm.spawn(post.kind, spot.x, spot.z, pack);
      f.post = post;
      f.face = at.face;
      if (f.k.mounted) f.way = at.face;
    }
    this.tell();
    return true;
  }

  end() {
    for (const f of [...this.now.pack.members]) this.realm.remove(f);
    this.now = null;
    this.realm.blocks = [];
    const [a, b] = CONVOY.rest;
    this.wait = a + this.rand() * (b - a);
    this.tell();
  }

  /** One of the guard has fallen. Whoever gets the experience for him has a share in the load. */
  fallen(f, by) {
    if (!this.now?.pack.members.includes(f)) return;
    for (const p of this.growth.heirs(f, by)) this.now.helped.add(p.key);
  }

  step(dt) {
    const c = this.now, { realm } = this;
    if (!c) {
      // The clock stands while nobody is about.
      if ((this.wait -= dt) <= 0 && !this.start()) this.wait = 5;
      return;
    }
    const alive = this.guard(), people = [...realm.players.values()], near = (r) => people.some((p) => gap(p, c.at) < r);
    if (c.state === 'open') {
      if ((c.left -= dt) <= 0 && (!near(45) || c.left < -120)) return this.end();
    } else if (!alive.length) {
      // Fallen without anybody's help (it happens: fire burns on after its owner has left) there is nothing to share.
      if (!c.helped.size) return this.end();
      Object.assign(c, { state: 'open', v: 0, left: CONVOY.open });
      this.tell();
    } else {
      const busy = alive.some((f) => (f.target !== null && gap(f, c.at) < CONVOY.lure * 3) || f.goHome), state = busy ? 'stands' : 'rolls';
      if (state !== c.state) { c.state = state; c.v = busy ? 0 : CONVOY.speed; this.tell(); }
      c.s += c.v * dt;
      c.at = wagonAt(c.route, c.s);
      if (c.s >= ROUTES[c.route].length && (!near(60) || c.s > ROUTES[c.route].length + 60)) return this.end();
      if (c.s >= ROUTES[c.route].length) c.at = wagonAt(c.route, ROUTES[c.route].length);
    }
    realm.blocks = wagonBlocks(c.at, c.state !== 'open');
    if ((this.due -= dt) <= 0) this.tell();
  }

  hear(p, m) {
    if (m.t !== 'cargo') return false;
    const c = this.now, at = this.loot.at(p);
    if (c?.state !== 'open' || p.s[11] <= 0 || gap(at, c.at) > CONVOY.reach + 1.5 || c.took.has(p.key)) return true;
    if (!c.helped.has(p.key)) { this.send(p, { t: 'note', text: 'Груз берут те, кто бился с охраной.' }); return true; }
    c.took.add(p.key);
    const { loot } = this, back = placeBy(c.at, -3, 0), from = { x: (back.x + at.x) / 2, z: (back.z + at.z) / 2 }, n = (a, b) => a + Math.floor(this.rand() * (b - a + 1));
    loot.lay({ item: loot.weapon('cart', c.at, 1.2 + loot.luckOf(p), null, 2) }, from, 1.2);
    scatter(loot, from, 5);
    loot.lay({ goods: { ash: n(3, 5), hide: n(2, 4), bone: n(1, 3) } }, from, 1);
    this.growth.earn(p, 40);
    this.send(p, { t: 'share' });
    return true;
  }
}
