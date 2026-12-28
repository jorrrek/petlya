// The Hangman: seven metres of tired executioner. He turns slowly and thinks about where you stand.
// Data and brain only. He hurts exactly along the shapes below, and shows every blow with his whole body first.
import { ACT } from './act.js';
import { wrap } from './move.js';
import { clamp } from './world.js';

const RAD = Math.PI / 180;
export const HILL = { x: 125, z: -85, r: 35 };
export const BELL = { x: 108, z: -76, reach: 2.4 }; // rung, it brings him at any hour

/**
 * Shapes, in his own frame (+z ahead, +x to his left), angles in degrees, metres:
 *   arc   the weapon passes the angles of `path` (seven moments of the cut, measured from the picture) between radii r[0] and r[1];
 *         before the share `low` of the cut it is still above everybody's head
 *   line  falls on a strip ahead (or behind, back: true) between r[0] and r[1], half as wide as `half`, in the last part of the cut
 *   spot  a circle at (x, z) of radius r, in the last part of the cut
 * phase: in which phases he knows it. zone: where the victim has to be, { near, far, off, past }: distance and how far off his nose, in degrees.
 * weight: how willingly. club: made with the post, so the other way round when his right arm is gone.
 */
export const HANGMAN = {
  name: 'Палач', boss: true, hp: 7000, r: 1.25, h: 7, poise: 1e9, walk: 1.7, run: 4.7, accel: 9, turn: 1.45, sight: 30, orbit: [3, 5], pause: [0.8, 1.6], strikers: 1, stagger: 6.2, tough: true,
  strikes: [
    { move: 'chopR', shape: 'arc', path: [-98, -95, -76, -6, 22, 48, 72], low: 0.4, r: [1.7, 5.1], wind: 0.66, lock: 0.14, cut: 0.24, rest: 0.6, go: [1.5, 2.2, 0.4], turn: 1.7, dmg: 17, scar: 5, push: 2, weight: 4, zone: { near: 1.8, far: 5.6, off: 60 }, phase: [1, 2], arm: true, then: ['chopL', 0.6] },
    { move: 'chopL', shape: 'arc', path: [66, 62, 42, -19, -47, -58, -80], low: 0.4, r: [1.7, 5.4], wind: 0.58, lock: 0.14, cut: 0.24, rest: 0.95, go: [1.4, 2, 0], turn: 1.7, dmg: 17, scar: 5, push: 2, weight: 1.5, zone: { near: 1.8, far: 5.6, off: 70 }, phase: [1, 2], arm: true, then: ['overhead', 0.35] },
    { move: 'overhead', shape: 'line', x: 0.3, r: [1.7, 5.3], half: 0.75, wind: 1.2, lock: 0.24, cut: 0.17, rest: 2.4, go: [0.6, 1.6, 0], turn: 1.9, dmg: 36, scar: 21, push: 4, weight: 3, heavy: true, ground: 4.7, zone: { near: 2.2, far: 6.4, off: 28 }, phase: [1, 2], arm: true, stuck: true },
    { move: 'sweep', shape: 'arc', path: [-138, -125, -67, 51, 143, 220, 296], r: [1.9, 5.5], wind: 1.3, lock: 0.3, cut: 0.52, rest: 1.6, go: [0, 0.4, 0], turn: 0.8, dmg: 30, scar: 16, push: 4.5, weight: 2, heavy: true, zone: { near: 1.6, far: 5.8, off: 180 }, phase: [1, 2], arm: true },
    { move: 'backhand', shape: 'arc', path: [13, 8, -20, -108, -147, -175, -202], low: 0.36, r: [1.5, 5], wind: 0.6, lock: 0.12, cut: 0.26, rest: 0.8, go: [0, 0, 0], turn: 0, dmg: 17, scar: 5, push: 2.4, weight: 4, zone: { near: 1.6, far: 5.2, off: 180, past: 95 }, phase: [1, 2], arm: true },
    { move: 'stompL', shape: 'spot', x: 0.9, z: 1.3, r: 1.45, wind: 0.74, lock: 0.12, cut: 0.15, rest: 0.85, go: [0, 0, 0], turn: 1, dmg: 19, scar: 7, push: 2.4, weight: 5, ground: 1.3, zone: { near: 0, far: 2.9, off: 80, side: 1 }, phase: [1, 2, 3] },
    { move: 'stompR', shape: 'spot', x: -0.9, z: 1.3, r: 1.45, wind: 0.74, lock: 0.12, cut: 0.15, rest: 0.85, go: [0, 0, 0], turn: 1, dmg: 19, scar: 7, push: 2.4, weight: 5, ground: 1.3, zone: { near: 0, far: 2.9, off: 80, side: -1 }, phase: [1, 2, 3] },
    { move: 'kick', shape: 'spot', x: -0.3, z: 2.6, r: 1.15, wind: 0.5, lock: 0.12, cut: 0.15, rest: 0.75, go: [0.6, 0.6, 0], turn: 1.6, dmg: 12, scar: 2, push: 3.2, weight: 3, zone: { near: 1.2, far: 3.6, off: 38 }, phase: [1, 2, 3] },
    { move: 'heelL', shape: 'spot', x: 0.55, z: -2, r: 1.2, wind: 0.52, lock: 0.12, cut: 0.15, rest: 0.7, go: [0, 0, 0], turn: 0, dmg: 13, scar: 3, push: 3, weight: 5, zone: { near: 0, far: 3.2, off: 180, past: 125, side: 1 }, phase: [1, 2, 3] },
    { move: 'heelR', shape: 'spot', x: -0.55, z: -2, r: 1.2, wind: 0.52, lock: 0.12, cut: 0.15, rest: 0.7, go: [0, 0, 0], turn: 0, dmg: 13, scar: 3, push: 3, weight: 5, zone: { near: 0, far: 3.2, off: 180, past: 125, side: -1 }, phase: [1, 2, 3] },
    { move: 'fallBack', shape: 'line', back: true, r: [0, 7], half: 1.7, wind: 1.1, lock: 0.3, cut: 0.36, rest: 3, go: [0, 0, 0], turn: 0, dmg: 40, scar: 24, push: 4, weight: 0, heavy: true, ground: -4, zone: { near: 0, far: 7, off: 180, past: 115 }, phase: [1, 2, 3], lies: true },
    { move: 'noose', shape: 'noose', r: 1.05, wind: 1.55, lock: 0, cut: 0.6, rest: 1.3, go: [0.7, 0, 0], turn: 2.6, dmg: 0, scar: 0, push: 0, weight: 16, heavy: true, zone: { near: 3.2, far: 16, off: 40 }, phase: [1, 2], rope: true },
    // Without the axe he uses his hands.
    { move: 'punch', shape: 'spot', x: 0.2, z: 3.3, r: 1.25, wind: 0.6, lock: 0.14, cut: 0.15, rest: 0.65, go: [1.6, 2.4, 0], turn: 1.8, dmg: 17, scar: 5, push: 2.6, weight: 4, zone: { near: 1.6, far: 5, off: 40 }, phase: [1, 2], bare: true, then: ['grab', 0.5] },
    { move: 'grab', shape: 'spot', x: 0.5, z: 3.4, r: 1.25, wind: 0.86, lock: 0.16, cut: 0.22, rest: 1.5, go: [1.2, 3, 0], turn: 2, dmg: 28, scar: 16, push: 6, weight: 3, heavy: true, zone: { near: 1.6, far: 5.6, off: 35 }, phase: [1, 2], bare: true },
    // The last phase: he has torn the gallows off his back.
    { move: 'clubPoke', shape: 'line', x: -0.5, r: [1.4, 8.4], half: 0.75, wind: 0.78, lock: 0.16, cut: 0.2, rest: 0.85, go: [1, 1.4, 0], turn: 1.7, dmg: 19, scar: 6, push: 3, weight: 4, zone: { near: 1.8, far: 8.4, off: 28 }, phase: [3], club: true, then: ['clubSweep', 0.4] },
    { move: 'clubSweep', shape: 'arc', path: [-160, -146, -91, 30, 125, 203, 280], r: [1.9, 7.7], wind: 1.45, lock: 0.3, cut: 0.58, rest: 2.1, go: [0.2, 0.6, 0], turn: 1, dmg: 33, scar: 19, push: 5, weight: 3, heavy: true, zone: { near: 1.6, far: 7.8, off: 180 }, phase: [3], club: true },
    { move: 'clubSlam', shape: 'line', x: -0.2, r: [1.8, 9], half: 0.8, wind: 1.35, lock: 0.24, cut: 0.18, rest: 2.6, go: [0.3, 0.8, 0], turn: 1.8, dmg: 40, scar: 24, push: 4.5, weight: 3, heavy: true, ground: 7.8, zone: { near: 3, far: 9.2, off: 26 }, phase: [3], club: true, stuck: true },
  ],
};
for (const s of HANGMAN.strikes) { s.near = s.zone.near; s.far = s.zone.far; s.cone = s.zone.off; s.reach = Array.isArray(s.r) ? s.r[1] : Math.hypot(s.x ?? 0, s.z ?? 0) + s.r; }
const STRIKE = Object.fromEntries(HANGMAN.strikes.map((s, i) => [s.move, i]));

/** Did one of the shapes above touch a circle of `radius` at local (lx, lz) between moments t0 and t1 of the strike? */
export function shapeTouches(s, wind, t0, t1, lx, lz, radius) {
  const d = Math.hypot(lx, lz), a = clamp((t0 - wind) / s.cut, s.low ?? 0, 1), b = clamp((t1 - wind) / s.cut, 0, 1);
  if (s.shape === 'arc') {
    if (b <= a || d + radius < s.r[0] || d - radius > s.r[1]) return false;
    const { path } = s, last = path.length - 1, angle = (u) => { const i = Math.min(last - 1, Math.floor(u * last)); return path[i] + (path[i + 1] - path[i]) * (u * last - i); };
    const way = Math.sign(path[last] - path[0]), from = way * angle(a), to = way * angle(b), wide = Math.asin(Math.min(1, radius / Math.max(d, radius))) / RAD;
    let at = way * Math.atan2(lx, lz) / RAD;
    while (at < from - wide) at += 360; // the same direction may be passed a full turn later
    while (at - 360 >= from - wide) at -= 360;
    return at <= to + wide;
  }
  if (b < 0.55) return false; // still coming down
  if (s.shape === 'line') { const z = s.back ? -lz : lz; return Math.abs(lx - (s.x ?? 0)) < s.half + radius && z > s.r[0] - radius && z < s.r[1] + radius; }
  if (s.shape === 'spot') return Math.hypot(lx - s.x, lz - s.z) < s.r + radius;
  return false;
}

// ---------- where he can be struck ----------

/** weak: how much more a wound there counts. need: how much weight of blows breaks it, for one player. */
export const PARTS = {
  legL: { name: 'Левая нога', need: 560, weak: 1 },
  legR: { name: 'Правая нога', need: 560, weak: 1 },
  arm: { name: 'Рука', need: 480, weak: 1.25 },
  gallows: { name: 'Виселица', need: 500, weak: 0.6 },
  rope: { weak: 0 },
  head: { name: 'Голова', need: 900, weak: 1.6 },
  chest: { weak: 0.75 },
};
const LOST = 0.03; // of his whole health goes with a part that comes off
const lies = (o) => { const s = HANGMAN.strikes[o.act - ACT.strike]; return s?.lies && o.t > o.wind + 0.3 && o.t < o.wind + s.cut + s.rest - 0.9; };
const stuck = (o) => { const s = HANGMAN.strikes[o.act - ACT.strike]; return s?.stuck && o.t > o.wind + s.cut * 0.8 && o.t < o.wind + s.cut + s.rest * 0.8; };
export const kneels = (o) => o.act === ACT.stagger;

/**
 * What a blade or a bullet can find on him right now. o: { id, x, z, face, act, wind, t, hp, max, mark, broken }.
 * `of` tells that the entries are one body: a single blow never counts twice.
 */
export function targetsOf(o) {
  const s = Math.sin(o.face), c = Math.cos(o.face), list = [], common = { of: o.id, face: o.face, act: o.act, hp: o.hp, max: o.max, mark: o.mark, boss: true, kind: 'hangman', wind: o.wind, t: o.t };
  const at = (part, lx, lz, r, more) => list.push({ ...common, id: `${o.id}:${part}`, part, x: o.x + lx * c + lz * s, z: o.z - lx * s + lz * c, r, ...more });
  if (kneels(o)) at('head', 0, 1.9, 0.85, { only: 'blade' });
  if (lies(o)) { at('head', 0, -5.6, 1, { only: 'blade' }); at('gallows', 0, -2.6, 1.1, { only: 'blade' }); }
  if (stuck(o) && !o.broken?.arm) at('arm', -0.5, 2.9, 1, { only: 'blade' });
  at('legL', 0.9, 0.05, 0.72, { only: 'blade' });
  at('legR', -0.9, 0.05, 0.72, { only: 'blade' });
  at('chest', 0, 0, 1.25, { only: 'gun' });
  if (o.act === ACT.hang) at('rope', -2.1, 2.3, 0.9, { only: 'gun' });
  return list;
}
/** A bullet goes where it is meant: a careful one into the head, one from behind into the gallows he carries. */
export function partHit(target, hit, dx, dz, broken = {}) {
  if (target.part !== 'chest') return target.part;
  if (target.act === ACT.stagger) return 'head';
  const behind = Math.sin(target.face) * dx + Math.cos(target.face) * dz > 0.25;
  if (behind && !broken.gallows) return 'gallows';
  return hit.aimed || hit.drawn || (hit.skill && hit.by === 'gun') ? 'head' : 'chest';
}

// ---------- the brain ----------

const between = (realm, [a, b]) => realm.between(a, b);

export class HangmanMind {
  constructor(realm, f) {
    Object.assign(this, { realm, f, phase: 1, parts: {}, broken: {}, crowd: 1, rope: 9, fell: 0, behind: 0, hung: null, grown: {}, threat: new Map(), change: 0, ready: false });
    for (const [id, p] of Object.entries(PARTS)) if (p.need) this.parts[id] = 1;
    f.hidden = false;
    f.act = ACT.none;
  }

  get pause() { return [[1, 2], [0.65, 1.4], [1.1, 1.9]][this.phase - 1]; }
  get walk() { return [1.7, 2.3, 1.55][this.phase - 1] * (this.broken.legL && this.broken.legR ? 0.8 : 1); }
  get turn() { return [1.45, 1.9, 1.6][this.phase - 1]; }

  /** What everybody around must know besides an ordinary enemy's row. */
  news() {
    const { phase, broken, hung, ready } = this;
    return { id: this.f.id, phase, parts: Object.fromEntries(Object.entries(this.parts).map(([k, v]) => [k, Math.round(v * 100) / 100])), broken, hung, awake: ready };
  }

  prey(dt) {
    const { realm, f } = this, on = [...realm.players.values()].filter((p) => !p.down && Math.hypot(p.x - HILL.x, p.z - HILL.z) < HILL.r + 9);
    for (const [id, n] of this.threat) this.threat.set(id, n * Math.exp(-dt / 7));
    this.crowd = Math.max(1, on.length);
    if (!on.length) return null;
    const worth = (p) => (this.threat.get(p.id) ?? 0) * 0.05 - Math.hypot(p.x - f.x, p.z - f.z) * 0.5 + (p.id === f.target ? 2 : 0);
    if ((this.change -= dt) < 0 || !on.some((p) => p.id === f.target)) {
      this.change = realm.between(4, 8);
      f.target = on.reduce((a, b) => (worth(b) > worth(a) ? b : a)).id;
    }
    return on.find((p) => p.id === f.target) ?? null;
  }

  live(dt) {
    const { realm, f } = this, p = this.prey(dt);
    this.rope += dt;
    this.fell += dt;
    if (!this.ready) return this.wait(p, dt);
    if (!p) return this.leave(dt);
    this.empty = 0;
    if (f.act === ACT.none) return this.think(p, dt);
    if (f.act >= ACT.strike) return this.strike(p, dt);
    realm.move(f, 0, 0, dt);
    if (f.act === ACT.hang) return this.hang(dt);
    const over = { [ACT.stagger]: HANGMAN.stagger, [ACT.wake]: 3, [ACT.tear]: 3.2, [ACT.flinch]: 1.5 }[f.act] ?? 0;
    if (f.act === ACT.wake) realm.face(f, p, 0.8, dt);
    if (f.t >= over) { realm.begin(f, ACT.none); f.pause = f.act === ACT.wake ? 0.2 : 0.5; }
  }

  /** He stands on the top of the hill with his back to the road, until somebody comes up. */
  wait(p, dt) {
    const { realm, f } = this;
    const home = Math.hypot(f.x - HILL.x, f.z - HILL.z);
    if (home > 1.5) { realm.headFor(f, HILL.x, HILL.z, 3.4, dt); realm.face(f, HILL, 1.4, dt); } else realm.move(f, 0, 0, dt);
    if (!p || Math.hypot(p.x - f.x, p.z - f.z) > (home > 1.5 ? 16 : 25)) return; // whoever waits at the bell is close enough
    this.ready = true;
    f.max = HANGMAN.hp * (1 + 0.6 * (this.crowd - 1));
    f.hp = f.max;
    realm.begin(f, ACT.wake);
    realm.say({ t: 'foe', f: f.id, e: 'wake' });
  }

  /** Nobody left on the hill: he goes back to his place, and in a while everything is as it was. */
  leave(dt) {
    const { realm, f } = this;
    this.free();
    if (f.act !== ACT.none) realm.begin(f, ACT.none);
    const d = Math.hypot(f.x - HILL.x, f.z - HILL.z);
    if (d > 1) { realm.headFor(f, HILL.x, HILL.z, this.walk, dt); realm.face(f, HILL, 1, dt); } else realm.move(f, 0, 0, dt);
    if ((this.empty = (this.empty ?? 0) + dt) > 12) realm.reset?.(f);
  }

  think(p, dt) {
    const { realm, f } = this, dx = p.x - f.x, dz = p.z - f.z, d = Math.hypot(dx, dz) || 1, off = wrap(Math.atan2(dx, dz) - f.face), wide = Math.abs(off) / RAD;
    if (this.phase === 1 && f.hp < f.max * 0.6) { this.phase = 2; this.say('phase'); }
    if (this.phase === 2 && f.hp < f.max * 0.25) {
      this.phase = 3;
      this.broken.gallows = true;
      this.free();
      this.say('phase');
      return realm.begin(f, ACT.tear);
    }
    realm.face(f, p, this.turn, dt);
    // Everybody behind his back counts, not only the one he is after.
    const back = [...realm.players.values()].filter((q) => !q.down && Math.hypot(q.x - f.x, q.z - f.z) < 5.5 && Math.abs(wrap(Math.atan2(q.x - f.x, q.z - f.z) - f.face)) > 115 * RAD).length;
    this.behind = back ? this.behind + dt * back : Math.max(0, this.behind - dt * 0.7);
    f.pause -= dt * (d < 2.6 ? 1.3 : 1);
    if (f.pause <= 0) {
      const i = this.choose(p, d, off, wide);
      if (i !== null) return this.launch(i, p);
    }
    // Far away he hurries; near he comes on step by step and never stands on top of anybody.
    const goal = d > 8.5 ? HANGMAN.run * (this.phase === 3 ? 0.75 : 1) : d > 3.6 ? this.walk : 0, ahead = Math.max(0, Math.cos(off));
    realm.move(f, Math.sin(f.face) * goal * ahead, Math.cos(f.face) * goal * ahead, dt);
  }

  fits(s, d, off, wide) {
    const { zone } = s;
    if (!s.phase.includes(this.phase) || d < zone.near || d > zone.far || wide > zone.off || (zone.past && wide < zone.past)) return false;
    if (zone.side && Math.sign(off) !== zone.side && wide > 12) return false;
    if ((s.arm && this.broken.arm) || (s.bare && !this.broken.arm) || (s.rope && (d < 3.2 || this.broken.gallows || this.rope < [16, 11, 99][this.phase - 1]))) return false;
    return !(s.heavy && this.f.heavies >= 2);
  }

  choose(p, d, off, wide) {
    const { realm, f } = this, { strikes } = HANGMAN;
    if (this.behind > 4.2 && this.fell > 15 && f.heavies < 2) return STRIKE.fallBack;
    const weights = strikes.map((s, i) => (this.fits(s, d, off, wide) ? s.weight * (i === f.last ? 0.35 : 1) * (s.heavy && this.phase > 1 ? 1.3 : 1) : 0));
    // In a crowd the wide ones pay.
    if (this.crowd > 2) for (const m of ['sweep', 'clubSweep', 'backhand']) weights[STRIKE[m]] *= 1.8;
    let r = realm.rand() * weights.reduce((a, b) => a + b, 0);
    const i = weights.findIndex((w) => (r -= w) < 0);
    return i < 0 ? null : i;
  }

  launch(i, p) {
    const { realm, f } = this, s = HANGMAN.strikes[i];
    realm.begin(f, ACT.strike + i);
    f.strike = s;
    // Later on he sometimes holds a heavy one at its highest point: whoever rolls at the first twitch is caught.
    f.wind = s.wind * (s.heavy && s.shape !== 'noose' && this.phase > 1 && realm.rand() < 0.4 ? 1.42 : 1) * (this.phase === 2 && !s.heavy ? 0.9 : 1);
    f.follow = s.then && realm.rand() < s.then[1] * (this.phase === 2 ? 1.3 : 1) ? STRIKE[s.then[0]] : null;
    f.guess = realm.between(0.6, 1);
    f.last = i;
    f.heavies = s.heavy ? f.heavies + 1 : 0;
    this.thrown = false;
    if (s.lies) { this.fell = 0; this.behind = 0; }
    if (s.rope) this.rope = 0;
    this.whom = p.id;
    realm.say({ t: 'foe', f: f.id, e: s.heavy ? 'heavy' : 'light' });
  }

  strike(p, dt) {
    const { realm, f } = this, s = f.strike, { t, wind } = f, end = wind + s.cut;
    const q = realm.players.get(this.whom) ?? p;
    // He turns while the weapon goes up. Blows meant for somebody behind are not turned at all.
    if (t < wind - s.lock && s.turn) realm.face(f, realm.ahead(f, q, s, wind - t), s.turn, dt);
    const d = Math.hypot(q.x - f.x, q.z - f.z), v = t < wind ? (d > s.reach * 0.7 ? s.go[0] * (s.heavy ? 1 : clamp((d - s.reach * 0.55) * 1.2, 0.4, 2)) : 0) : t < end ? (d > 2.6 ? s.go[1] : 0) : 0;
    realm.move(f, Math.sin(f.face) * v, Math.cos(f.face) * v, dt, t >= wind && t < end ? 40 : 12);
    if (s.shape === 'noose' && !this.thrown && t >= wind) {
      this.thrown = true;
      // He throws where you are going, but believes in no more than half of it.
      const k = s.cut * f.guess * 0.6, far = Math.min(16, Math.hypot(q.x + q.vx * k - f.x, q.z + q.vz * k - f.z)), a = Math.atan2(q.x + q.vx * k - f.x, q.z + q.vz * k - f.z);
      realm.say({ t: 'rope', f: f.id, e: 'throw', x: f.x + Math.sin(a) * far, z: f.z + Math.cos(a) * far, time: s.cut, r: s.r });
    }
    if (f.follow !== null && t > end + s.rest * 0.4) {
      const next = HANGMAN.strikes[f.follow], off = wrap(Math.atan2(q.x - f.x, q.z - f.z) - f.face);
      if (this.fits(next, Math.hypot(q.x - f.x, q.z - f.z), off, Math.abs(off) / RAD)) return this.launch(f.follow, q);
      f.follow = null;
    }
    if (t < end + s.rest) return;
    realm.begin(f, ACT.none);
    f.pause = between(realm, this.pause);
  }

  // ---------- the noose ----------

  /** A player says that the rope has closed round him. */
  caught(player) {
    const { realm, f } = this;
    if (this.hung || f.strike?.shape !== 'noose' || f.t < f.wind || f.t > f.wind + f.strike.cut + 0.9) return false;
    this.hung = player.id;
    this.grip = 90; // how much his friends have to beat out of him before he lets go
    realm.begin(f, ACT.hang);
    realm.say({ t: 'rope', f: f.id, e: 'hung', p: player.id });
    return true;
  }
  hang(dt) {
    const { f, realm } = this, p = realm.players.get(this.hung);
    // He turns to show his catch to everybody, and never hides it behind his own back.
    if (f.t > 0.4) realm.face(f, { x: f.x, z: f.z + 9 }, 1.7, dt);
    if (!p || p.down || f.t > 5.2) { this.free(); realm.begin(f, ACT.none); f.pause = 0.9; }
  }
  /** shot: a bullet did it, and the beam springs back into his face. */
  free(shot = false) {
    if (!this.hung) return;
    const { realm, f } = this;
    realm.say({ t: 'rope', f: f.id, e: shot ? 'cut' : 'free', p: this.hung });
    this.hung = null;
    if (f.act !== ACT.hang) return;
    realm.begin(f, shot ? ACT.flinch : ACT.none);
    f.pause = shot ? 0.3 : 0.9;
    if (shot) this.parts.head = Math.max(0.05, this.parts.head - 0.25);
  }

  // ---------- being struck ----------

  say(e, more) { this.realm.say({ t: 'boss', f: this.f.id, e, phase: this.phase, ...more }); }

  /** Counts a blow against the part it met. Returns how much the wound is worth. */
  wound(part, dmg, poise, by) {
    const { realm, f } = this, spec = PARTS[part] ?? PARTS.chest, open = kneels(f) || lies(f);
    if (by) this.threat.set(by.id, (this.threat.get(by.id) ?? 0) + dmg);
    if (this.hung && by?.id !== this.hung) { if (part === 'rope') this.free(true); else if ((this.grip -= poise) <= 0) this.free(); }
    let torn = 0;
    if (part in this.parts && !this.broken[part] && f.act !== ACT.tear) {
      const need = spec.need * (1 + 0.6 * (this.crowd - 1)) * (this.grown[part] ?? 1);
      this.parts[part] = Math.max(0, this.parts[part] - (poise * (open ? 1.5 : 1)) / need);
      if (this.parts[part] <= 0) { this.breaks(part); torn = f.max * LOST; }
    }
    return dmg * spec.weak * (open ? 1.35 : 1) + torn;
  }

  breaks(part) {
    const { realm, f } = this;
    this.say('break', { part });
    this.free();
    if (part === 'legL' || part === 'legR') {
      // A leg gives way, he kneels; it holds longer the next time.
      this.parts[part] = 1;
      this.grown[part] = (this.grown[part] ?? 1) * 1.5;
      this.lame = part;
      f.heavies = 0;
      realm.begin(f, ACT.stagger);
      return;
    }
    this.broken[part] = true;
    if (part === 'arm' || part === 'head') { realm.begin(f, ACT.flinch); f.pause = 0.4; }
  }
}
