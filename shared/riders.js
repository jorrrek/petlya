// How a man on a horse fights. The horse has weight: it turns in an arc, needs room to get up to speed and carries
// its rider past whoever he has struck at. All of it is decided by the realm, like everything about enemies.
import { ACT, ELITE, FOES } from './foes.js';
import { wrap } from './move.js';
import { Guide } from './nav.js';
import { clamp, collide, ray } from './world.js';

const RAD = Math.PI / 180;
const BRAKE = 11;
const TURN = [3.2, 1.9]; // rad/s at a walk and at a gallop
const TWIST = 2.1; // how far a rider can look away from where the horse goes
const LANE = 1.3; // he rides by with the victim this far from his right knee

const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

export function mount(f) {
  f.way = f.face; // where the horse is going; `face` is where the man looks
  f.v = 0;
  f.ready = false; // has room for a run
}

/** Thrown from the saddle he is a common bandit with the same wounds, and worth what he was. */
export function unhorse(f) {
  f.was = f.kind;
  f.kind = f.k.thrown;
  f.k = FOES[f.kind];
  f.guide = new Guide(0.45);
  f.vx = f.vz = 0;
  f.ring = f.k.orbit[0];
  f.want = null;
  if (f.elite) f.full = f.k.poise * ELITE.poise;
}

/** The horse's answer to "go there this fast". */
export function ride(realm, f, vx, vz, dt) {
  const { k } = f;
  for (const o of f.pack.members) {
    if (o === f || o.act === ACT.dead) continue;
    const dx = f.x - o.x, dz = f.z - o.z, d = Math.hypot(dx, dz), room = k.r + o.k.r + 1.4;
    if (d < room && d > 1e-3) { vx += (dx / d) * (room - d) * 3; vz += (dz / d) * (room - d) * 3; }
  }
  const slow = f.mark?.el === 'rot' ? 0.75 : 1, held = realm.now < f.pinned;
  let goal = held ? 0 : Math.min(k.run, Math.hypot(vx, vz)) * slow;
  if (goal > 0.3) {
    const off = wrap(Math.atan2(vx, vz) - f.way), rate = TURN[0] + (TURN[1] - TURN[0]) * clamp(f.v / k.run, 0, 1);
    f.way = wrap(f.way + clamp(off, -rate * dt, rate * dt));
    if (Math.abs(off) > 1) goal = Math.min(goal, 4.5); // slows down to come round
  }
  f.v += clamp(goal - f.v, -BRAKE * dt, k.accel * dt);
  const x = f.x, z = f.z;
  f.x += Math.sin(f.way) * f.v * dt;
  f.z += Math.cos(f.way) * f.v * dt;
  realm.clear(f);
  // A horse never tramples a man: it swerves by itself.
  for (const p of realm.players.values()) {
    const dx = f.x - p.x, dz = f.z - p.z, d = Math.hypot(dx, dz);
    if (!p.down && d < 1.05 && d > 1e-3) { f.x = p.x + (dx / d) * 1.05; f.z = p.z + (dz / d) * 1.05; }
  }
  collide(f, k.r); // walls have the last word
  f.vx = (f.x - x) / dt;
  f.vz = (f.z - z) / dt;
  f.v = Math.min(f.v, Math.hypot(f.vx, f.vz) + 1); // against a wall there is no gallop
  twist(f);
}

/** The man turns in the saddle, but only so far. */
export function twist(f) { f.face = wrap(f.way + clamp(wrap(f.face - f.way), -TWIST, TWIST)); }

/** Round and round at a trot, never closer than the ring and never standing. */
function circle(realm, f, d, dx, dz, dt) {
  const { k } = f;
  if ((f.turnIn -= dt) < 0) {
    f.turnIn = realm.between(3, 6);
    if (realm.rand() < 0.3) f.side = -f.side;
    f.ring = realm.between(...k.orbit);
  }
  const pull = clamp((d - f.ring) * 0.35, -1.2, 1.6), far = d > f.ring + 7, round = far ? 0 : 1, l = Math.hypot(pull, round) || 1;
  const x = (dx * pull + dz * f.side * round) / l, z = (dz * pull - dx * f.side * round) / l;
  realm.headFor(f, f.x + x * 7, f.z + z * 7, far ? k.run : k.trot, dt);
}

/** The line past the victim: straight on, with him on the right hand. */
function lane(f, p, ahead) {
  const x = p.x + (p.vx ?? 0) * ahead, z = p.z + (p.vz ?? 0) * ahead, h = Math.atan2(x - f.x, z - f.z), s = Math.sin(h), c = Math.cos(h);
  return { x: x + c * LANE + s * 4, z: z - s * LANE + c * 4 };
}

export function skirmish(realm, f, p, dt) {
  const { k } = f, d = dist(f, p), dx = (p.x - f.x) / (d || 1), dz = (p.z - f.z) / (d || 1);
  realm.face(f, p, k.turn, dt);
  if (f.fear > 0) return void realm.move(f, -dx * k.run, -dz * k.run, dt);
  // Speed carries him on: he cannot turn on the spot after a pass.
  if (f.away > 0) return void realm.headFor(f, f.x + Math.sin(f.way) * 6, f.z + Math.cos(f.way) * 6, k.run, dt);

  f.pause -= dt;
  if (!f.striking && f.pause <= 0 && realm.mayStrike(f, p)) { f.striking = true; f.hunt = 0; f.ready = false; }
  if (!f.striking) return circle(realm, f, d, dx, dz, dt);
  if ((f.hunt += dt) > 7) { realm.yield(f); return circle(realm, f, d, dx, dz, dt); }

  if (k.shooter) {
    const [s] = k.strikes, off = Math.abs(wrap(Math.atan2(dx, dz) - f.face)), open = ray(f.x, f.z, dx, dz, d) >= d - 0.6;
    if (open && d > s.near && d < s.far && off < s.cone * RAD && realm.free(p, s)) return realm.launch(f, 0, p);
    return circle(realm, f, d, dx, dz, dt);
  }

  const [pass, slash] = k.strikes, along = Math.sin(f.way), across = Math.cos(f.way);
  // Side by side, as in a chase: no need for a run.
  const right = -((p.x - f.x) * across - (p.z - f.z) * along), front = (p.x - f.x) * along + (p.z - f.z) * across;
  if (right > 0.4 && right < 2.4 && Math.abs(front) < 1.6 && Math.abs(f.v - Math.hypot(p.vx, p.vz)) < 4 && realm.free(p, slash)) return realm.launch(f, 1, p);
  if (!f.ready && d < 9 && Math.hypot(p.vx, p.vz) < 5.5) {
    // Too close for a run: first away, then round.
    return void realm.headFor(f, f.x - dx * 6 + dz * f.side * 3, f.z - dz * 6 - dx * f.side * 3, k.run * 0.8, dt);
  }
  f.ready = true;
  const closing = f.v - (p.vx * along + p.vz * across), left = closing > 0.5 ? (front - pass.ahead) / closing : 9, to = lane(f, p, clamp(left, 0, 1.8)), off = Math.abs(wrap(Math.atan2(to.x - f.x, to.z - f.z) - f.way));
  const due = pass.wind + pass.cut * 0.5;
  if (left < due * 0.7) { realm.yield(f); f.away = 0.8; return void realm.move(f, along * k.run, across * k.run, dt); } // missed his chance, rides by
  if (left <= due && off < pass.cone * RAD && f.v > 5 && realm.free(p, pass)) return realm.launch(f, 0, p);
  realm.headFor(f, to.x, to.z, k.run, dt);
}

export function sabre(realm, f, p, dt) {
  const s = f.strike, { t, wind, k } = f, end = wind + s.cut;
  if (s.shape === 'gun') {
    if (!p) { realm.begin(f, ACT.none); return realm.yield(f); }
    const d = dist(f, p) || 1;
    realm.face(f, p, t < wind - s.lock ? s.turn : s.turnCut, dt);
    circle(realm, f, d, (p.x - f.x) / d, (p.z - f.z) / d, dt);
    while (f.shot < s.shots && t >= wind + f.shot * s.gap) { realm.fire(f, s, p); f.shot++; }
  } else {
    let x = Math.sin(f.way), z = Math.cos(f.way), v = Math.max(f.v, k.trot);
    if (p && t < wind - s.lock) {
      if (s.heavy) { const to = lane(f, p, clamp(wind - t, 0, 1)), l = dist(f, to) || 1; x = (to.x - f.x) / l; z = (to.z - f.z) / l; v = k.run; }
      else { v = clamp(Math.hypot(p.vx, p.vz) + ((p.x - f.x) * x + (p.z - f.z) * z) * 1.5, 2, k.run); }
    }
    realm.move(f, x * v, z * v, dt);
    f.face = f.way; // the blade goes where the horse goes
  }
  if (t < end + s.rest) return;
  realm.begin(f, ACT.none);
  realm.yield(f);
  if (s.shape !== 'gun') f.away = 0.5 + realm.rand() * 0.5;
}
