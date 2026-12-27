// What weapons do. Seconds, metres, points of damage. The same numbers run on the client, the server and the bots.
import { charmPower } from './charms.js';
import { SKILLS } from './skills.js';

export const DRUM = 6;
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
 * Guns. `gap` between shots, `walk` share of running speed while shooting, `raise` before the very first shot.
 * `rounds` spent by one shot. `kick`: metres the shot throws its owner back.
 * `aim`: holding the button that long makes the shot `aimed` times stronger.
 */
export const GUNS = {
  revolver: { dmg: 17, poise: 10, range: 17, gap: 0.34, raise: 0.1, walk: 0.7, rounds: 1, aim: 0.55, aimed: 1.8, stop: 0.03, kick: 0 },
  pistols: { dmg: 10, poise: 5, range: 11, gap: 0.15, raise: 0.1, walk: 0.92, rounds: 1, auto: true, stop: 0, kick: 0 },
  sawnoff: { dmg: 19, poise: 26, range: 6.5, gap: 0.55, raise: 0.12, walk: 0.6, rounds: 2, cone: 34, stop: 0.07, kick: 1.3 },
  musket: { dmg: 21, poise: 11, range: 26, gap: 0.7, raise: 0.12, walk: 0.35, rounds: Infinity, aim: 0.45, needsAim: true, pierce: true, stop: 0.09, kick: 0.5 },
};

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
 *   gun:   { by: 'gun', rounds, el, aimed, drawn, far: 0..1, pierced }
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
    return { dmg: g.dmg * trick.dmg * k * build.gun.power, poise: g.poise * trick.poise * k, el: hit.el, marks: 1, barrel: build.gun.el, heavy: !!(trick.pin || trick.cone), pin: trick.pin };
  }
  const g = GUNS[build.gun.type], n = Math.min(hit.rounds, g.rounds);
  const k = (hit.aimed ? g.aimed ?? 1 : 1) * (hit.drawn ? SWAP.draw : 1) * (g.cone ? 1 - 0.65 * hit.far : 1) * (hit.pierced ? 0.7 : 1);
  return { dmg: g.dmg * n * k * build.gun.power, poise: g.poise * n * k, el: hit.el, marks: 1, barrel: build.gun.el, heavy: hit.aimed || n > 1 };
}

/** What everyone wakes up with. */
export const RUST = { blade: { type: 'sabre', el: null, power: 1 }, gun: { type: 'revolver', el: null, power: 1 } };
