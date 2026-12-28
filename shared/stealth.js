import { clamp, ray } from './world.js';

export const SNEAK_SPEED = 2.05;
export const AMBUSH = 2;
export const SEARCH_TIME = 2.5;

function facing(f, p, d) {
  return ((p.x - f.x) * Math.sin(f.face) + (p.z - f.z) * Math.cos(f.face)) / (d || 1);
}

function visible(f, p, d) {
  return !d || ray(f.x, f.z, (p.x - f.x) / d, (p.z - f.z) / d, d) >= d - .15;
}

// A wary enemy keeps looking for longer, but never sees through a solid wall.
export function senses(f, p, distance, night, tracking) {
  const d = distance, moving = Math.min(1, Math.hypot(p.vx, p.vz) / SNEAK_SPEED);
  const hearing = f.k.r + .5 + moving * (f.kind === 'coyote' ? 3.2 : 1.15);
  if (d < hearing) return d < f.k.r + .6 ? 6 : .88;
  const front = facing(f, p, d);
  if (!tracking && front < -.23) return 0;
  const field = tracking ? 1 : .35 + .65 * clamp(front + .18, 0, 1);
  const range = f.k.sight * (p.beacon ? 2 : 1) * field * (tracking ? 1.1 : .51 + .2 * moving) * (1 - night * .39);
  if (d >= range || !visible(f, p, d)) return 0;
  return (.26 + 1.45 * (1 - d / range)) * (.72 + .28 * moving);
}

// Suspicion belongs to an observer and one particular player, never to the whole party.
export function notices(f, p, d, dt, night) {
  const tracking = f.target === p.id;
  const rate = senses(f, p, d, night, tracking);
  if (tracking) return rate > 0;
  const level = clamp((f.suspicion.get(p.id) ?? 0) + dt * (rate || -.55), 0, 1);
  if (level && level < 1) f.suspicion.set(p.id, level);
  else f.suspicion.delete(p.id);
  p.alert = Math.max(p.alert, level);
  return level === 1;
}

export function canAmbush(f, p, reach) {
  if (!p.sneaking || p.down || p.alert >= 1 || p.searching || f.target !== null || f.mind || f.goHome) return false;
  const d = Math.hypot(f.x - p.x, f.z - p.z);
  return d <= reach + f.k.r + .55 && facing(f, p, d) < -.4 && visible(f, p, d);
}
