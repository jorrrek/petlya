import { SNEAK_SPEED } from './stealth.js';
// How bodies move. Pure functions with no drawing, so they can be tested and tuned on their own.
// Angles: 0 looks along +z, growing towards +x, the same as rotation.y in Three.js.
import { clamp, collide, smooth } from './world.js';

export const FOOT = { speed: 5.4, accel: 42, stop: 60, turn: 15, radius: 0.38, roll: { time: 0.44, dist: 4.5, rest: 0.16 } };
export const HORSE = { trot: 6, gallop: 10, spur: 13, accel: 5, brake: 12, coast: 5, radius: 0.85, turnSlow: 3, turnFast: 1.7, reach: 3.4, jump: 0.96, recovery: 0.28 };

export const wrap = (a) => a - Math.PI * 2 * Math.round(a / (Math.PI * 2));
const toward = (v, goal, step) => (v < goal ? Math.min(goal, v + step) : Math.max(goal, v - step));

export const newFoot = (x, z) => ({ x, z, sneaking: false, vx: 0, vz: 0, face: 0, roll: 0, rest: 0, rx: 0, rz: 0, far: 1 });
export const newHorse = (x, z) => ({ x, z, face: 0, v: 0, lean: 0, skid: false, jump: 0, recovery: 0 });

/** Starts a roll towards the stick, or straight ahead if the stick is idle. A tired one is shorter and ends in a stumble. */
export function startRoll(p, ix, iz, tired = false) {
  if (p.roll > 0 || p.rest > 0) return false;
  const m = Math.hypot(ix, iz);
  [p.rx, p.rz] = m > 0.15 ? [ix / m, iz / m] : [Math.sin(p.face), Math.cos(p.face)];
  p.face = Math.atan2(p.rx, p.rz);
  p.roll = FOOT.roll.time;
  p.far = tired ? 0.65 : 1;
  return true;
}

/**
 * walk: share of running speed allowed right now. face: an angle to keep looking at while moving, or null to look
 * where one goes. turn: how quickly the body comes round.
 */
export function stepFoot(p, ix, iz, dt, { walk = 1, face = null, turn = FOOT.turn } = {}) {
  const { roll } = FOOT;
  if (p.roll > 0) {
    // Fast out of the gate and slower at the end, so the escape happens in the first half.
    const done = 1 - p.roll / roll.time, v = ((roll.dist * p.far) / roll.time) * (1.5 - done);
    p.vx = p.rx * v;
    p.vz = p.rz * v;
    p.roll -= dt;
    if (p.roll <= 0) { p.roll = 0; p.rest = p.far < 1 ? 0.38 : roll.rest; }
  } else {
    p.rest = Math.max(0, p.rest - dt);
    if (p.rest > 0 && p.far < 1) walk *= 0.45;
    if (p.sneaking) walk = Math.min(walk, SNEAK_SPEED / FOOT.speed);
    // Keeping one's eyes on somebody costs speed: a little sideways, a lot backwards.
    if (face !== null) walk *= 1 - 0.45 * smooth(0.6, 2.4, Math.abs(wrap(Math.atan2(ix, iz) - face)));
    const len = Math.hypot(ix, iz), m = Math.min(1, len), k = m > 0.12 ? (FOOT.speed * walk * m) / len : 0;
    const tx = ix * k, tz = iz * k, dx = tx - p.vx, dz = tz - p.vz, d = Math.hypot(dx, dz);
    const step = (k ? FOOT.accel : FOOT.stop) * dt;
    if (d <= step || d < 1e-6) { p.vx = tx; p.vz = tz; } else { p.vx += (dx / d) * step; p.vz += (dz / d) * step; }
    const look = face ?? (k ? Math.atan2(ix, iz) : null);
    if (look !== null) p.face = wrap(p.face + wrap(look - p.face) * (1 - Math.exp(-turn * dt)));
  }
  glide(p, dt);
}

/** Carries the body along its current speed. */
export function glide(p, dt) {
  p.x += p.vx * dt;
  p.z += p.vz * dt;
  collide(p, FOOT.radius);
}

export function jumpMount(h) {
  if (h.jump > 0 || h.recovery > 0) return false;
  h.jump = HORSE.jump;
  h.skid = false;
  return true;
}

// Gallop_Jump compresses the legs before takeoff and extends them before landing.
export function mountAir(h) {
  return clamp((HORSE.jump - h.jump - 0.2) / 0.64, 0, 1);
}

/**
 * A horse has weight: it wins speed slowly, turns wide at a gallop, and when asked to
 * turn back it digs in and skids before it comes round.
 */
export function stepHorse(h, ix, iz, spur, dt, sneaking = false) {
  const m = Math.min(1, Math.hypot(ix, iz));
  if (sneaking && m > .12) drive(h, Math.atan2(ix, iz), SNEAK_SPEED * m, 1, dt);
  else if (m > 0.12) drive(h, Math.atan2(ix, iz), spur ? HORSE.spur : m > 0.6 ? HORSE.gallop : HORSE.trot * (m / 0.6), spur ? 1.35 : 1, dt);
  else drive(h, null, 0, 1, dt);
}

/** Runs towards the angle `way` wishing to go at speed `goal`; with no way it coasts to a stop. weighty: the turn itself gathers and dies out, as a living body turns. */
export function drive(h, way, goal, zeal, dt, weighty = false) {
  h.recovery = Math.max(0, h.recovery - dt);
  if (h.jump > 0) {
    h.jump = Math.max(0, h.jump - dt);
    if (!h.jump) h.recovery = HORSE.recovery;
  }
  const air = mountAir(h), flying = air > 0 && air < 1;
  let turned = 0, rate = HORSE.coast;
  if (flying) {
    // Momentum carries the horse through the arc even if the rider releases the stick.
    rate = 0;
    h.skid = false;
  } else if (way !== null) {
    const diff = wrap(way - h.face), sharp = Math.abs(diff);
    h.skid = sharp > (h.skid ? 1.2 : 2.1) && h.v > (h.skid ? 2 : 6);
    goal = h.skid ? 1.5 : goal * (1 - 0.4 * smooth(0.5, 1.9, sharp));
    rate = goal > h.v ? HORSE.accel * zeal : HORSE.brake * (h.skid ? 1 : 0.6);
    const agile = HORSE.turnSlow + (HORSE.turnFast - HORSE.turnSlow) * smooth(2, HORSE.gallop, h.v);
    if (weighty) {
      h.spin = toward(h.spin ?? 0, clamp(diff * 4, -agile, agile), (h.v > 5 ? 7 : 11) * dt);
      turned = Math.abs(h.spin * dt) > sharp ? diff : h.spin * dt;
    } else turned = clamp(diff, -agile * dt, agile * dt);
    h.face = wrap(h.face + turned);
  } else { h.skid = false; h.spin = 0; }
  h.v = toward(h.v, goal, rate * dt);

  const pull = dt > 0 ? clamp((turned / dt) * h.v * 0.02, -0.3, 0.3) : 0;
  h.lean += (pull - h.lean) * (1 - Math.exp(-7 * dt));

  const x = h.x, z = h.z;
  h.x += Math.sin(h.face) * h.v * dt;
  h.z += Math.cos(h.face) * h.v * dt;
  if (collide(h, HORSE.radius, flying && air > 0.1 && air < 0.9) && dt > 0) {
    // Scraping along a wall costs exactly the speed it takes away.
    h.v = Math.min(h.v, Math.hypot(h.x - x, h.z - z) / dt);
  }
}

/**
 * A riderless horse comes to its owner and keeps beside him, stride for stride, so that he can jump on at a run.
 * who: { x, z, vx, vz, face }, guide: a nav.js Guide that finds the way round houses. Returns the distance to him.
 */
export function callHorse(h, who, guide, dt) {
  const v = Math.hypot(who.vx, who.vz), a = v > 1 ? Math.atan2(who.vx, who.vz) : who.face, sin = Math.sin(a), cos = Math.cos(a);
  // Whichever side it is already on.
  const side = (h.x - who.x) * cos - (h.z - who.z) * sin >= 0 ? 1.7 : -1.7;
  const x = who.x + cos * side + sin * v * 0.15, z = who.z - sin * side + cos * v * 0.15, d = Math.hypot(x - h.x, z - h.z);
  if (d < 1.1 && v < 1) drive(h, null, 0, 1, dt);
  else {
    const p = guide.steer(h.x, h.z, x, z, dt), near = d < 3 ? 1 - d / 3 : 0;
    // Close by it looks where the owner runs; far away it looks at the way to him.
    const dx = p.x - h.x + sin * v * near, dz = p.z - h.z + cos * v * near, along = (x - h.x) * sin + (z - h.z) * cos;
    const goal = v > 1 && d < 3 ? Math.max(0, v + along * 2.5) : Math.min(HORSE.gallop, v + d * 1.7);
    drive(h, Math.hypot(dx, dz) > 0.05 ? Math.atan2(dx, dz) : null, goal, 2.2, dt); // without a rider it is quicker off the mark
  }
  return Math.hypot(h.x - who.x, h.z - who.z);
}
