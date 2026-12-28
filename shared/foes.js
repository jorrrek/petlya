// Who hunts you, and exactly how each of their strikes goes. Seconds, metres, radians per second.
import { ACT } from './act.js';
import { HANGMAN, shapeTouches } from './hangman.js';
import { SWINGS } from './swings.js';

export { ACT };

/**
 * A strike: wind-up, cut, rest.
 *   move   which animation (moves.js)
 *   lock   for this long before the cut the body no longer turns after you: the moment to dodge
 *   near, far   distance between centres at which it may start; cone: how far off the nose, in degrees
 *   go     forward speed during wind-up, cut and rest
 *   shape  'blade' hurts along the real path of the weapon (len, thick), 'body' hurts with a circle in front (r, ahead)
 *   dmg, scar, push   push 0 never interrupts the victim
 *   heavy  counts towards "no more than two heavy ones in a row"; armor: cannot be interrupted by a flinch
 *   then   [index of the follow-up, chance]
 */
export const FOES = {
  coyote: {
    name: 'Койот', hp: 36, r: 0.4, h: 0.8, poise: 18, walk: 2.2, run: 7.6, accel: 26, turn: 9, sight: 24, orbit: [4.5, 7], pause: [0.2, 0.8], strikers: 2, stagger: 1.4, timid: 0.5,
    strikes: [
      { move: 'bite', shape: 'body', r: 0.42, ahead: 0.5, wind: 0.46, lock: 0.12, cut: 0.3, rest: 0.5, near: 1.2, far: 4.4, cone: 35, go: [0.2, 10.5, 1.5], turn: 7, dmg: 13, scar: 5, push: 0, weight: 3, back: 1.4 },
      { move: 'bite', shape: 'body', r: 0.4, ahead: 0.45, wind: 0.36, lock: 0.12, cut: 0.16, rest: 0.4, near: 0, far: 1.7, cone: 70, go: [0, 3, 0], turn: 9, dmg: 8, scar: 3, push: 0, weight: 2, back: 1 },
    ],
  },
  gunman: {
    name: 'Стрелок', body: 'man', hp: 70, r: 0.42, h: 1.8, poise: 32, walk: 2.1, run: 4.7, accel: 20, turn: 7, sight: 26, orbit: [8, 12.5], pause: [0.3, 0.9], strikers: 2, stagger: 1.7, shooter: true,
    strikes: [
      { move: 'aim', shape: 'gun', shots: 3, gap: 0.42, wind: 0.62, lock: 0.14, cut: 0.9, rest: 2, near: 3.4, far: 15, cone: 40, go: [0.5, 0.3, 0], turn: 5, turnCut: 2.4, dmg: 9, scar: 0, push: 0, weight: 3, speed: 34 },
      { move: 'swipe', shape: 'blade', len: 0.35, thick: 0.18, wind: 0.42, lock: 0.12, cut: 0.13, rest: 0.6, near: 0, far: 2, cone: 60, go: [0.8, 2.5, 0], turn: 8, dmg: 9, scar: 0, push: 1.6, weight: 3, back: 2.5 },
    ],
  },
  cutter: {
    name: 'Резак', body: 'man', hp: 95, r: 0.42, h: 1.8, poise: 42, walk: 2.3, run: 5, accel: 22, turn: 8, sight: 24, orbit: [3.2, 4.8], pause: [0.2, 0.8], strikers: 2, stagger: 1.7,
    strikes: [
      { move: 'slashUp', shape: 'blade', len: 0.85, thick: 0.14, wind: 0.42, lock: 0.13, cut: 0.13, rest: 0.55, near: 0, far: 2.7, cone: 50, go: [1.7, 3, 0.4], turn: 8, dmg: 11, scar: 3, push: 0, weight: 3, then: [1, 0.6] },
      { move: 'slashBack', shape: 'blade', len: 0.85, thick: 0.14, wind: 0.36, lock: 0.12, cut: 0.13, rest: 0.75, near: 0, far: 2.4, cone: 60, go: [1.6, 2.6, 0], turn: 7, dmg: 11, scar: 3, push: 0, weight: 1 },
      { move: 'dashCut', shape: 'blade', len: 0.85, thick: 0.16, wind: 0.88, lock: 0.16, cut: 0.17, rest: 1.25, near: 1.6, far: 4.4, cone: 40, go: [0.2, 13, 0], turn: 6, dmg: 25, scar: 14, push: 2.4, weight: 2, heavy: true, armor: true },
    ],
  },
  dead: {
    name: 'Мертвец', body: 'dead', hp: 100, r: 0.42, h: 1.8, poise: 40, walk: 1.5, run: 3.1, accel: 10, turn: 4, sight: 20, orbit: [1.7, 2.6], pause: [0.1, 0.6], strikers: 3, stagger: 2.2, rises: 1.5,
    strikes: [
      { move: 'scratch', shape: 'blade', len: 0.22, thick: 0.24, wind: 0.54, lock: 0.12, cut: 0.16, rest: 0.7, near: 0, far: 1.9, cone: 55, go: [1.2, 2.2, 0.2], turn: 4, dmg: 12, scar: 4, push: 0, weight: 3 },
      { move: 'swipe', shape: 'body', r: 0.55, ahead: 0.55, wind: 0.86, lock: 0.17, cut: 0.34, rest: 1.35, near: 1.8, far: 4.2, cone: 30, go: [-0.4, 9.2, 0.5], turn: 4, dmg: 22, scar: 12, push: 0.6, weight: 2, heavy: true },
    ],
  },
  brute: {
    name: 'Загонщик', body: 'brute', hp: 800, r: 0.8, h: 2.6, scale: 1.42, poise: 170, walk: 2, run: 5.2, accel: 13, turn: 3.4, sight: 26, orbit: [3.4, 5], pause: [0.25, 0.8], strikers: 1, stagger: 3, tough: true, anger: 0.45,
    strikes: [
      { move: 'stab', shape: 'blade', len: 0.2, thick: 0.26, wind: 0.42, lock: 0.12, cut: 0.11, rest: 0.45, near: 0, far: 2.4, cone: 45, go: [1.5, 3.4, 0.6], turn: 5, dmg: 11, scar: 2, push: 0, weight: 3, then: [1, 0.5] },
      { move: 'chop', shape: 'blade', len: 1.05, thick: 0.18, wind: 0.64, lock: 0.15, cut: 0.14, rest: 0.8, near: 0.6, far: 3.5, cone: 40, go: [1.2, 3, 0.2], turn: 4.5, dmg: 21, scar: 9, push: 1.3, weight: 3, then: [2, 0.55] },
      { move: 'slashBack', shape: 'blade', len: 1.05, thick: 0.18, wind: 0.52, lock: 0.14, cut: 0.14, rest: 1.1, near: 0, far: 3.4, cone: 60, go: [1.2, 2.4, 0], turn: 4, dmg: 19, scar: 9, push: 1.3, weight: 1 },
      { move: 'slam', shape: 'blade', len: 1.05, thick: 0.3, wind: 1.08, lock: 0.18, cut: 0.13, rest: 1.9, near: 1, far: 3.9, cone: 35, go: [0.5, 5, 0], turn: 3.6, dmg: 36, scar: 20, push: 3, weight: 2, heavy: true, ground: true },
      { move: 'wideRight', shape: 'blade', len: 1.05, thick: 0.2, wind: 0.98, lock: 0.16, cut: 0.22, rest: 1.6, near: 0, far: 3.8, cone: 80, go: [0.4, 2.6, 0], turn: 3.4, dmg: 31, scar: 18, push: 3.4, weight: 2, heavy: true },
      { move: 'rush', shape: 'body', r: 0.95, ahead: 0.5, wind: 0.75, lock: 0.12, cut: 0.8, rest: 1.3, near: 5, far: 11, cone: 25, go: [-0.6, 10, 1.5], turn: 4, turnCut: 0.5, dmg: 26, scar: 15, push: 4, weight: 4, heavy: true },
      { move: 'slashBack', shape: 'blade', len: 1.05, thick: 0.18, wind: 0.56, lock: 0.1, cut: 0.14, rest: 0.9, near: 0, far: 3.2, behind: true, cone: 180, go: [0, 0.5, 0], turn: 9, dmg: 17, scar: 8, push: 2, weight: 5 },
    ],
  },
};

FOES.hangman = HANGMAN;

/**
 * Riders. A horse cannot step aside or stand and trade blows, so they fight in passes: round at a trot, then in.
 * The sabre is in the right hand and only that side of the horse is dangerous. Enough blows at once throw the man
 * from the saddle, and then he is the ordinary bandit named in `thrown`.
 * They stand last in the table: the number of a kind goes over the wire.
 */
const MOUNTED = { body: 'man', mounted: true, r: 0.7, h: 2.6, walk: 3, run: 9.2, trot: 5.6, accel: 5.5, turn: 7, sight: 30, leash: 95, strikers: 2, stagger: 1.7 };
FOES.rider = {
  ...MOUNTED, name: 'Конный резак', thrown: 'cutter', hp: 75, poise: 34, orbit: [6, 9], pause: [0.3, 1.2],
  strikes: [
    { move: 'slashUp', shape: 'body', r: 0.72, ahead: 0.55, side: -1.3, wind: 0.85, lock: 0.24, cut: 0.26, rest: 0.45, near: 6, far: 18, cone: 22, go: [0, 0, 0], turn: 2, dmg: 24, scar: 12, push: 2.4, weight: 3, heavy: true },
    { move: 'slashBack', shape: 'body', r: 0.66, ahead: 0.3, side: -1.2, wind: 0.55, lock: 0.16, cut: 0.2, rest: 0.8, near: 0, far: 2.9, cone: 180, go: [0, 0, 0], turn: 2, dmg: 12, scar: 4, push: 0, weight: 2 },
  ],
};
FOES.raider = {
  ...MOUNTED, name: 'Конный стрелок', thrown: 'gunman', hp: 60, poise: 28, orbit: [7, 10], pause: [0.5, 1.4], shooter: true,
  strikes: [
    { move: 'aim', shape: 'gun', shots: 2, gap: 0.5, wind: 0.75, lock: 0.14, cut: 0.6, rest: 1.4, near: 4, far: 19, cone: 25, go: [0, 0, 0], turn: 5, turnCut: 2.4, dmg: 9, scar: 0, push: 0, weight: 3, speed: 34 },
  ],
};

/** One that has outlived its pack: bigger, harder to stop, with something worth taking. No other enemy is ever stronger than its kind. */
export const ELITE = { hp: 2.2, poise: 1.7, bite: 1.2, scale: 1.14, luck: 1.5, chance: 0.08 };

export const KINDS = Object.keys(FOES);

/** How far ahead a strike really reaches a person: what an enemy aims for when it steps in. */
for (const { body, scale = 1, strikes } of Object.values(FOES)) for (const s of strikes) {
  if (s.shape === 'body') s.reach = s.ahead + s.r + 0.3;
  if (s.shape === 'blade') {
    s.reach = 0;
    for (const [x, , z, dx, , dz] of SWINGS[body][s.move]) {
      const tx = x + dx * s.len, tz = z + dz * s.len;
      if (Math.abs(Math.atan2(tx, tz)) < 0.6) s.reach = Math.max(s.reach, (Math.hypot(tx, tz) + s.thick) * scale + 0.2);
    }
  }
}

const segment = (px, pz, ax, az, bx, bz) => {
  const dx = bx - ax, dz = bz - az, l = dx * dx + dz * dz, t = l ? Math.min(1, Math.max(0, ((px - ax) * dx + (pz - az) * dz) / l)) : 0;
  return Math.hypot(px - ax - dx * t, pz - az - dz * t);
};

/**
 * Did this strike touch a person of `radius` between the moments t0 and t1 since it began?
 * foe: { x, z, face }. `tall` is how high the victim's head is.
 */
export function strikeTouches(kind, s, wind, t0, t1, foe, x, z, radius, tall = 1.75) {
  if (t1 < wind || t0 >= wind + s.cut) return false;
  const scale = FOES[kind].scale ?? 1, sin = Math.sin(foe.face), cos = Math.cos(foe.face), ox = x - foe.x, oz = z - foe.z;
  // Into the body's own frame: +z ahead, +x to its left.
  const lx = (ox * cos - oz * sin) / scale, lz = (ox * sin + oz * cos) / scale, reach = radius / scale;
  if (s.shape === 'body') return Math.hypot(lx - (s.side ?? 0), lz - s.ahead) < s.r + reach;
  if (FOES[kind].boss) return shapeTouches(s, wind, t0, t1, foe.mirror && s.club ? -lx : lx, lz, reach);
  if (s.shape !== 'blade') return false;
  const path = SWINGS[FOES[kind].body][s.move], n = path.length - 1;
  const from = Math.max(0, ((t0 - wind) / s.cut) * n), to = Math.min(n, ((t1 - wind) / s.cut) * n);
  for (let i = Math.floor(from); i <= Math.ceil(to); i++) {
    const [fx, fy, fz, dx, dy, dz] = path[Math.min(n, i)], ty = fy + dy * s.len;
    // The part of the weapon above the head does not count: that is still the wind-up.
    if (Math.min(fy, ty) * scale > tall) continue;
    const k = ty * scale > tall && dy > 0 ? (tall / scale - fy) / (dy * s.len) : 1;
    if (segment(lx, lz, fx, fz, fx + dx * s.len * k, fz + dz * s.len * k) < s.thick + reach) return true;
  }
  return false;
}
