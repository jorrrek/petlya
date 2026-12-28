// Fills the county with enemies around the people in it, and clears it behind them.
import { SPAWNS } from '../shared/layout.js';
import { TRAILS } from '../shared/trails.js';
import { ACT, ELITE } from '../shared/foes.js';
import { HILL } from '../shared/hangman.js';
import { CURSED_Z, DAY_LENGTH, EDGE, PLACES, clamp, nightness } from '../shared/world.js';

const NEAR = 85, HIDDEN = 40, FAR = 125; // appears inside NEAR but never closer than HIDDEN; forgotten beyond FAR
const REST = [240, 380]; // seconds until a cleared place is taken again
const QUIET = [9, 22], HUNT = [100, 170]; // seconds alone before somebody comes along; between two hunts after a marked one
const BOSS_REST = 180; // seconds from his death until he stands on the hill again, by day or by night
const pick = (r, [a, b]) => a + Math.floor(r() * (b - a + 1));

/** Who comes in a group of this kind. Bandits are mostly gunmen with somebody who prefers the blade. */
const GROUPS = {
  bandits: (n) => Array.from({ length: n }, (_, i) => (i % 3 === 1 ? 'cutter' : i % 3 === 2 && n > 3 ? 'cutter' : 'gunman')),
  dead: (n) => Array(n).fill('dead'),
  coyotes: (n) => Array(n).fill('coyote'),
  riders: (n) => Array.from({ length: n }, (_, i) => (i % 2 ? 'raider' : 'rider')),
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
  }

  // ---------- the hill ----------

  /** He is there by himself whenever somebody comes near. The bell calls him from afar: true if he heard it. */
  call() {
    if (this.boss || this.realm.now < this.bossAt) return false;
    // He comes on foot out of the dark, from the side where nobody is.
    const near = [...this.realm.players.values()].reduce((a, p) => { const d = Math.hypot(p.x - HILL.x, p.z - HILL.z); return d < a.d ? { d, p } : a; }, { d: Infinity, p: null });
    const a = near.d < 60 ? Math.atan2(HILL.x - near.p.x, HILL.z - near.p.z) : 0, far = near.d < 60 ? 34 : 0;
    this.boss = this.realm.spawn('hangman', clamp(HILL.x + Math.sin(a) * far, -EDGE + 6, EDGE - 6), clamp(HILL.z + Math.cos(a) * far, -EDGE + 6, EDGE - 6));
    return true;
  }
  /** Whole seconds until he can be met again. */
  get bossIn() { return Math.max(0, Math.ceil(this.bossAt - this.realm.now)); }
  hill(gap) {
    const b = this.boss;
    if (!b) { if (gap(HILL) < 110) this.call(); return; }
    if (b.act === ACT.dead) { this.boss = null; this.bossAt = this.realm.now + BOSS_REST; } // nothing else takes him away
  }

  step(dt, clock) {
    if ((this.wait -= dt) > 0) return;
    this.wait = 0.5;
    const people = [...this.realm.players.values()], night = nightness((clock / DAY_LENGTH) % 1) > 0.5;
    const gap = (p) => people.reduce((d, o) => Math.min(d, Math.hypot(o.x - p.x, o.z - p.z)), Infinity);
    this.hill(gap);
    for (const p of people) this.company(p, people, night);
    this.spots = this.spots.filter((s) => !s.passing || s.pack);
    for (const s of this.spots) {
      if (s.pack) this.tend(s, gap, night);
      else if (this.realm.now >= s.free && (s.when === 'any' || (s.when === 'night') === night)) this.fill(s, gap);
    }
  }

  /** The county is never empty: whoever has been alone for a while meets somebody who was going his way. */
  company(p, people, night) {
    const { realm } = this, town = Math.hypot(p.x - PLACES.town.x, p.z - PLACES.town.z), mood = (p.quiet ??= { left: 6, hunt: 60 });
    if (p.down || town < 90 || Math.hypot(p.x - HILL.x, p.z - HILL.z) < 60) { mood.left = Math.max(mood.left, 5); return; }
    const near = [...realm.foes.values()].some((f) => f.act !== ACT.dead && Math.hypot(f.x - p.x, f.z - p.z) < 46);
    if (!near) mood.left -= 0.5;
    if (p.hunted) mood.hunt -= 0.5;
    const hunts = p.hunted && mood.hunt <= 0;
    if (!hunts && mood.left > 0) return;
    const speed = Math.hypot(p.vx, p.vz), ahead = speed > 2 ? Math.atan2(p.vx, p.vz) : this.rand() * 6.28;
    for (let i = 0; i < 8; i++) {
      const a = ahead + (this.rand() - 0.5) * (speed > 2 ? 1.9 : 6.28), far = 46 + this.rand() * 16 + speed * 0.6, x = p.x + Math.sin(a) * far, z = p.z + Math.cos(a) * far;
      if (Math.max(Math.abs(x), Math.abs(z)) > EDGE - 8 || Math.hypot(x - PLACES.town.x, z - PLACES.town.z) < 79 || people.some((q) => Math.hypot(q.x - x, q.z - z) < HIDDEN + 4)) continue;
      const cursed = z < CURSED_Z, roll = this.rand(), kind = hunts ? 'bandits' : night || cursed ? (roll < 0.65 ? 'dead' : 'coyotes') : roll < (p.riding ? 0.3 : 0.12) ? 'riders' : roll < 0.6 ? 'bandits' : 'coyotes'; // whoever rides is met by those who ride
      const s = { id: 'passing', passing: true, kind, x, z, r: 3, count: hunts ? [3, 4] : kind === 'riders' ? [2, 2] : [2, 4], when: 'any', at: { x, z }, pack: null, free: 0 };
      // They walk through the place where he is now, and on.
      this.gather(s, { points: [[x, z], [p.x + (this.rand() - 0.5) * 10, p.z + (this.rand() - 0.5) * 10], [clamp(p.x - Math.sin(a) * 60, 9 - EDGE, EDGE - 9), clamp(p.z - Math.cos(a) * 60, 9 - EDGE, EDGE - 9)]], loop: false, brisk: true }, 0, 1);
      if (hunts) for (const f of s.pack.members) Object.assign(f, { hunts: true, target: p.id });
      this.spots.push(s);
      break;
    }
    mood.left = QUIET[0] + this.rand() * (QUIET[1] - QUIET[0]);
    if (hunts) mood.hunt = HUNT[0] + this.rand() * (HUNT[1] - HUNT[0]);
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
    if (d > NEAR || d < HIDDEN + (s.trail ? 3 : s.r * 0.8) || Math.hypot(at.x - PLACES.town.x, at.z - PLACES.town.z) < 60) return;
    this.gather(s, s.trail, start, this.rand() < 0.5 ? 1 : -1, at);
  }

  /** Puts a group on the ground, standing or walking along a trail. One in a dozen is somebody people tell stories about. */
  gather(s, trail, start, way, at = s) {
    const pack = { members: [], trail: trail ? { points: trail.points, loop: trail.loop, brisk: trail.brisk, at: start, way } : null };
    for (const kind of GROUPS[s.kind](pick(this.rand, s.count))) {
      const a = this.rand() * 6.28, r = trail ? this.rand() * 3 : s.r * (0.2 + 0.6 * this.rand());
      const f = this.realm.spawn(kind, at.x + Math.sin(a) * r, at.z + Math.cos(a) * r, pack, { elite: !pack.members.some((o) => o.elite) && this.rand() < ELITE.chance * (at.z < CURSED_Z ? 1.8 : 1) * (kind === 'brute' ? 0.6 : 1) });
      if (trail && f.hidden) { f.hidden = false; f.act = ACT.none; } // a procession is already on its feet
    }
    s.pack = pack;
  }
}
