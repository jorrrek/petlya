// How a hero fights: one state machine for the player's own body and for the test bots.
// It never draws or sends anything. It changes the fighter and the feet, and tells what happened through `emit`.
import { BLADES, CHARGE, GUNS, HEAL, SWAP } from './arsenal.js';
import { canShoot, charmed, pace, pounceOf, putOff, spend, stepCharms, traitsOf } from './charms.js';
import { angleTo, bladeTarget, bodyOf, gunTarget, lineOfFire, loadRounds, within } from './hands.js';
import { FOOT, glide, startRoll, stepFoot, wrap } from './move.js';
import { parry, startSkill, stepFlying, stepSkill } from './skills.js';
import { clamp } from './world.js';

const RAD = Math.PI / 180;
const BUFFER = { attack: 0.24, swap: 0.24, roll: 0.22, parry: 0.12, heal: 0.15, skill1: 0.24, skill2: 0.24 }; // how long an early press is remembered
const DODGE = { safe: 0.26, tiredSafe: 0.13, sharp: 0.14, breath: 2, regain: 0.55 };
/** A blow met with the blade in the first `window` seconds glances off and throws its owner off balance. Too early, and one stands open until `time`, and waits. */
export const PARRY = { window: 0.24, time: 0.48, wait: 0.35, walk: 0.4, wide: 1.9 };
const TAP = 0.12; // a press on a gun longer than this starts careful aiming
const READY = 1.4; // seconds the gun stays raised after a shot
const MERCY = 0.8; // nobody can touch you for this long after a heavy blow
const KNOCK = 0.42;
const HOLD_LIMIT = 1.6;
const LOW = 33; // below this one is near the edge
const HEAVY = 10; // a scar this deep is a heavy wound

export const newFighter = (build, traits = traitsOf(build)) => ({
  build, traits, hp: 100, scar: 0, hand: 'blade', drum: [], part: 0, heals: traits.heals, // drum: rounds in the gun, all of them earned with the blade
  act: null, t: 0, // what the hands are doing and for how long
  want: {}, // remembered presses: seconds left
  stop: 0, safe: 0, rolled: 9, breath: DODGE.breath, calm: 99, mercy: 0, // rolled: seconds since the last roll began
  chain: 0, chainFor: 0, landed: 0, warm: 0, draw: 0, leap: 0, sharp: 0, ready: 0, gap: 0, guard: 0, // guard: seconds before the blade can be raised to parry again
  target: null, focus: 0, // fraction of the next shot prepared through the sights
  cool: { blade: 0, gun: 0 }, skill: null, flying: null, // tricks: seconds to wait, the running one, an axe in the air
  // What charms.js keeps: fires on the ground, blows to come back, the raven, free shots, counters.
  clock: 0, fields: [], echoes: [], scorched: new Map(), done: new Set(), raven: null, burning: null, free: 0, fired: 0, blows: 0, toll: false, pounce: 0, shotAt: null,
  rage: 0, doom: 0, doomed: 0, // the knots: blood for blood, a death put off and when the next one may be
});
const knot = (f, id) => f.traits.perks.has(id);
const edge = (f) => f.hp < LOW;

/** Other weapons in the same hands. Rounds move over to another gun as far as it has room, so changing guns loads nothing. */
export function dress(f, build, perks = [...f.traits.perks]) {
  f.focus = 0;
  f.build = build;
  f.traits = traitsOf(build, perks);
  f.drum.length = Math.min(f.drum.length, f.traits.drum);
  f.heals = Math.min(f.heals, f.traits.heals);
  f.raven = null;
  f.free = 0;
  if (f.act !== 'down') { f.act = null; f.flying = f.skill = null; }
}

export const ceiling = (f) => 100 - f.scar;

// ---------- the blade ----------

function startSwing(f, me, intent, targets, emit) {
  const w = BLADES[f.build.blade.type], spun = knot(f, 'swing') && f.rolled < 0.95, step = spun ? w.chain.length - 1 : f.chainFor > 0 ? f.chain % w.chain.length : 0, s = w.chain[step];
  const lunge = w.lunge * (f.leap > 0 ? pounceOf(f) : 1), v = pace(f, 'blade'), { best, face } = bladeTarget(f, me, intent, targets, w.reach + lunge);
  f.act = 'swing';
  f.t = 0;
  const whirl = f.traits.rules.whirl && step === w.chain.length - 1;
  f.swing = { ...s, wind: s.wind / v, next: s.next / v, rest: s.rest / v, arc: whirl ? 360 : s.arc, wide: whirl ? 0.5 : 0, step, w, heavy: false, charge: null, far: lunge, face: best ? angleTo(me, best) : face, hit: new Set(), loaded: 0, held: true, raised: false, struck: false };
  f.target = best?.id ?? null;
  f.leap = 0;
  emit('swing', { move: whirl ? 'wideRight' : s.move, wind: f.swing.wind, cut: s.cut, rest: f.swing.rest, heavy: false });
}

function releaseHeavy(f, me, intent, targets, emit) {
  const s = f.swing, h = s.w.heavy, v = pace(f, 'blade'), { best, face } = bladeTarget(f, me, intent, targets, s.w.reach + h.lunge);
  Object.assign(s, h, { heavy: true, charge: f.power, far: h.lunge, wind: 0.05, next: h.rest / v, rest: h.rest / v, wide: 0, k: 1, face: best ? angleTo(me, best) : face });
  f.target = best?.id ?? null;
  f.act = 'swing';
  f.t = 0;
  emit('swing', { move: h.move, wind: s.wind, cut: h.cut, rest: s.rest, heavy: true, power: f.power });
}

function load(f, s, emit) {
  const amount = s.w.load * (s.heavy ? CHARGE.load : 1), room = 3 - s.loaded;
  s.loaded += amount;
  loadRounds(f, Math.min(room, amount), emit);
}

/** The cut travels across its arc, so a crowd is struck one after another. */
function cutThrough(f, me, targets, ride, emit) {
  const s = f.swing, done = clamp((f.t - s.wind) / s.cut, 0, 1), half = (s.arc * RAD) / 2;
  for (const o of targets) {
    if (s.hit.has(bodyOf(o))) continue;
    const d = Math.hypot(o.x - me.x, o.z - me.z), off = wrap(angleTo(me, o) - me.face);
    if (d - o.r > s.w.reach + s.wide + (knot(f, 'span') ? 0.45 : 0) + (ride ? 0.7 : 0) || Math.abs(off) > half + Math.asin(Math.min(1, o.r / Math.max(d, o.r)))) continue;
    // side 1 travels from the right hand (negative angles) to the left.
    if ((off * s.side + half) / (2 * half) > done + 0.35) continue;
    if (!s.hit.size) f.warm += s.heavy ? SWAP.warm : 1;
    s.hit.add(bodyOf(o));
    f.landed = SWAP.window * (knot(f, 'warm') ? 2 : 1);
    const back = Math.cos(wrap(o.face - me.face)) > 0.45;
    emit('hit', { foe: o, hit: { by: 'blade', step: s.step, charge: s.charge, back, ride: ride ? clamp(ride.v / 16.5, 0, 1) : 0 }, dx: Math.sin(me.face + off * 0.5), dz: Math.cos(me.face + off * 0.5), side: s.side });
    if (s.loaded < 3) load(f, s, emit);
    if (s.heavy && s.hit.size === 1 && knot(f, 'handful')) loadRounds(f, 1, emit);
    // The weight of the blow: the first body stops the blade the longest.
    f.stop = Math.min(0.14, Math.max(f.stop, 0) + (s.hit.size === 1 ? s.w.stop * (s.heavy ? 1.5 : s.k) : 0.025));
  }
}

function stepSwing(f, me, intent, targets, dt, ride, emit) {
  const s = f.swing, w = s.w, goal = targets.find((o) => o.id === f.target);
  if (!intent.held) s.held = false;
  if (f.t < s.wind) {
    if (goal) s.face = angleTo(me, goal);
    if (!ride) me.face = wrap(me.face + wrap(s.face - me.face) * (1 - Math.exp(-22 * dt)));
  } else if (!s.heavy && s.held && !s.struck) {
    // Still holding at the top of the wind-up: keep it there.
    if (!s.raised) { s.raised = true; emit('held', { move: s.move }); }
    if (f.t < CHARGE.least) return;
    f.act = 'charge';
    f.power = 0;
    emit('charge', { move: w.heavy.move });
    return;
  } else if (s.raised) {
    // Let go before it became a heavy one: the cut starts now.
    s.raised = false;
    s.wind = 0.03;
    f.t = 0;
    emit('swing', { move: s.move, wind: s.wind, cut: s.cut, rest: s.rest, heavy: false, again: true });
  }

  // Step into the blow: the body arrives together with the blade.
  if (!ride) {
    const from = s.wind * 0.35, to = s.wind + s.cut * 0.5;
    let v = 0;
    if (f.t >= from && f.t < to) {
      const gap = goal ? Math.hypot(goal.x - me.x, goal.z - me.z) - goal.r - w.reach * 0.55 : Math.hypot(intent.x, intent.z) > 0.25 ? 0.9 : 0.35;
      v = clamp(gap, 0, s.far) / Math.max(dt, to - f.t);
      v = Math.min(v, (s.far / (to - from)) * 1.2);
    }
    me.vx = Math.sin(s.face) * v;
    me.vz = Math.cos(s.face) * v;
    if (f.t < s.wind + s.cut) glide(me, dt);
  } else me.face = s.face;

  if (f.t >= s.wind && f.t < s.wind + s.cut + dt) { s.struck = true; cutThrough(f, me, targets, ride, emit); }
  const rest = f.t - s.wind - s.cut;
  if (rest < 0) return;
  f.chain = s.heavy ? 0 : s.step + 1;
  f.chainFor = 0.5;
  // After the first half of the follow-through walking is allowed to cut it short.
  if (rest >= s.next && f.want.attack > 0) { f.act = null; return; }
  if (!ride && rest > s.next + 0.05) {
    const moving = Math.hypot(intent.x, intent.z) > 0.25;
    if (moving) { f.act = null; return; }
  }
  if (!ride) stepFoot(me, 0, 0, dt);
  if (rest >= s.rest) f.act = null;
}

// ---------- the gun ----------

function fire(f, me, intent, targets, { aimed = false }, emit) {
  if (f.draw > 0 && knot(f, 'draw')) f.free++;
  f.focus = 0;
  const load = spend(f);
  if (!load) { f.act = null; return; }
  const g = GUNS[f.build.gun.type], drawn = f.draw > 0, { best, face } = gunTarget(f, me, intent, targets, g.range);
  const sharp = aimed || f.sharp > 0, { hot } = load, el = f.build.gun.el ?? null, through = !!g.pierce || !!f.traits.rules.back;
  const a = face + (sharp || g.cone || intent.precise ? 0 : (g.auto ? 4 : 1.2) * RAD * Math.sin(f.shots = (f.shots ?? 0) + 2.4));
  const dx = Math.sin(a), dz = Math.cos(a);
  f.target = best?.id ?? f.target;
  f.sharp = f.draw = 0;
  me.face = wrap(face);

  const { struck, clear, end } = lineOfFire(me, targets, g.cone ? face : a, { ...g, pierce: through });
  emit('shot', { dx, dz, end, wall: !struck.length && clear < g.range, missed: !struck.length, el, hot, aimed: sharp, drawn, type: f.build.gun.type });
  struck.forEach(({ o, d, dx, dz }, i) => {
    emit('hit', { foe: o, hit: { by: 'gun', hot, aimed: sharp, drawn, far: clamp((d - o.r - 1) / (g.range - 1), 0, 1), pierced: i > 0 && through }, dx, dz, side: 0 });
  });
  if (struck.length) f.stop = Math.max(f.stop, g.stop * (sharp ? 1.6 : 1));
  f.gap = g.gap / pace(f, 'gun');
  f.ready = READY;
  f.act = 'shot';
  f.t = 0;
  f.kick = g.kick;
}

function stepGun(f, me, intent, targets, dt, ride, emit) {
  const g = GUNS[f.build.gun.type], aiming = (g.aim ?? 0.4) / (knot(f, 'steady') ? 1.5 : 1);
  // Sighting alone never pulls the trigger. A partial hold carries into the normal aim timer.
  if (!f.act && intent.precise && intent.aim && canShoot(f) && f.focus < 1) {
    f.focus += dt / aiming;
    if (f.focus >= 1 - 1e-9) { f.focus = 1; emit('steady'); }
  }
  if (f.act === 'raise' && f.focus === 1) {
    fire(f, me, intent, targets, { aimed: !!g.aimed }, emit);
  } else if (f.act === 'raise' && f.t >= (f.draw > 0 || f.ready > 0 ? 0 : g.raise)) {
    if (!intent.held) f.let = true;
    const quick = g.auto || f.draw > 0 || f.let;
    if (g.needsAim || (!quick && f.t >= TAP && g.aim)) {
      f.act = 'aim';
      f.t = f.focus * aiming;
      f.power = f.focus;
      if (!g.needsAim) emit('aim');
    } else if (quick || f.t >= TAP) fire(f, me, intent, targets, {}, emit);
  } else if (f.act === 'aim') {
    f.power = clamp(f.t / aiming, 0, 1);
    if (intent.precise) f.focus = f.power;
    if (f.power >= 1 && f.power - dt / aiming < 1 && !f.steady) { f.steady = true; emit('steady'); }
    const early = !intent.held || f.let;
    if (early && (f.power >= 1 || !g.needsAim)) { f.steady = false; fire(f, me, intent, targets, { aimed: f.power >= 1 && !g.needsAim }, emit); }
    if (!intent.held) f.let = true; // a tap with a musket still takes its time and then fires
  } else if (f.act === 'shot' && f.t >= f.gap) {
    const late = f.t - f.gap;
    f.act = null;
    if (g.auto && intent.held && canShoot(f)) { fire(f, me, intent, targets, {}, emit); f.t = late; }
  }
}

/** The axe is still in the air: nothing to strike with, but the feet go on. */
const stepEmpty = (f, me, intent, dt, ride) => { if (!ride) stepFoot(me, intent.x, intent.z, dt); };

// ---------- every frame ----------

/**
 * After a kill, a wound or a reaction the world calls killed() of charms.js, takeBlow() and reacted() below.
 * intent: { x, z, attack, held, roll, parry, swap, heal, skill1, skill2, aim: {x, z} | null, loose, precise }
 *   attack, roll, parry, swap, heal, skill1, skill2 are true on the frame of the press; `aim` is a hand-made direction, `loose` means it came from a thumb.
 * targets: [{ id, x, z, r, face }]. ride: the horse under the hero, or null.
 */
export function stepFighter(f, me, intent, all, dt, say, ride = null) {
  if (f.focus && (!intent.precise || !intent.aim || f.hand !== 'gun' || !canShoot(f) ||
      me.roll > 0 || (f.act && f.act !== 'raise' && f.act !== 'aim'))) f.focus = 0;
  const targets = within(all, f.hand);
  const emit = charmed(f, me, targets, say, ride);
  for (const k in BUFFER) f.want[k] = intent[k] ? BUFFER[k] : Math.max(0, (f.want[k] ?? 0) - dt);
  f.safe = Math.max(0, f.safe - dt);
  f.mercy = Math.max(0, f.mercy - dt);
  f.rolled += dt;

  // The blow hangs in the air for a moment, unless one needs to get out of there.
  if (f.stop > 0) {
    if (!(f.want.roll > 0 && !ride)) { f.stop -= dt; return; }
    f.stop = 0;
  }
  for (const k of ['chainFor', 'landed', 'draw', 'leap', 'sharp', 'ready', 'guard', 'rage', 'doomed']) f[k] = Math.max(0, f[k] - dt);
  if (f.doom > 0 && (f.doom -= dt) <= 0) { f.doom = f.hp = 0; f.act = 'down'; f.t = 0; emit('down', {}); }
  f.breath = Math.min(f.traits.breath, f.breath + DODGE.regain * dt);
  f.calm += dt;
  if (f.act !== 'down' && f.doom <= 0) {
    if (f.calm > 4 && f.traits.regen) f.hp = Math.min(ceiling(f), f.hp + 12 * dt);
    else if (f.night > 0.5 && knot(f, 'dark')) f.hp = Math.min(ceiling(f), f.hp + 2.5 * dt);
  }
  const haste = knot(f, 'edge') && edge(f) ? 2 : 1;
  for (const hand in f.cool) f.cool[hand] = Math.max(0, f.cool[hand] - dt * haste);
  if (f.flying) stepFlying(f, me, within(all, 'blade'), dt, emit);
  stepCharms(f, me, within(all, 'blade'), dt, say, ride);
  f.t += dt;
  if (f.act === 'hung') { hang(f, me, emit); return; }
  if (f.act === 'down') { stepFoot(me, intent.x, intent.z, dt, { walk: 0.14 }); return; }

  const s = f.swing, cutting = f.act === 'swing' && f.t > s.wind && f.t < s.wind + s.cut, thrown = f.act === 'hurt';
  if (thrown) {
    // Knocked back: the push dies out, then the legs are yours again.
    const k = Math.max(0, 1 - f.t / KNOCK);
    me.vx = f.push.x * k * 2;
    me.vz = f.push.z * k * 2;
    glide(me, dt);
    if (f.t < KNOCK * 0.7) return;
    if (f.t >= KNOCK) f.act = null;
  }

  if (f.want.roll > 0 && !cutting && !ride && !(f.act === 'skill' && f.skill.t < f.skill.k.free)) {
    const tired = f.breath < 1 && !(knot(f, 'slack') && edge(f));
    if (startRoll(me, intent.x, intent.z, tired)) {
      f.focus = 0;
      f.want.roll = 0;
      if (!(knot(f, 'slack') && edge(f))) f.breath = Math.max(0, f.breath - 1);
      f.safe = (tired ? DODGE.tiredSafe : DODGE.safe) * f.traits.safe;
      me.far *= f.traits.roll;
      f.rolled = 0;
      // A roll in the middle of a chain does not lose it.
      if (f.act === 'swing' && s.struck) { f.chain = s.heavy ? 0 : s.step + 1; f.chainFor = 0.7; } else if (f.chainFor > 0) f.chainFor = Math.max(f.chainFor, 0.7);
      f.act = null;
      emit('roll', { tired });
    }
  }
  if (me.roll > 0) { stepFoot(me, intent.x, intent.z, dt); return; }

  if (f.act === 'skill') { if (stepSkill(f, me, intent, targets, dt, emit, ride)) f.act = null; return; }

  const loose = !f.act || (f.act === 'swing' && f.t >= s.wind + s.cut) || f.act === 'charge' || f.act === 'aim' || (f.act === 'shot' && f.t > 0.06);
  for (const [key, hand] of [['skill1', 'blade'], ['skill2', 'gun']]) {
    if (!(f.want[key] > 0 && loose)) continue;
    if (startSkill(f, me, hand, intent, within(all, hand), emit, ride)) { f.focus = 0; f.want[key] = 0; return; }
  }
  if (f.want.parry > 0 && loose && !ride && !f.flying && f.guard <= 0) {
    f.focus = 0;
    f.want.parry = 0;
    if (f.hand !== 'blade') { f.hand = 'blade'; emit('swap', { hand: 'blade' }); }
    const { best, face } = bladeTarget(f, me, intent, within(all, 'blade'), 5);
    Object.assign(f, { act: 'parry', t: 0, steady: false, front: best ? angleTo(me, best) : face });
    me.face = f.front;
    emit('guard', {});
  }
  if (f.want.swap > 0 && loose && !(f.flying && f.hand === 'gun')) {
    f.focus = 0;
    f.want.swap = 0;
    f.hand = f.hand === 'blade' ? 'gun' : 'blade';
    if (f.hand === 'gun') {
      f.draw = f.landed > 0 && f.warm >= SWAP.warm ? SWAP.window : 0;
      if (f.draw) f.warm = 0;
      f.ready = READY;
    } else f.leap = 0.7;
    f.act = 'swap';
    f.t = 0;
    f.steady = false;
    emit('swap', { hand: f.hand });
  }
  if (f.act === 'swap' && f.t >= SWAP.time) f.act = null;

  if (f.want.heal > 0 && !f.act && f.heals > 0 && f.hp < ceiling(f) - 1) {
    f.focus = 0;
    f.want.heal = 0;
    f.act = 'heal';
    f.t = 0;
    f.healed = false;
    emit('heal', {});
  }
  if (f.want.attack > 0 && !f.act) {
    f.want.attack = 0;
    f.let = !intent.held;
    if (f.flying && (f.hand === 'blade' || !canShoot(f))) return stepEmpty(f, me, intent, dt, ride);
    // An empty gun never clicks: the hand goes for the blade by itself.
    if (f.hand === 'gun' && !canShoot(f)) { f.hand = 'blade'; f.leap = 0.7; emit('swap', { hand: 'blade', dry: true }); }
    if (f.hand === 'blade') startSwing(f, me, intent, targets, emit);
    else { f.act = 'raise'; f.t = 0; f.steady = false; emit('raise', {}); }
  }

  let walk = 1, face = null, turn = FOOT.turn;
  if (f.act === 'swing') { stepSwing(f, me, intent, targets, dt, ride, emit); if (f.act === 'swing') return; }
  if (f.act === 'charge') {
    f.power = clamp((f.t - CHARGE.least) / ((CHARGE.full - CHARGE.least) / pace(f, 'blade') / (knot(f, 'weight') ? 1.5 : 1)), 0, 1);
    if (!intent.held || f.t > HOLD_LIMIT) { releaseHeavy(f, me, intent, targets, emit); return; }
    const { best, face: to } = bladeTarget(f, me, intent, targets, BLADES[f.build.blade.type].reach + BLADES[f.build.blade.type].heavy.lunge);
    walk = CHARGE.walk;
    face = best ? angleTo(me, best) : to;
  } else if (f.act === 'parry') {
    walk = PARRY.walk;
    face = f.front;
    turn = 26;
    if (f.t >= PARRY.time) { f.act = null; f.guard = PARRY.wait; emit('lower', {}); }
  } else if (f.act === 'heal') {
    walk = HEAL.walk;
    if (!f.healed && f.t >= HEAL.at) { f.healed = true; f.heals--; if (knot(f, 'stitch')) f.scar = Math.max(0, f.scar - 12); f.hp = Math.min(ceiling(f), f.hp + HEAL.amount); emit('healed', {}); }
    if (f.t >= HEAL.time) f.act = null;
  } else if (f.hand === 'gun') {
    stepGun(f, me, intent, targets, dt, ride, emit);
    if (intent.precise || f.act === 'raise' || f.act === 'aim' || f.act === 'shot' || f.ready > 0) {
      const g = GUNS[f.build.gun.type], { face: to } = gunTarget(f, me, intent, targets, g.range);
      walk = !f.act || (f.act === 'aim' && knot(f, 'stroll')) ? 1 : g.walk * (f.act === 'aim' ? 0.55 : 1);
      if (intent.precise) walk = Math.min(walk, .52);
      if (intent.precise || f.act || targets.length) { face = to; turn = 24; }
    }
  }
  if (ride) { if (face !== null) me.face = face; return; }
  if (f.kick > 0) {
    // The gun shoves its owner.
    const v = Math.sqrt(2 * FOOT.stop * f.kick);
    me.vx -= Math.sin(me.face) * v;
    me.vz -= Math.cos(me.face) * v;
    f.kick = 0;
  }
  stepFoot(me, intent.x, intent.z, dt, { walk, face, turn });
}

// ---------- in the noose ----------

const HANG = { time: 4.2, plea: 0.28, dmg: 14, scar: 20 };

/** The rope has closed. Where the body hangs is not decided here. */
export function hangUp(f, emit) {
  if (f.act === 'down' || f.act === 'hung') return;
  Object.assign(f, { act: 'hung', focus: 0, t: 0, stop: 0, skill: null, burning: null, struggle: 0 });
  f.want = {};
  emit('hung', {});
}
/** One round is enough to shoot the rope through. Without one all that is left is to kick, and to pay with a scar. */
function hang(f, me, emit) {
  me.vx = me.vz = 0;
  if (f.t > 0.45 && (f.want.attack > 0 || f.want.skill2 > 0 || f.want.roll > 0)) {
    f.want = {};
    if (canShoot(f)) { spend(f); letDown(f, emit, 'shot'); return; }
    f.struggle += HANG.plea;
    emit('struggle', { left: Math.max(0, 1 - (f.t + f.struggle) / HANG.time) });
  }
  if (f.t + f.struggle < HANG.time) return;
  f.scar = Math.min(75, f.scar + HANG.scar * f.traits.scar);
  f.hp = Math.min(f.hp - HANG.dmg, ceiling(f));
  letDown(f, emit, 'torn');
  if (f.hp <= 0 && !putOff(f, emit)) { f.hp = 0; f.act = 'down'; f.t = 0; emit('down', {}); }
}
/** how: 'shot' by oneself, 'torn' after the whole time, 'friend' by somebody else's blow. */
export function letDown(f, emit, how) {
  if (f.act !== 'hung') return;
  f.act = null;
  f.safe = 0.5;
  f.mercy = MERCY;
  f.calm = 0;
  emit('loose', { how });
}

// ---------- taking a blow ----------

/**
 * blow: { dmg, scar, push: metres, dx, dz }. Returns 'dodged' (also when parried), 'safe', 'hurt' or 'down'.
 * Whoever is being hit decides whether it landed, so a slow network never steals a dodge.
 */
export function takeBlow(f, me, blow, emit) {
  if (f.act === 'down' || f.act === 'hung') return 'safe';
  if (f.safe > 0) {
    if (f.rolled < DODGE.sharp && f.sharp < 1) {
      f.breath = f.traits.breath;
      if (f.traits.rules.breath) loadRounds(f, 2, emit);
      if (knot(f, 'moment')) loadRounds(f, 1, emit);
      f.sharp = 1.6;
      emit('sharp', {});
    }
    return 'dodged';
  }
  if (f.mercy > 0) return 'safe';
  if (parry(f)) { emit('parry', { ...blow }); return 'dodged'; }
  if (f.act === 'parry' && f.t <= PARRY.window && Math.abs(wrap(Math.atan2(-blow.dx, -blow.dz) - me.face)) < PARRY.wide) {
    // The hand is free at once: strike back, or draw while he staggers.
    Object.assign(f, { act: null, t: 0, guard: 0, stop: 0.07, safe: Math.max(f.safe, 0.2), landed: SWAP.window * 2, warm: Math.max(f.warm, SWAP.warm) });
    loadRounds(f, 1, emit);
    emit('parry', { ...blow, met: true });
    return 'dodged';
  }
  const s = f.swing, iron = f.traits.rules.iron && (f.act === 'charge' || (f.act === 'swing' && f.t < s.wind + s.cut)) ? f.traits.rules.iron : 0;
  if (iron) blow = { ...blow, push: 0, dmg: blow.dmg * (1 - 0.45 * iron) };
  if (f.act === 'charge' && knot(f, 'rooted')) blow = { ...blow, push: 0, dmg: blow.dmg * 0.67 };
  if (knot(f, 'hide')) { const k = 1 - (0.33 * f.scar) / 75; blow = { ...blow, dmg: blow.dmg * k, scar: blow.scar * k }; }
  if (f.focus && f.act === 'aim') { f.t = f.power = 0; f.steady = false; }
  f.focus = 0;
  if (f.doom > 0) { emit('hurt', { ...blow, push: 0 }); return 'hurt'; } // already dead, only later
  const heavy = blow.scar >= HEAVY;
  if (heavy && knot(f, 'toll')) f.rage = 5;
  if (heavy && knot(f, 'spite')) loadRounds(f, 3, emit);
  f.hp -= blow.dmg;
  f.scar = Math.min(75, f.scar + blow.scar * f.traits.scar);
  f.hp = Math.min(f.hp, ceiling(f));
  f.calm = 0;
  if (f.hp <= 0 && putOff(f, emit)) { emit('hurt', { ...blow, push: 0 }); return 'hurt'; }
  if (f.hp <= 0) {
    f.hp = 0;
    f.act = 'down';
    f.t = 0;
    emit('down', {});
    return 'down';
  }
  if (blow.push > 0) {
    f.act = 'hurt';
    f.t = f.stop = 0;
    f.steady = false;
    f.push = { x: (blow.dx * blow.push) / KNOCK, z: (blow.dz * blow.push) / KNOCK };
    f.mercy = MERCY;
    f.chainFor = 0;
    me.roll = 0;
  } else f.mercy = Math.max(f.mercy, 0.12);
  emit('hurt', { ...blow });
  return 'hurt';
}

/** Two elements have met on somebody by this hand. */
export function reacted(f, emit) {
  if (knot(f, 'alloy')) loadRounds(f, 2, emit);
}

/** A friend's hand: back on one's feet, with a deeper scar. */
export function raised(f, emit) {
  if (f.act !== 'down') return;
  f.scar = Math.min(60, f.scar + 12);
  Object.assign(f, { act: null, t: 0, hp: Math.min(ceiling(f), 45), safe: 1.2, mercy: 1.2, calm: 0, breath: f.traits.breath });
  emit('raised', {});
}
