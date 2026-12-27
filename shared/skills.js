// One trick for every weapon: E belongs to the blade, R to the gun. A trick puts its own weapon into the hand by itself.
import { BLADES, GUNS } from './arsenal.js';
import { angleTo, bladeTarget, bodyOf, gunTarget, lineOfFire, loadRounds } from './hands.js';
import { FOOT, glide, stepFoot, wrap } from './move.js';
import { clamp, collide, ray } from './world.js';

const RAD = Math.PI / 180;

/**
 * cool: seconds before the next one. dmg, poise: times the weapon's own. saddle: works on horseback.
 * free: after this many seconds a roll may cut it short.
 */
export const SKILLS = {
  knife: { name: 'За спину', cool: 8, free: 0.34, dmg: 2.6, poise: 4, range: 6.5, dash: 0.2, time: 0.46 },
  sabre: { name: 'Сквозь строй', cool: 9, free: 0.28, dmg: 1.8, poise: 2, far: 6, dash: 0.26, time: 0.5, wide: 1.25 },
  axe: { name: 'Бросок', cool: 10, free: 0.2, dmg: 1, poise: 1.1, far: 9.5, wind: 0.18, time: 0.36, out: 18, home: 17, wide: 0.6, saddle: true },
  greatsword: { name: 'Встречный', cool: 11, free: 0.05, dmg: 2.2, poise: 2.6, guard: 1, wind: 0.1, cut: 0.14, time: 0.6, reach: 3.5 },
  revolver: { name: 'Веер', cool: 9, free: 0.1, dmg: 0.9, poise: 1.2, gap: 0.075, saddle: true },
  pistols: { name: 'Подкат', cool: 8, free: 0.42, dmg: 1.15, poise: 1.6, far: 4.8, dash: 0.42, shots: 4, saddle: true },
  sawnoff: { name: 'В упор', cool: 11, free: 0.3, dmg: 1.9, poise: 2.4, range: 4.4, cone: 80, wind: 0.09, time: 0.42, kick: 4, saddle: true },
  musket: { name: 'Пригвоздить', cool: 12, free: 0.5, dmg: 2.1, poise: 2, wind: 0.34, time: 0.62, pin: 2.4, saddle: true },
};

const way = (me, intent) => {
  const m = Math.hypot(intent.x, intent.z);
  return m > 0.25 ? { x: intent.x / m, z: intent.z / m } : { x: Math.sin(me.face), z: Math.cos(me.face) };
};
const hitBlade = (emit, foe, me, dx, dz, back = false, side = 1) => emit('hit', { foe, hit: { by: 'blade', step: 0, charge: 1, back, ride: 0, skill: true }, dx, dz, side });
const behind = (o, me) => Math.cos(wrap(o.face - angleTo(me, o))) > 0.45;

/** Moves the body along its trick's straight line; the end of it is slower. */
function dash(s, me, dt, far, time) {
  const v = (far / time) * (1.35 - 0.7 * clamp(s.t / time, 0, 1));
  me.vx = s.dx * v;
  me.vz = s.dz * v;
  glide(me, dt);
}

function shoot(f, me, target, face, el, emit, { range, pierce = false, pin = false, cone = 0 } = {}) {
  const g = GUNS[f.build.gun.type], line = lineOfFire(me, target.all, face, { range, pierce, cone });
  me.face = wrap(face);
  emit('shot', { dx: Math.sin(face), dz: Math.cos(face), end: line.end, wall: !line.struck.length && line.clear < range, el, rounds: g.cone ? 2 : 1, aimed: pin, drawn: false, type: f.build.gun.type, trick: true });
  line.struck.forEach(({ o, d, dx, dz }) => emit('hit', { foe: o, hit: { by: 'gun', rounds: 1, el, aimed: false, drawn: false, far: clamp((d - o.r - 1) / range, 0, 1), pierced: false, skill: true }, dx, dz, side: 0 }));
  if (line.struck.length) f.stop = Math.max(f.stop, g.stop);
}

/** begin returns false when there is nothing to do; step returns true when it is over. */
const TRICKS = {
  knife: {
    begin(f, s, me, intent, targets) {
      const { best } = bladeTarget(f, me, intent, targets, s.k.range);
      if (!best) return false;
      const side = Math.sign((me.x - best.x) * Math.cos(best.face) - (me.z - best.z) * Math.sin(best.face)) || 1;
      Object.assign(s, { goal: best.id, side, fx: me.x, fz: me.z });
      f.safe = Math.max(f.safe, s.k.dash + 0.08);
      return true;
    },
    step(f, s, me, intent, targets, dt, emit) {
      const o = targets.find((t) => t.id === s.goal), u = clamp(s.t / s.k.dash, 0, 1);
      if (o && s.t < s.k.dash + dt) {
        // Round him, not through him.
        const far = o.r + 0.85, tx = o.x - Math.sin(o.face) * far, tz = o.z - Math.cos(o.face) * far, bow = Math.sin(u * Math.PI) * 1.3 * s.side;
        const p = { x: s.fx + (tx - s.fx) * u + Math.cos(o.face) * bow, z: s.fz + (tz - s.fz) * u - Math.sin(o.face) * bow };
        collide(p, FOOT.radius);
        me.vx = (p.x - me.x) / dt;
        me.vz = (p.z - me.z) / dt;
        Object.assign(me, p);
        me.face = angleTo(me, o);
      } else { me.vx = me.vz = 0; }
      if (!s.cut && s.t >= s.k.dash - 0.06) { s.cut = true; emit('swing', { move: 'stab', wind: 0.08, cut: 0.06, rest: 0.28, heavy: true, power: 1 }); }
      if (!s.done && s.t >= s.k.dash + 0.03) {
        s.done = true;
        if (o && Math.hypot(o.x - me.x, o.z - me.z) - o.r < BLADES.knife.reach + 0.3) {
          hitBlade(emit, o, me, Math.sin(me.face), Math.cos(me.face), behind(o, me));
          loadRounds(f, 2, emit);
          f.stop = 0.09;
          f.landed = 0.5;
          f.warm += 2;
        }
      }
      return s.t >= s.k.time;
    },
  },

  sabre: {
    begin(f, s, me, intent, targets, emit) {
      const { best, face } = bladeTarget(f, me, intent, targets, s.k.far), a = best ? angleTo(me, best) : face;
      Object.assign(s, { dx: Math.sin(a), dz: Math.cos(a), hit: new Set() });
      me.face = a;
      f.safe = Math.max(f.safe, s.k.dash + 0.04);
      emit('swing', { move: 'dashCut', wind: 0.05, cut: s.k.dash, rest: 0.24, heavy: true, power: 0.8 });
      return true;
    },
    step(f, s, me, intent, targets, dt, emit) {
      if (s.t < s.k.dash) dash(s, me, dt, s.k.far, s.k.dash);
      else if (s.t > s.k.dash + 0.1) stepFoot(me, intent.x, intent.z, dt, { walk: 0.4 });
      else me.vx = me.vz = 0;
      if (s.t < s.k.dash + 0.03) for (const o of targets) {
        if (s.hit.has(bodyOf(o)) || Math.hypot(o.x - me.x, o.z - me.z) > s.k.wide + o.r) continue;
        s.hit.add(bodyOf(o));
        hitBlade(emit, o, me, s.dx, s.dz, behind(o, me), -1);
        if (s.hit.size <= 3) loadRounds(f, 1, emit);
        // Only the first body is felt: the run must not stick.
        if (s.hit.size === 1) f.stop = 0.05;
        f.landed = 0.5;
        f.warm++;
      }
      return s.t >= s.k.time;
    },
  },

  axe: {
    begin(f, s, me, intent, targets, emit) {
      if (f.flying) return false;
      const { best, face } = bladeTarget(f, me, intent, targets, s.k.far);
      s.face = best ? angleTo(me, best) : face;
      s.goal = best?.id;
      emit('swing', { move: 'swipe', wind: s.k.wind, cut: 0.1, rest: 0.2, heavy: false, power: 0 });
      return true;
    },
    step(f, s, me, intent, targets, dt, emit, ride) {
      const o = targets.find((t) => t.id === s.goal);
      if (o && !s.done) s.face = angleTo(me, o);
      if (!ride) stepFoot(me, intent.x, intent.z, dt, { walk: 0.5, face: s.face, turn: 26 });
      else me.face = s.face;
      if (!s.done && s.t >= s.k.wind) {
        s.done = true;
        const dx = Math.sin(s.face), dz = Math.cos(s.face), far = Math.min(s.k.far, ray(me.x, me.z, dx, dz, s.k.far) - 0.2);
        f.flying = { x: me.x, z: me.z, dx, dz, far, gone: 0, home: false, hit: new Set() };
        emit('throw', { dx, dz, far });
        // Both hands are free now: a loaded gun is the natural next thing.
        if (f.drum.length) { f.hand = 'gun'; f.ready = 1.4; emit('swap', { hand: 'gun' }); }
      }
      return s.t >= s.k.time;
    },
  },

  greatsword: {
    begin(f, s, me, intent, targets, emit) {
      const { best, face } = bladeTarget(f, me, intent, targets, 6);
      s.face = best ? angleTo(me, best) : face;
      emit('guard', {});
      return true;
    },
    step(f, s, me, intent, targets, dt, emit) {
      const near = targets.reduce((a, o) => (Math.hypot(o.x - me.x, o.z - me.z) < Math.hypot((a?.x ?? 99) - me.x, (a?.z ?? 99) - me.z) ? o : a), null);
      if (near && Math.hypot(near.x - me.x, near.z - me.z) < 7) s.face = angleTo(me, near);
      if (!s.answer) {
        stepFoot(me, intent.x, intent.z, dt, { walk: 0.2, face: s.face });
        // Nobody dared: half of the wait is forgiven.
        if (s.t >= s.k.guard) { f.cool.blade *= 0.5; return true; }
        return false;
      }
      me.vx = me.vz = 0;
      me.face = s.face;
      const t = s.t - s.answer;
      if (!s.cut) { s.cut = true; f.safe = Math.max(f.safe, 0.4); emit('swing', { move: 'wideRight', wind: s.k.wind, cut: s.k.cut, rest: 0.4, heavy: true, power: 1 }); }
      if (!s.done && t >= s.k.wind + 0.03) {
        s.done = true;
        const met = new Set();
        for (const o of targets) {
          const d = Math.hypot(o.x - me.x, o.z - me.z);
          if (d - o.r > s.k.reach || met.has(bodyOf(o))) continue;
          met.add(bodyOf(o));
          hitBlade(emit, o, me, (o.x - me.x) / (d || 1), (o.z - me.z) / (d || 1));
        }
        if (met.size) { loadRounds(f, 3, emit); f.stop = 0.13; f.landed = 0.5; f.warm += 2; }
      }
      return t >= s.k.time;
    },
  },

  revolver: {
    begin(f, s) {
      if (!f.drum.length) return false;
      Object.assign(s, { left: f.drum.length, next: 0.08 });
      return true;
    },
    step(f, s, me, intent, targets, dt, emit, ride) {
      const range = GUNS.revolver.range * 0.75, { best, face } = gunTarget(f, me, intent, targets, range);
      if (!ride) stepFoot(me, intent.x, intent.z, dt, { walk: 0.45, face, turn: 30 }); else me.face = face;
      if (s.left > 0 && s.t >= s.next && f.drum.length) {
        s.left--;
        s.next += s.k.gap;
        // Every shot looks for the next throat around the first one.
        const near = targets.filter((o) => Math.hypot(o.x - me.x, o.z - me.z) - o.r < range && Math.abs(wrap(angleTo(me, o) - face)) < 50 * RAD && ray(me.x, me.z, Math.sin(angleTo(me, o)), Math.cos(angleTo(me, o)), range) > Math.hypot(o.x - me.x, o.z - me.z) - o.r - 0.1);
        const o = near.length ? near[s.left % near.length] : best, round = f.drum.shift();
        shoot(f, me, { all: targets }, (o ? angleTo(me, o) : face) + Math.sin(s.left * 2.4) * 1.5 * RAD, round === 'plain' ? null : round, emit, { range });
      }
      return s.left <= 0 && s.t > s.next + 0.12;
    },
  },

  pistols: {
    begin(f, s, me, intent, targets, emit, ride) {
      const { x, z } = way(me, intent);
      Object.assign(s, { dx: x, dz: z, left: s.k.shots });
      if (!ride) { f.safe = Math.max(f.safe, 0.3); emit('slide', { dx: x, dz: z }); }
      return true;
    },
    step(f, s, me, intent, targets, dt, emit, ride) {
      const { range } = GUNS.pistols, { best, face } = gunTarget(f, me, { ...intent, aim: intent.loose ? null : intent.aim }, targets, range);
      if (!ride) dash(s, me, dt, s.k.far, s.k.dash);
      me.face = best ? face : ride ? me.face : Math.atan2(s.dx, s.dz);
      const due = 0.05 + (s.k.shots - s.left) * 0.1;
      if (s.left > 0 && s.t >= due) { s.left--; shoot(f, me, { all: targets }, me.face, f.build.gun.el, emit, { range }); }
      return s.t >= s.k.dash + 0.06;
    },
  },

  sawnoff: {
    begin(f, s, me, intent, targets) { s.face = gunTarget(f, me, intent, targets, s.k.range + 1).face; f.safe = Math.max(f.safe, 0.2); return true; },
    step(f, s, me, intent, targets, dt, emit, ride) {
      me.face = s.face;
      if (!s.done && s.t >= s.k.wind) {
        s.done = true;
        shoot(f, me, { all: targets }, s.face, f.build.gun.el, emit, { range: s.k.range, cone: s.k.cone });
        if (!ride) { f.safe = Math.max(f.safe, 0.24); emit('kicked', {}); }
      }
      if (ride) return s.t >= s.k.time;
      if (s.done && s.t < s.k.wind + 0.26) dash({ t: s.t - s.k.wind, dx: -Math.sin(s.face), dz: -Math.cos(s.face) }, me, dt, s.k.kick, 0.26);
      else { me.vx = me.vz = 0; }
      return s.t >= s.k.time;
    },
  },

  musket: {
    begin(f, s, me, intent, targets) { s.face = gunTarget(f, me, intent, targets, GUNS.musket.range).face; return true; },
    step(f, s, me, intent, targets, dt, emit, ride) {
      const { range } = GUNS.musket;
      if (!s.done) s.face = gunTarget(f, me, intent, targets, range).face;
      if (ride) me.face = s.face; else stepFoot(me, intent.x, intent.z, dt, { walk: 0.15, face: s.face, turn: 26 });
      if (!s.done && s.t >= s.k.wind) { s.done = true; shoot(f, me, { all: targets }, s.face, f.build.gun.el, emit, { range, pin: true }); }
      return s.t >= s.k.time;
    },
  },
};

/** Tries to begin the trick of that hand. Returns whether it began. */
export function startSkill(f, me, hand, intent, targets, emit, ride) {
  const type = f.build[hand].type, k = SKILLS[type];
  if (f.cool[hand] > 0 || (ride && !k.saddle) || (hand === 'blade' && f.flying)) return false;
  const s = { type, k, t: 0 };
  if (!TRICKS[type].begin(f, s, me, intent, targets, emit, ride)) return false;
  if (f.hand !== hand) { f.hand = hand; emit('swap', { hand }); }
  Object.assign(f, { act: 'skill', t: 0, skill: s, chainFor: 0, steady: false });
  f.cool[hand] = k.cool;
  emit('skill', { type, name: k.name });
  return true;
}

export function stepSkill(f, me, intent, targets, dt, emit, ride) {
  const s = f.skill;
  s.t += dt;
  return TRICKS[s.type].step(f, s, me, intent, targets, dt, emit, ride);
}

/** The axe in the air: out, and back to the hand wherever its owner is by then. */
export function stepFlying(f, me, targets, dt, emit) {
  const a = f.flying, k = SKILLS.axe;
  if (a.home) {
    const dx = me.x - a.x, dz = me.z - a.z, d = Math.hypot(dx, dz), v = k.home * dt * (1 + a.gone * 0.4);
    a.gone += dt;
    if (d < 0.7 + v) { f.flying = null; emit('catch', {}); return; }
    a.x += (dx / d) * v;
    a.z += (dz / d) * v;
    a.dx = dx / d;
    a.dz = dz / d;
  } else {
    const v = Math.min(k.out * dt, a.far - a.gone);
    a.gone += v;
    a.x += a.dx * v;
    a.z += a.dz * v;
    if (a.gone >= a.far - 0.01) { a.home = true; a.gone = 0; a.hit.clear(); }
  }
  for (const o of targets) {
    if (a.hit.has(bodyOf(o)) || Math.hypot(o.x - a.x, o.z - a.z) > k.wide + o.r) continue;
    a.hit.add(bodyOf(o));
    hitBlade(emit, o, me, a.dx, a.dz);
    loadRounds(f, 1, emit);
  }
}

/** What stands in the way of a blow while a trick runs. Returns true when the blow is stopped. */
export function parry(f) {
  const s = f.skill;
  if (f.act !== 'skill' || s.type !== 'greatsword' || s.answer) return false;
  s.answer = s.t;
  return true;
}
