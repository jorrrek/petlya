// People against people. Only in the Cursed Lands, never inside a team.
import { hitPower } from '../shared/arsenal.js';
import { DUEL } from '../shared/mercy.js';
import { CURSED_Z } from '../shared/world.js';

/** What a hit of p does to q, or null when it must not land. The victim himself decides whether he was rolling. */
export function strike(p, q, hit, dx, dz) {
  if (!q || q === p || p.team?.has(q) || p.s[1] >= CURSED_Z || q.s[1] >= CURSED_Z || p.s[11] <= 0 || q.s[11] <= 0) return null;
  if (Math.hypot(p.s[0] - q.s[0], p.s[1] - q.s[1]) > DUEL.reach[hit.by]) return null;
  if (hit.parry) return null; // that is an answer to beasts and bandits, not a blow of its own
  const power = hitPower(p.build, hit);
  if (!power) return null;
  const dmg = Math.min(DUEL.most, power.dmg * DUEL.k), r = (v) => Math.round(v * 100) / 100;
  return { t: 'struck', by: p.id, dmg: r(dmg), scar: power.heavy ? r(dmg * DUEL.scar) : 0, push: power.heavy ? DUEL.push : 0, el: power.el ?? null, dx: r(dx), dz: r(dz) };
}
