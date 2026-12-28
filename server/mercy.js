// Who lies on the ground, who kneels beside him, and whether the team has any lives left to share.
import { MERCY } from '../shared/mercy.js';
import { CURSED_Z, PLACES } from '../shared/world.js';

const gap = (p, q) => Math.hypot(p.s[0] - q.s[0], p.s[1] - q.s[1]);
const stands = (p) => p.s[11] > 0 && !p.fallen;

export class Mercy {
  /** host: { players, send(p, msg), bury(p) } */
  constructor(host) { Object.assign(this, host); }

  pool(p) { return p.team ? p.team.pool ?? MERCY.pool : 0; }
  mates(p) { return [...(p.team ?? [])].filter((q) => q !== p && stands(q) && gap(p, q) < MERCY.near); }
  tellPool(team) { for (const q of team ?? []) this.send(q, { t: 'pool', n: team.pool ?? MERCY.pool }); }

  /** Somebody has no health left. True: he waits for friends. False: he is dead at once. */
  fell(p, now) {
    if (!this.mates(p).length || this.pool(p) <= 0) return false;
    p.fallen = { until: now + MERCY.time * 1000 };
    this.send(p, { t: 'down', left: MERCY.time });
    return true;
  }
  end(p) { p.fallen = null; this.bury(p); }

  hear(p, m, now) {
    if (m.t === 'letgo') { if (p.fallen) this.end(p); return true; }
    if (m.t !== 'raise') return false;
    const q = this.players.get(m.id);
    p.helping = q?.fallen && p.team?.has(q) && stands(p) ? { q, since: now } : null;
    return true;
  }

  tick(now) {
    for (const p of this.players.values()) {
      const h = p.helping;
      if (h) {
        if (!h.q.fallen || !p.team?.has(h.q) || !stands(p) || p.s[8] > 0 || gap(p, h.q) > MERCY.reach + 1 || !this.players.has(h.q.id)) p.helping = null;
        else if (now - h.since >= MERCY.hold * 1000 && now <= h.q.fallen.until && this.pool(p) > 0) {
          p.helping = null;
          p.team.pool = this.pool(p) - 1;
          p.team.grows = now + MERCY.refill * 1000;
          h.q.fallen = null;
          h.q.buried = false;
          h.q.s[11] = 1; // his own word about it is on the way
          this.send(h.q, { t: 'raised', by: p.id });
          this.tellPool(p.team);
        }
      }
      if (p.fallen && (now > p.fallen.until || !this.mates(p).length || this.pool(p) <= 0)) this.end(p);
      const { team } = p;
      if (!team) continue;
      team.pool ??= MERCY.pool;
      if (team.size !== team.told) { team.told = team.size; this.tellPool(team); }
      const home = Math.hypot(p.s[0] - PLACES.town.x, p.s[1] - PLACES.town.z) < 40;
      if (team.pool < MERCY.pool && (home || now > team.grows)) { team.pool = home ? MERCY.pool : team.pool + 1; team.grows = now + MERCY.refill * 1000; this.tellPool(team); }
    }
  }

  /** In the Cursed Lands nobody walks out on his own. */
  bound(p) { return !!p.team && [...p.team].some((q) => q.s[1] < CURSED_Z); }
}
