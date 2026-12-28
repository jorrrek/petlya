// What weapons do. Seconds, metres, points of damage. The same numbers run on the client, the server and the bots.
import { charmPower } from './charms.js';
import { SKILLS } from './skills.js';

export const ELEMENTS = ['fire', 'rot', 'storm', 'blood'];

/**
 * A blade's chain: every step is wind-up, cut and rest. `next` is how long into the rest the following
 * step may start. `arc` is the swept angle in degrees and `side` the direction of the sweep: 1 runs from the
 * hero's right to his left. `move` names the animation in moves.js.
 */
const step = (move, wind, cut, next, rest, arc, side, k = 1) => ({ move, wind, cut, next, rest, arc, side, k });

export const BLADES = {
  knife: {
    dmg: 7, poise: 4, reach: 1.5, lunge: 2.2, load: 0.5, back: 1.6, stop: 0.04,
    chain: [step('slashUp', 0.09, 0.05, 0.07, 0.24, 110, 1), step('slashBack', 0.09, 0.05, 0.07, 0.24, 110, -1), step('slashUp', 0.09, 0.05, 0.07, 0.24, 110, 1), step('stab', 0.14, 0.06, 0.16, 0.34, 60, 1, 1.5)],
    heavy: { move: 'stab', cut: 0.07, rest: 0.4, arc: 60, side: 1, lunge: 4.2 },
  },
  sabre: {
    dmg: 12, poise: 9, reach: 2.1, lunge: 1.9, load: 1, back: 1.15, stop: 0.065,
    chain: [step('slashUp', 0.16, 0.08, 0.13, 0.34, 150, 1), step('slashBack', 0.15, 0.08, 0.13, 0.34, 160, -1), step('chop', 0.24, 0.08, 0.2, 0.46, 130, 1, 1.5)],
    heavy: { move: 'dashCut', cut: 0.1, rest: 0.44, arc: 190, side: -1, lunge: 3.6 },
  },
  axe: {
    dmg: 23, poise: 19, reach: 2, lunge: 1.5, load: 1, back: 1.15, stop: 0.09,
    chain: [step('chop', 0.26, 0.08, 0.2, 0.46, 110, 1), step('slashBack', 0.27, 0.08, 0.2, 0.46, 140, -1), step('chop', 0.34, 0.08, 0.28, 0.56, 110, 1, 1.5)],
    heavy: { move: 'slam', cut: 0.09, rest: 0.6, arc: 90, side: 1, lunge: 2.2 },
  },
  greatsword: {
    dmg: 28, poise: 25, reach: 3, lunge: 1.4, load: 2, back: 1.1, stop: 0.11,
    chain: [step('wideRight', 0.4, 0.12, 0.26, 0.6, 210, 1), step('wideLeft', 0.38, 0.12, 0.26, 0.6, 210, -1), step('slam', 0.5, 0.1, 0.36, 0.75, 100, 1, 1.5)],
    heavy: { move: 'slam', cut: 0.1, rest: 0.8, arc: 120, side: 1, lunge: 2.4 },
  },
};

/** Holding the button keeps the weapon raised. Power grows with the hold up to `full` seconds. */
export const CHARGE = { least: 0.2, full: 0.75, dmg: [1.3, 2.2], poise: [1.5, 2.5], load: 2, walk: 0.35 };

/**
 * Guns live on their own rounds, and every one of them keeps those in its own way:
 *   revolver a cylinder of six, pistols two clips of five, sawnoff two shells in two barrels, musket a single ball.
 * `room`: how many it holds. `feed`: how many landed cuts of a blade make one hot round. `load`: seconds for one round to find its way in
 * while the hands are free; `reload`: seconds for all of it when one stops to do it. A press inside QUICK of that time ends it at once, and every round is hot.
 * `gap` between shots, `walk` share of running speed while shooting, `raise` before the very first shot.
 * `kick`: metres the shot throws its owner back. `aim`: holding the button that long makes the shot `aimed` times stronger.
 */
export const GUNS = {
  revolver: { room: 6, feed: 1, load: 0.62, reload: 1.25, dmg: 17, poise: 10, range: 17, gap: 0.34, raise: 0.1, walk: 0.7, aim: 0.55, aimed: 1.8, stop: 0.03, kick: 0 },
  pistols: { room: 10, feed: 0.5, load: 0.36, reload: 1.4, dmg: 10, poise: 5, range: 11, gap: 0.15, raise: 0.1, walk: 0.92, auto: true, stop: 0, kick: 0 },
  sawnoff: { room: 2, feed: 2, load: 1.5, reload: 1.1, dmg: 37, poise: 50, range: 6.5, gap: 0.42, raise: 0.12, walk: 0.6, cone: 34, heavy: true, stop: 0.07, kick: 1.3 },
  musket: { room: 1, feed: 4, load: 2.6, reload: 1.9, dmg: 98, poise: 62, range: 26, gap: 0.5, raise: 0.12, walk: 0.35, aim: 0.45, needsAim: true, pierce: true, heavy: true, stop: 0.09, kick: 0.5 },
};
/** How much of a full gun one shot is, against a sixth of a cylinder: for rules that count shots. */
export const worth = (type) => Math.min(4, 6 / GUNS[type].room);
/** Cold rounds are the gun's own. A blade that lands makes them hot: they hit harder and break a raised arm. */
export const ROUND = { cold: 0.82, hot: 1.25 };
export const QUICK = [0.5, 0.68];

/** warm: blows that must land before a swap counts as a quick draw again. */
export const SWAP = { time: 0.16, window: 0.5, draw: 1.3, warm: 2, leap: 1.8 };
export const HEAL = { count: 3, time: 1.9, at: 1.45, amount: 45, walk: 0.3 };

// ---------- marks and reactions ----------

export const MARK = { most: 3, life: 7, dot: { fire: 2.2, rot: 1.3, storm: 0, blood: 1.6 }, slow: { rot: 0.08 }, shake: { storm: 0.12 } };

const pair = (a, b) => [a, b].sort().join('+');
export const REACTIONS = {
  [pair('fire', 'rot')]: { kind: 'explosion', dmg: 13, radius: 2.4 }, // everything around takes it
  [pair('fire', 'storm')]: { kind: 'spread', dmg: 7, radius: 6.5, marks: 2 }, // up to three neighbours catch fire
  [pair('fire', 'blood')]: { kind: 'cauterize', dmg: 4, heal: 4 },
  [pair('rot', 'storm')]: { kind: 'collapse', dmg: 4, poise: 17 },
  [pair('rot', 'blood')]: { kind: 'wither', dmg: 5, weak: 0.25, time: 6 },
  [pair('storm', 'blood')]: { kind: 'rupture', dmg: 6, bleed: 1.6 }, // all the bleeding still to come happens now
};
export const reactionOf = (a, b) => (a && b && a !== b ? REACTIONS[pair(a, b)] : null);

// ---------- one hit, in numbers ----------

const mix = ([a, b], k) => a + (b - a) * k;

/**
 * `hit` describes what connected, small enough to send over the wire:
 *   blade: { by: 'blade', step, charge: 0..1 | null, back }      skill: true replaces step, charge and aim by the weapon's trick
 *   charm: { by: 'charm', id, el } a blow struck by a rule of the weapon.   k multiplies the damage: what rules and curses add
 *   gun:   { by: 'gun', hot: was the round hot, 0 or 1, aimed, drawn, far: 0..1, pierced }
 * `sharp` in the answer: a shot that can knock a raised weapon aside.
 */
export function hitPower(build, hit) {
  if (hit.by === 'charm') return charmPower(build, hit);
  const power = plainPower(build, hit);
  power.dmg *= hit.k ?? 1;
  return power;
}

function plainPower(build, hit) {
  const trick = hit.skill && SKILLS[build[hit.by].type];
  if (hit.by === 'blade') {
    if (trick) {
      const w = BLADES[build.blade.type];
      return { dmg: w.dmg * trick.dmg * (hit.back ? w.back : 1) * build.blade.power, poise: w.poise * trick.poise, el: build.blade.el, marks: 2, heavy: true };
    }
    const w = BLADES[build.blade.type], heavy = hit.charge != null, s = w.chain[hit.step] ?? w.chain[0];
    const k = heavy ? 1 : s.k;
    return {
      dmg: w.dmg * k * (heavy ? mix(CHARGE.dmg, hit.charge) : 1) * (hit.back ? w.back : 1) * build.blade.power,
      poise: w.poise * k * (heavy ? mix(CHARGE.poise, hit.charge) : 1),
      el: build.blade.el, marks: heavy ? 2 : 1, heavy,
    };
  }
  if (trick) {
    const g = GUNS[build.gun.type], k = trick.cone ? 1 - 0.4 * hit.far : 1;
    return { dmg: g.dmg * trick.dmg * k * build.gun.power, poise: g.poise * trick.poise * k, el: build.gun.el, marks: 1, heavy: !!(trick.pin || trick.cone), pin: trick.pin, sharp: !!trick.pin };
  }
  const g = GUNS[build.gun.type];
  const k = mix([ROUND.cold, ROUND.hot], hit.hot ?? 0) * (hit.aimed ? g.aimed ?? 1 : 1) * (hit.drawn ? SWAP.draw : 1) * (g.cone ? 1 - 0.65 * hit.far : 1) * (hit.pierced ? 0.7 : 1);
  return { dmg: g.dmg * k * build.gun.power, poise: g.poise * k, el: build.gun.el, marks: 1, heavy: !!hit.aimed || !!g.heavy, sharp: !!hit.aimed || !!hit.drawn || hit.hot > 0.5 || !!g.needsAim };
}

/** What everyone wakes up with. */
export const RUST = { blade: { type: 'sabre', el: null, power: 1 }, gun: { type: 'revolver', el: null, power: 1 } };
