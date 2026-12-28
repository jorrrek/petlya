// Judges, on the side of whoever is being attacked, whether an enemy's strike or bullet touched him.
import { ACT, ELITE, FOES, strikeTouches } from './foes.js';
import { FOOT } from './move.js';
import { takeBlow } from './fighter.js';

export class Danger {
  constructor() {
    this.settled = new Map(); // foe id -> start of the strike that already hit or was dodged
    this.bullets = [];
  }

  /** Returns what became of the strike when it reached the body, or nothing.
   *  view: { id, kind, x, z, face, act, wind, t, born } as seen on this screen; dt is how far `t` has moved since the last look. */
  strike(view, dt, f, me, tall, emit) {
    if (view.act < ACT.strike) { this.settled.delete(view.id); return; }
    const s = FOES[view.kind].strikes[view.act - ACT.strike], key = `${view.act}:${view.wind}`;
    if (!s || s.shape === 'gun') return;
    if (view.t < view.wind) { this.settled.delete(view.id); return; }
    if (this.settled.get(view.id) === key) return;
    if (!strikeTouches(view.kind, s, view.wind, view.t - dt, view.t, view, me.x, me.z, FOOT.radius, tall)) return;
    this.settled.set(view.id, key);
    const d = Math.hypot(me.x - view.x, me.z - view.z) || 1;
    // A sweep throws you along with the blade, everything else straight away from the attacker.
    return takeBlow(f, me, { dmg: s.dmg * (view.elite ? ELITE.bite : 1), scar: s.scar, push: s.push, dx: (me.x - view.x) / d, dz: (me.z - view.z) / d, foe: view.id, heavy: !!s.heavy }, emit);
  }

  /** b: { f, x, z, dx, dz, v, far, dmg, stop? }; stop() removes its picture once it has hit. */
  shoot(b) { this.bullets.push({ ...b, gone: 0 }); }

  fly(dt, f, me, emit) {
    this.bullets = this.bullets.filter((b) => {
      const from = b.gone;
      b.gone += b.v * dt;
      if (b.gone < 0) return true;
      const along = (me.x - b.x) * b.dx + (me.z - b.z) * b.dz, side = Math.abs((me.x - b.x) * b.dz - (me.z - b.z) * b.dx);
      if (!b.passed && along > from - 0.3 && along <= b.gone + 0.3 && along < b.far) {
        if (side < FOOT.radius + 0.06) {
          const r = takeBlow(f, me, { dmg: b.dmg, scar: 0, push: 0, dx: b.dx, dz: b.dz, foe: b.f, heavy: false, shot: true }, emit);
          if (r !== 'dodged' && r !== 'safe') { b.stop?.(); return false; }
          b.passed = true;
        } else if (side < 1.4) { b.passed = true; emit('whizz', { side, dx: b.dx, dz: b.dz }); }
      }
      return b.gone < b.far;
    });
  }
}
