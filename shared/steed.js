// The horse as somebody, not something. The rider commands, the horse carries it out in its own way:
// it keeps its gait when the reins are loose, picks its own way round trunks and walls, jumps what is low, tires, and is afraid.
import { SNEAK_SPEED } from './stealth.js';
import { HORSE, drive, jumpMount } from './move.js';
import { clearWay } from './nav.js';
import { clamp, collide, roadDistance } from './world.js';
import { wrap } from './move.js';

export const GAITS = [0, 2.6, HORSE.trot, HORSE.gallop, HORSE.spur];
const STAND = 0, WALK = 1, TROT = 2, GALLOP = 3, SPUR = 4;
const LOOSE = [0, 5, 7, 6, 0.4]; // seconds with loose reins before the horse drops to the gait below
const URGE = 0.32; // a push shorter than this only sets a trot
const WIND = { spend: 1 / 9, rest: 1 / 14, low: 0.25 }; // of breath, a second
const REAR = { time: 0.95, wait: 8 };
const LOOKS = [0, 0.28, -0.28, 0.6, -0.6, 0.95, -0.95, 1.4, -1.4, 2, -2, 2.6, -2.6]; // where it would rather go, in radians off the wanted way
const EYE = 1 / 15; // it looks round this often

/** What goes on in its head. way: where it is going now; gait: how fast it means to; veer: how far it has turned off the wanted way by itself. */
export const newMind = () => ({ way: null, gait: STAND, held: 0, loose: 9, veer: 0, blocked: Infinity, look: 0, wind: 1, nerve: 0, rear: 0, calm: 0, reined: 0, jig: Math.random() * 9, blown: false, graze: null, rest: 2 });

/** How far the way at angle `a` is open for a horse, tried in steps. */
function open(h, a, far) {
  const s = Math.sin(a), c = Math.cos(a);
  for (const k of [1, 0.6, 0.3]) if (clearWay(h.x, h.z, h.x + s * far * k, h.z + c * far * k, HORSE.radius - 0.12)) return far * k; // a little thinner than it is, or a trunk at its flank would seem to be everywhere
  return 0;
}
/** Is there something ahead that can be cleared in a jump, with room to land? */
function hurdle(h, reach) {
  const s = Math.sin(h.face), c = Math.cos(h.face), at = { x: h.x + s * reach, z: h.z + c * reach };
  const p = { ...at }, q = { x: h.x + s * (reach + 6.5), z: h.z + c * (reach + 6.5) };
  return collide(p, HORSE.radius) && !collide({ ...at }, HORSE.radius, true) && !collide(q, HORSE.radius);
}

/** Its own judgement: the open way closest to the wanted one. Remembers which side it has chosen, so it does not waver. */
function judge(h, m, way) {
  const far = 3 + h.v * 0.62;
  let best = 0, worth = -Infinity;
  for (const off of LOOKS) {
    const clear = open(h, way + off, far), value = clear - Math.min(1.6, Math.abs(off)) * far * 0.42 + (Math.sign(off) === Math.sign(m.veer) && m.veer ? far * 0.12 : 0);
    if (value > worth) { worth = value; best = off; m.blocked = clear < far ? clear : Infinity; }
    if (!off && clear >= far) break; // the way asked for is free: no need to be clever
  }
  return best;
}

/** What frightens it now: { nerve: how much a second, x, z: the way out }. threats: [{ x, z, k }], k is about how big it is. */
function dread(h, threats) {
  let nerve = 0, x = 0, z = 0;
  for (const t of threats) {
    const dx = h.x - t.x, dz = h.z - t.z, d = Math.hypot(dx, dz) || 1, near = Math.max(0, 1 - d / (7 + t.k * 3)) * t.k;
    nerve += near;
    x += (dx / d) * near;
    z += (dz / d) * near;
  }
  return { nerve, x, z };
}

/**
 * One step under a rider. cmd: { x, z, spur } is the command, not the motion: a push sets the way and rouses the horse,
 * a longer one brings it to a gallop, a pull against its run reins it in, and loose reins leave the rest to the horse.
 * sense: { threats, brave } what it sees around and how steady it is, 1 as usual. say(what) tells of 'rear', 'jump', 'blown'.
 */
export function rideSteed(h, m, cmd, sense, dt, say = () => {}) {
  const push = Math.min(1, Math.hypot(cmd.x, cmd.z)), asked = push > 0.15, want = asked ? Math.atan2(cmd.x, cmd.z) : null;
  m.jig += dt;
  m.calm = Math.max(0, m.calm - dt);
  const fear = dread(h, sense.threats ?? []), brave = sense.brave ?? 1;
  m.nerve = clamp(m.nerve + (fear.nerve * 0.55 / brave - 0.22) * dt, 0, 1);

  // Up on its hind legs: nothing else happens until it comes down.
  if (m.rear > 0) {
    m.rear = Math.max(0, m.rear - dt);
    drive(h, null, 0, 3, dt);
    return;
  }

  // ----- the command -----
  if (asked) {
    const against = Math.abs(wrap(want - h.face)) > 2.2 && h.v > 2.4;
    m.loose = 0;
    m.held += dt;
    // Reined in: it digs in and stops. Only a pull that goes on after that turns it round.
    if (against) { m.gait = STAND; m.held = 0; m.reined = 0.3; } else if (m.reined > 0 && h.v < 2.5) { m.gait = STAND; if (h.v < 1.6) m.reined -= dt; } else {
      const most = cmd.spur && !m.blown ? SPUR : push < 0.55 || m.held < URGE ? TROT : GALLOP;
      m.gait = push < 0.55 ? TROT : Math.max(m.gait === SPUR && !cmd.spur ? GALLOP : m.gait, most);
    }
    m.way = want;
  } else {
    m.held = m.reined = 0;
    if ((m.loose += dt) > LOOSE[m.gait] && m.gait > STAND) { m.gait--; m.loose = 0; }
    if (m.gait === STAND) m.way = null;
    else m.way ??= h.face;
  }

  // ----- breath -----
  m.wind = clamp(m.wind + (m.gait === SPUR && h.v > HORSE.gallop ? -WIND.spend : WIND.rest * (m.gait === GALLOP ? 0.6 : 1)) * dt, 0, 1);
  if (m.wind <= 0 && !m.blown) { m.blown = true; say('blown'); }
  if (m.blown) { if (m.wind > WIND.low) m.blown = false; else m.gait = Math.min(m.gait, GALLOP); }

  // ----- its own mind -----
  let way = m.way, goal = GAITS[m.gait] * (m.gait === TROT && asked ? clamp(push / 0.55, 0.45, 1) : 1);
  if (m.nerve > 0.45 && fear.nerve > 0.15) {
    const out = Math.atan2(fear.x, fear.z);
    // Left alone with what it fears, it bolts. Told where to go, it goes, but leans away.
    if (!asked) { way = m.way = out; m.gait = Math.max(m.gait, GALLOP); m.loose = 0; goal = GAITS[m.gait]; } else way = want + clamp(wrap(out - want), -1, 1) * 0.45 * m.nerve;
    // Driven at something terrible at close quarters it may refuse.
    if (asked && m.nerve > 0.92 && !m.calm && h.v < 9 && h.jump <= 0 && Math.abs(wrap(out - want)) > 2) {
      m.rear = REAR.time;
      m.calm = REAR.wait;
      m.nerve = 0.35;
      m.gait = STAND;
      say('rear');
      return drive(h, null, 0, 3, dt);
    }
  }
  if (way !== null && h.v > 0.5) {
    // No living thing runs along a ruler, and with loose reins it would rather keep to a road.
    way += Math.sin(m.jig * 0.9) * 0.035 + Math.sin(m.jig * 2.3 + 1) * 0.02;
    if (!asked && h.v > 1) {
      const s = Math.sin(h.face), c = Math.cos(h.face), at = (side) => roadDistance(h.x + s * 6 + c * side * 4, h.z + c * 6 - s * side * 4), left = at(1), right = at(-1);
      if (Math.min(left, right) < 14) m.way = wrap(m.way + clamp((right - left) * 0.12, -0.5, 0.5) * dt);
    }
  }
  if (way !== null && !h.skid && h.jump <= 0) {
    if ((m.look -= dt) <= 0) { m.look = EYE; m.veer = judge(h, m, way); }
    if (h.v > 7 && hurdle(h, 1.2 + h.v * 0.17) && jumpMount(h)) say('jump');
    // It will not run into a wall: when there is no way at all it gathers itself and stops short.
    if (m.blocked < Infinity) goal = Math.min(goal, Math.max(1.2, m.blocked * 2.1));
    way += m.veer;
  }
  if (cmd.sneaking) goal = asked ? Math.min(goal, SNEAK_SPEED) : 0;
  drive(h, way, goal, m.gait === SPUR ? 1.35 : 1, dt, true);
}

/** Without a rider and without a call: it grazes, wanders about where it was left, and keeps away from what it fears. home: where to stay near. */
export function idleSteed(h, m, home, sense, dt) {
  const fear = dread(h, sense.threats ?? []);
  m.nerve = clamp(m.nerve + (fear.nerve * 0.8 - 0.15) * dt, 0, 1);
  m.gait = STAND;
  m.rear = 0;
  m.wind = Math.min(1, m.wind + WIND.rest * dt);
  if (m.nerve > 0.3 && fear.nerve > 0.05) {
    const out = Math.atan2(fear.x, fear.z);
    if ((m.look -= dt) <= 0) { m.look = EYE; m.veer = judge(h, m, out); }
    m.graze = null;
    return drive(h, out + m.veer, 11, 1.2, dt, true);
  }
  const off = Math.hypot(home.x - h.x, home.z - h.z);
  if (off > 16) m.graze = { x: home.x + Math.sin(m.jig) * 5, z: home.z + Math.cos(m.jig) * 5 };
  else if ((m.rest -= dt) < 0) {
    m.rest = 5 + 9 * Math.random();
    m.graze = Math.random() < 0.6 ? { x: h.x + (Math.random() - 0.5) * 12, z: h.z + (Math.random() - 0.5) * 12 } : null;
  }
  m.jig += dt;
  const goal = m.graze, d = goal ? Math.hypot(goal.x - h.x, goal.z - h.z) : 0;
  if (!goal || d < 1.5) { m.graze = null; return drive(h, null, 0, 1, dt); }
  const way = Math.atan2(goal.x - h.x, goal.z - h.z);
  if ((m.look -= dt) <= 0) { m.look = EYE; m.veer = judge(h, m, way); }
  if (!m.blocked) m.graze = null;
  drive(h, way + m.veer, off > 26 ? HORSE.gallop * 0.8 : off > 16 ? HORSE.trot : 1.7, 1, dt, true);
}
