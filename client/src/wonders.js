// What the rules of the weapons look like: bursts, nooses, the raven, fires on the ground. Mine and everybody else's.
import { RULES } from '../../shared/charms.js';

/** game: { fx, auras, audio, height, ear, foes, shake, net } */
export function createWonders({ fx, auras, audio, height, ear, foes, shake, net }) {
  const ravens = new Set();
  let mine = null;
  const over = (id) => { const f = foes.get(id); return f && [f.x, height(f.x, f.z) + f.k.h, f.z]; };

  const LOOKS = {
    bones: (e) => { fx.burst('collapse', e); shake(e.x, e.z, 0.35); audio.reaction('collapse', ear(e.x, e.z)); },
    blast: (e) => { fx.burst('explosion', e); shake(e.x, e.z, 0.3); audio.reaction('explosion', ear(e.x, e.z)); },
    powder: (e) => { fx.burst(e.el === 'rot' ? 'wither' : e.el === 'storm' ? 'spread' : 'explosion', { ...e, r: 1 }); shake(e.x, e.z, 0.2); audio.reaction('explosion', ear(e.x, e.z)); },
    hook: (e) => { auras.noose(e); audio.chain(ear(e.x, e.z)); },
    noose: (e) => { auras.noose(e); audio.rope(ear(e.x, e.z)); },
    echo: (e) => { auras.echo({ x: e.x, y: e.y, z: e.z, dx: e.dx, dz: e.dz, size: 1.6, element: e.el ?? 'plain' }); audio.swing({ type: 'sabre', heavy: 0.3, ...ear(e.x, e.z) }); },
    bounce: (e) => { fx.tracer({ x: e.x, y: e.y, z: e.z, tx: e.tx, ty: height(e.tx, e.tz) + 1.1, tz: e.tz, width: 0.9, element: e.el ?? 'plain' }); audio.ricochet(ear(e.x, e.z)); },
  };

  return {
    charm(e, own) {
      LOOKS[e.id]?.({ ...e, y: height(e.x, e.z) + 1.1, r: e.r ?? RULES[e.id]?.blast?.radius ?? 1 });
      if (own) net.deed('charm', e.id, e.x, e.z, e.r ?? 0, e.el ?? '', e.tx ?? e.dx ?? 0, e.tz ?? e.dz ?? 0);
    },
    field({ x, z, r, left, el }) { auras.field({ x, z, r, time: left, element: el }); },
    /** who: the owner's place. goal: id of the enemy, or null when the bird has had enough. */
    raven(who, goal, own = true) {
      if (!goal) { if (own && mine) { mine.bird.leave(); ravens.delete(mine); mine = null; } return; }
      if (own && mine) { mine.goal = goal; return; }
      const r = { bird: auras.raven({ x: who.x, z: who.z, element: null }), goal, left: own ? Infinity : 4.5 };
      ravens.add(r);
      if (own) mine = r;
      audio.crow(ear(who.x, who.z));
    },
    peck(goal) {
      const at = over(goal);
      if (!mine || !at) return;
      mine.goal = goal;
      mine.bird.peck(...at);
      audio.crow({ near: 0.35 });
    },
    update(dt) {
      for (const r of ravens) {
        const at = over(r.goal);
        if (at) r.bird.goal(at[0], at[1] + 1.4, at[2]);
        if ((r.left -= dt) <= 0) { r.bird.leave(); ravens.delete(r); }
      }
    },
  };
}
