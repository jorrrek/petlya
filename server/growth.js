// Experience and the thirty knots. Everybody who drew blood, and every teammate near by, gets the whole of it: nobody has to fight for the last blow.
import { CAMPFIRE } from '../shared/yard.js';
import { TREE, WORTH, canTie, honest, levelOf } from '../shared/tree.js';

const NEAR = 70, FIRE = 9;
const gap = (p, o) => Math.hypot(p.s[0] - o.x, p.s[1] - o.z);

export class Growth {
  /** host: { players, send(p, msg), changed(p) when the knots are different } */
  constructor(host) { Object.assign(this, host); }

  arrive(p) {
    p.own.xp = Math.max(0, Number(p.own.xp) || 0);
    p.own.perks = honest(p.own.perks, levelOf(p.own.xp).level);
  }
  tell(p, more) { this.send(p, { t: 'growth', xp: p.own.xp, perks: p.own.perks, ...more }); }

  earn(p, xp) {
    const was = levelOf(p.own.xp).level;
    p.own.xp += xp;
    const { level } = levelOf(p.own.xp);
    this.tell(p, { add: xp, ...(level > was ? { level } : {}) });
  }

  /** Everybody who had a hand in it, with the teammates near by. */
  heirs(f, by) {
    const heirs = new Set();
    for (const id of [...(f.hurtBy ?? []), by?.id]) {
      const p = this.players.get(id);
      if (!p) continue;
      heirs.add(p);
      for (const q of p.team ?? []) if (gap(q, f) < NEAR) heirs.add(q);
    }
    return heirs;
  }
  fallen(f, by) {
    const worth = (WORTH[f.was ?? f.kind] ?? 0) * (f.elite ? 3 : 1);
    if (worth) for (const p of this.heirs(f, by)) this.earn(p, worth);
  }

  hear(p, m) {
    const { own } = p;
    if (m.t === 'tie') {
      const id = String(m.id), points = levelOf(own.xp).level - own.perks.length;
      if (canTie(own.perks, id, points)) {
        own.perks = [...own.perks, id];
        this.changed(p);
        this.tell(p, { tied: TREE[id].name });
      }
      return true;
    }
    if (m.t === 'untie') {
      if (gap(p, CAMPFIRE) > FIRE) this.send(p, { t: 'note', text: 'Узлы развязывают у городского костра.' });
      else if (own.perks.length) { own.perks = []; this.changed(p); this.tell(p, { untied: true }); }
      return true;
    }
    return false;
  }
}
