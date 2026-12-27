// Fills the county with enemies around the people in it, and clears it behind them.
import { SPAWNS } from '../shared/layout.js';
import { TRAILS } from '../shared/trails.js';
import { ACT } from '../shared/foes.js';
import { HILL } from '../shared/hangman.js';
import { DAY_LENGTH, EDGE, PLACES, clamp, nightness } from '../shared/world.js';

const NEAR = 85, HIDDEN = 40, FAR = 125; // appears inside NEAR but never closer than HIDDEN; forgotten beyond FAR
const REST = [240, 380]; // seconds until a cleared place is taken again
const BOSS_REST = 180; // seconds after his death
const pick = (r, [a, b]) => a + Math.floor(r() * (b - a + 1));

/** Who comes in a group of this kind. Bandits are mostly gunmen with somebody who prefers the blade. */
const GROUPS = {
  bandits: (n) => Array.from({ length: n }, (_, i) => (i % 3 === 1 ? 'cutter' : i % 3 === 2 && n > 3 ? 'cutter' : 'gunman')),
  dead: (n) => Array(n).fill('dead'),
  coyotes: (n) => Array(n).fill('coyote'),
  brute: () => ['brute'],
};

export class Wild {
  constructor(realm, rand = Math.random) {
    this.realm = realm;
    this.rand = rand;
    this.wait = 0;
    this.spots = [
      ...SPAWNS.map((s) => ({ ...s, at: s })),
      ...TRAILS.map((t) => ({ ...t, count: [t.count, t.count], r: 3, trail: t })),
    ].map((s) => ({ ...s, pack: null, free: 0 }));
    this.boss = null;
    this.bossAt = 0; // when the hill may be taken again
    realm.reset = () => this.forget(20);
  }

  // ---------- the hill ----------

  /** At night he is there by himself. The bell brings him at any hour: true if he heard it. */
  call() {
    if (this.boss || this.realm.now < this.bossAt) return false;
    // He comes on foot out of the dark, from the side where nobody is.
    const near = [...this.realm.players.values()].reduce((a, p) => { const d = Math.hypot(p.x - HILL.x, p.z - HILL.z); return d < a.d ? { d, p } : a; }, { d: Infinity, p: null });
    const a = near.d < 60 ? Math.atan2(HILL.x - near.p.x, HILL.z - near.p.z) : 0, far = near.d < 60 ? 34 : 0;
    this.boss = this.realm.spawn('hangman', clamp(HILL.x + Math.sin(a) * far, -EDGE + 6, EDGE - 6), clamp(HILL.z + Math.cos(a) * far, -EDGE + 6, EDGE - 6));
    return true;
  }
  forget(rest) {
    if (this.boss) this.realm.remove(this.boss);
    this.boss = null;
    this.bossAt = this.realm.now + rest;
  }
  hill(gap, night) {
    const b = this.boss;
    if (!b) { if (night && gap(HILL) < 110) this.call(); return; }
    if (b.act === ACT.dead) { this.boss = null; this.bossAt = this.realm.now + BOSS_REST; return; }
    if (!b.mind.ready && gap(b) > 120) this.forget(0);
  }

  step(dt, clock) {
    if ((this.wait -= dt) > 0) return;
    this.wait = 0.5;
    const people = [...this.realm.players.values()], night = nightness((clock / DAY_LENGTH) % 1) > 0.5;
    const gap = (p) => people.reduce((d, o) => Math.min(d, Math.hypot(o.x - p.x, o.z - p.z)), Infinity);
    this.hill(gap, night);
    for (const s of this.spots) {
      if (s.pack) this.tend(s, gap, night);
      else if (this.realm.now >= s.free && (s.when === 'any' || (s.when === 'night') === night)) this.fill(s, gap);
    }
  }

  tend(s, gap, night) {
    const alive = s.pack.members.filter((f) => f.act !== ACT.dead);
    if (!alive.length) { s.pack = null; s.free = this.realm.now + REST[0] + this.rand() * (REST[1] - REST[0]); return; }
    const over = s.when !== 'any' && (s.when === 'night') !== night;
    // The dead go back into the ground at dawn; everybody else simply is not there when nobody looks.
    if (over && s.kind === 'dead') { for (const f of alive) this.realm.die(f, 0, 0, null); return; }
    if (alive.every((f) => gap(f) > (over ? 55 : FAR))) {
      for (const f of s.pack.members) this.realm.remove(f);
      s.pack = null;
    }
  }

  fill(s, gap) {
    // A walking group may be met at any point of its way.
    const n = s.trail?.points.length, start = n ? Math.floor(this.rand() * n) : 0;
    const at = s.trail ? { x: s.trail.points[start][0], z: s.trail.points[start][1] } : s;
    const d = gap(at);
    if (d > NEAR || d < HIDDEN || Math.hypot(at.x - PLACES.town.x, at.z - PLACES.town.z) < 60) return;
    const pack = { members: [], trail: s.trail ? { points: s.trail.points, loop: s.trail.loop, at: start, way: this.rand() < 0.5 ? 1 : -1 } : null };
    for (const kind of GROUPS[s.kind](pick(this.rand, s.count))) {
      const a = this.rand() * 6.28, r = s.trail ? this.rand() * 3 : s.r * (0.2 + 0.6 * this.rand());
      const f = this.realm.spawn(kind, at.x + Math.sin(a) * r, at.z + Math.cos(a) * r, pack);
      if (s.trail && f.hidden) { f.hidden = false; f.act = ACT.none; } // a procession is already on its feet
    }
    s.pack = pack;
  }
}
