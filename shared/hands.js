// What hands know: whom the weapon means, what stands in the line of fire, how rounds get into the drum.
import { GUNS } from './arsenal.js';
import { wrap } from './move.js';
import { ray } from './world.js';

const RAD = Math.PI / 180;

export const angleTo = (me, o) => Math.atan2(o.x - me.x, o.z - me.z);

/** The Hangman is several things to strike at; one blow still counts once. */
export const bodyOf = (o) => o.of ?? o.id;
/** What this hand can reach at all: some parts are only for blades, some only for bullets. */
export const within = (targets, hand) => (targets.some((o) => o.only) ? targets.filter((o) => !o.only || o.only === hand) : targets);

/** The blade goes where the stick or the cursor points; without either it takes the nearest one in front. */
export function bladeTarget(f, me, intent, targets, far) {
  const aim = intent.aim ?? (Math.hypot(intent.x, intent.z) > 0.25 ? intent : null);
  const face = aim ? Math.atan2(aim.x, aim.z) : me.face, cone = (aim ? 80 : 135) * RAD;
  let best = null, least = Infinity;
  for (const o of targets) {
    const gap = Math.hypot(o.x - me.x, o.z - me.z) - o.r, off = Math.abs(wrap(angleTo(me, o) - face));
    if (gap > far || (off > cone && !(gap < 0.7 && !aim))) continue;
    const score = gap + off * (aim ? 2.6 : 1.1) - (o.id === f.target ? 0.5 : 0);
    if (score < least) { least = score; best = o; }
  }
  return { best, face };
}

/** The gun looks for the nearest one in the clear, wherever one is running. Aiming by hand always wins. */
export function gunTarget(f, me, intent, targets, far) {
  let best = null, least = Infinity;
  if (intent.aim) {
    const face = Math.atan2(intent.aim.x, intent.aim.z);
    if (intent.precise) return { best: null, face };
    for (const o of targets) {
      const d = Math.hypot(o.x - me.x, o.z - me.z), off = Math.abs(wrap(angleTo(me, o) - face));
      // A little magnetism: wide up close, narrow far away.
      if (d - o.r > far || off > (intent.loose ? 13 : 6) * RAD + Math.atan2(o.r, d)) continue;
      if (off * d + d * 0.08 < least) { least = off * d + d * 0.08; best = o; }
    }
    return { best, face: best ? angleTo(me, best) : face };
  }
  for (const o of targets) {
    const d = Math.hypot(o.x - me.x, o.z - me.z), a = angleTo(me, o);
    if (d - o.r > far) continue;
    const hidden = ray(me.x, me.z, Math.sin(a), Math.cos(a), d) < d - o.r - 0.1;
    const score = d + (hidden ? 30 : 0) + Math.abs(wrap(a - me.face)) * 0.6 - (o.id === f.target ? 2.5 : 0);
    if (score < least) { least = score; best = o; }
  }
  return { best, face: best ? angleTo(me, best) : me.face };
}

/** Everybody a shot at that angle touches, nearest first. cone: degrees of scatter, for buckshot. */
export function lineOfFire(me, targets, face, { range, pierce = false, cone = 0 }) {
  const dx = Math.sin(face), dz = Math.cos(face), clear = ray(me.x, me.z, dx, dz, range), line = [];
  for (const o of targets) {
    const ox = o.x - me.x, oz = o.z - me.z, along = ox * dx + oz * dz, side = Math.abs(ox * dz - oz * dx), d = Math.hypot(ox, oz);
    if (cone) {
      if (d - o.r > range || Math.abs(wrap(Math.atan2(ox, oz) - face)) > (cone * RAD) / 2 + Math.asin(Math.min(1, o.r / Math.max(d, o.r)))) continue;
      const u = d || 1;
      if (ray(me.x, me.z, ox / u, oz / u, d) < d - o.r - 0.1) continue;
      line.push({ o, d, dx: ox / u, dz: oz / u });
    } else if (along > 0 && side < o.r + 0.12 && along - o.r < clear) line.push({ o, d: along, dx, dz });
  }
  line.sort((p, q) => p.d - q.d);
  const struck = cone || pierce ? line : line.slice(0, 1);
  return { struck, clear, end: struck.length && !pierce ? Math.max(0.5, struck[0].d - struck[0].o.r * 0.5) : clear };
}

/** A round finds its way in by itself: cold, and only while there is room. */
export function slipIn(f, n, emit) {
  const k = Math.min(n, f.traits.drum - f.drum.length);
  for (let i = 0; i < k; i++) f.drum.push('cold');
  if (k > 0) emit('load', { n: k, hot: false });
}
/** Hot rounds go first. When there is no room they take the place of cold ones, so a landed blade is never wasted. */
export function heat(f, n, emit) {
  let k = 0;
  for (; k < n; k++) {
    if (f.drum.length >= f.traits.drum) {
      const cold = f.drum.lastIndexOf('cold');
      if (cold < 0) break;
      f.drum.splice(cold, 1);
    }
    f.drum.unshift('hot');
  }
  if (k > 0) emit('load', { n: k, hot: true });
}
/** n: worth of landed cuts. A musket ball takes four of them, a pistol round half of one. */
export function loadRounds(f, n, emit) {
  f.part += n / GUNS[f.build.gun.type].feed;
  const k = Math.floor(f.part + 1e-6);
  f.part = f.drum.includes('cold') || f.drum.length + k < f.traits.drum ? f.part - k : 0;
  heat(f, k, emit);
}
