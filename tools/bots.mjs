// Hundreds of fights without a picture. Three bots of different skill play the real rules:
//   node tools/bots.mjs [fight] [runs]
// Tells how often they win, how long it takes, what hurts them, and where a fight is unfair or dull.
import { BLADES, GUNS, QUICK, SWAP } from '../shared/arsenal.js';
import { makeItem, rusty } from '../shared/forge.js';
import { canShoot, killed, pace } from '../shared/charms.js';
import { Danger } from '../shared/danger.js';
import { hangUp, letDown, newFighter, stepFighter } from '../shared/fighter.js';
import { ACT, FOES, strikeTouches } from '../shared/foes.js';
import { partHit, targetsOf } from '../shared/hangman.js';
import { within } from '../shared/hands.js';
import { FOOT, newFoot, wrap } from '../shared/move.js';
import { Realm } from '../shared/realm.js';
import { ray, rng } from '../shared/world.js';

/** react: seconds to notice; miss: how often a strike is not noticed at all; greed: how often it goes on hitting in spite of danger; early: error in timing the roll; dither: how often it loses half a second thinking. */
export const SKILLS = {
  novice: { react: 0.45, miss: 0.3, greed: 0.65, early: 0.16, smart: 0, fill: 3, dither: 0.4 },
  normal: { react: 0.3, miss: 0.12, greed: 0.3, early: 0.08, smart: 0.6, fill: 4, dither: 0.2 },
  master: { react: 0.22, miss: 0.02, greed: 0.05, early: 0.035, smart: 1, fill: 5, dither: 0.06 },
};
export const FIGHTS = {
  coyotes: [['coyote', 4]], gunmen: [['gunman', 1], ['cutter', 2]], posse: [['gunman', 2], ['cutter', 2]], dead: [['dead', 5]], brute: [['brute', 1]], hangman: [['hangman', 1]],
};
// Pack trials use ordinary bodies. The boss needs the parts and rope simulation in fight().
export const packs = Object.keys(FIGHTS).filter(name => name !== 'hangman');

export function alarm(ride, f, alive) {
  const fear = { coyote: .7, gunman: .4, cutter: .6, dead: 1, brute: 1.7 };
  const threats = alive.filter(v => Math.hypot(v.x-ride.x,v.z-ride.z)<18)
    .map(v => ({ x:v.x, z:v.z, k:fear[v.kind]*(v.act >= ACT.strike ? 1.6 : 1) }));
  return { threats, brave:f.traits.curses.has('shy') ? .45 : 1 };
}
const SPOT = { x: 125, z: -85 }; // the flat hill: open ground
const HZ = 60, TICK = 3;

export function fight({ foes, skill, build = rusty(), mode = 'both', seed = 1, limit = 240, mates = 1 }) {
  const r = rng(seed), q = SKILLS[skill], events = [], realm = new Realm({ rand: r, say: (m) => events.push(m) });
  const heroes = Array.from({ length: mates }, (_, i) => {
    const me = newFoot(SPOT.x + i * 3, SPOT.z), f = newFighter(structuredClone(build));
    return { id: i + 1, mode, me, f, danger: new Danger(), plan: new Map(), hold: 0, strafe: 1, think: 0, lost: 0 };
  });
  const pack = { members: [] };
  foes.forEach(([kind, n], g) => { for (let i = 0; i < n; i++) { const a = g * 2 + i * 0.9 + r(), s = realm.spawn(kind, SPOT.x + Math.sin(a) * 12, SPOT.z + Math.cos(a) * 12, pack); s.hidden = false; } });
  for (const h of heroes) realm.players.set(h.id, { id: h.id, x: h.me.x, z: h.me.z, vx: 0, vz: 0, build: h.f.build, down: false });
  const stats = { hits: 0, heavy: 0, hurtBy: {}, seen: {}, rolls: 0, sharp: 0, shots: 0, dealt: 0, broke: 0, reactions: 0, busy: 0, pressure: 0, dmgBlade: 0, dmgGun: 0, begun: 0, cutShort: 0, landed: 0, dodged: 0, story: [] };
  let old = new Map(), t = 0;
  const shot = () => new Map([...realm.foes.values()].map((f) => [f.id, { id: f.id, kind: f.kind, x: f.x, z: f.z, face: f.face, act: f.act, wind: f.wind, t: f.t, r: f.k.r, hidden: f.hidden, hp: f.hp, max: f.max, mark: f.mark, broken: f.mind?.broken, mirror: !!f.mind?.broken.arm }]));
  let now = shot();
  for (let i = 0; t < limit; i++, t += 1 / HZ) {
    const deaths = [];
    if (i % TICK === 0) {
      old = now;
      realm.step(TICK / HZ);
      now = shot();
      for (const [id, b] of now) { const a = old.get(id); if (a && a.act >= ACT.strike && a.t < a.wind && b.act < ACT.strike) stats.cutShort++; }
      for (const m of events.splice(0)) {
        if (m.t === 'dead') deaths.push(m);
        if (m.t === 'foe' && (m.e === 'light' || m.e === 'heavy')) stats.begun++;
        if (m.t === 'bullet') heroes.forEach((h) => h.danger.shoot({ ...m, gone: -m.v * 0.05 }));
        if (m.t === 'boss') { stats.story.push(`${t.toFixed(0)}s ${m.e}${m.part ? ' ' + m.part : ''} ${m.phase}`); }
        if (m.t === 'rope') {
          stats[`rope_${m.e}`] = (stats[`rope_${m.e}`] ?? 0) + 1;
          if (m.e === 'throw') for (const h of heroes) h.snare = { x: m.x, z: m.z, r: m.r, left: m.time, seen: r() > q.miss };
          if (m.e === 'cut' || m.e === 'free') for (const h of heroes) if (h.id === m.p) letDown(h.f, () => {}, 'friend');
        }
        if (m.t === 'hurt') { if (m.broke) stats.broke++; if (m.r) stats.reactions++; if (m.heal) { const h = heroes.find((o) => o.id === m.by); if (h) h.f.hp = Math.min(100 - h.f.scar, h.f.hp + m.heal); } }
      }
    }
    // What is on the screen: between the two latest snapshots.
    const k = ((i % TICK) + 1) / TICK, views = [];
    for (const [id, b] of now) {
      const a = old.get(id) ?? b, same = a.act === b.act && b.t >= a.t;
      views.push({ ...b, x: a.x + (b.x - a.x) * k, z: a.z + (b.z - a.z) * k, face: a.face + wrap(b.face - a.face) * k, t: same ? a.t + (b.t - a.t) * k : b.t - (1 - k) * (TICK / HZ) });
    }
    const alive = views.filter((v) => v.act !== ACT.dead);
    if (!alive.length) return { won: true, t, stats, heroes };
    if (alive.some((v) => v.act >= ACT.strike)) stats.pressure += 1 / HZ;
    const aims = alive.flatMap((v) => (v.kind === 'hangman' ? targetsOf(v) : [v])), big = [...realm.foes.values()].find((f) => f.mind);
    for (const h of heroes) {
      if (h.f.act === 'down') continue;
      const emit = (type, e) => {
        if (type === 'hit') { const id = parseInt(e.foe.id, 10), foe = realm.foes.get(id), was = foe?.hp ?? 0; realm.hit(realm.players.get(h.id), id, e.hit, e.dx, e.dz, e.foe.part ? partHit(e.foe, e.hit, e.dx, e.dz, foe?.mind?.broken) : null); const d = was - Math.max(0, foe?.hp ?? 0); stats.dealt += d; stats[e.hit.by === 'gun' ? 'dmgGun' : 'dmgBlade'] += d; stats.hits++; }
        if (type === 'hurt') { const v = now.get(e.foe), key = v ? `${v.kind}:${FOES[v.kind].strikes[v.act - ACT.strike]?.move ?? 'gun'}` : '?'; stats.hurtBy[key] = (stats.hurtBy[key] ?? 0) + 1; if (e.heavy) stats.heavy++; }
        if (type === 'loose' && e.how !== 'friend' && big?.mind.hung === h.id) { stats[e.how] = (stats[e.how] ?? 0) + 1; big.mind.free(e.how === 'shot'); }
        if (type === 'roll') stats.rolls++;
        if (type === 'sharp') stats.sharp++;
        if (type === 'shot') stats.shots++;
      };
      for (const m of deaths) if (m.by === h.id) {
        const o = realm.foes.get(m.f);
        killed(h.f, h.me, { x: o.x, z: o.z, hand: m.h, heavy: m.v }, aims, emit);
      }
      const intent = decide(h, alive, q, r, t, within(aims, h.f.hand));
      if (h.f.act === 'hung') { intent.roll = false; intent.attack = mode !== 'blade' && h.f.t > q.react && i % 12 === 0; if (h.f.t > 1 && big?.mind.hung !== h.id) letDown(h.f, emit, 'friend'); }
      stepFighter(h.f, h.me, intent, aims, 1 / HZ, emit);
      if (h.snare && (h.snare.left -= 1 / HZ) <= 0) {
        const { x, z, r: wide } = h.snare;
        h.snare = null;
        if (h.f.safe <= 0 && h.me.roll <= 0 && Math.hypot(h.me.x - x, h.me.z - z) < wide + FOOT.radius && big?.mind.caught(realm.players.get(h.id))) hangUp(h.f, emit);
      }
      if (h.f.act && h.f.act !== 'swap') stats.busy += 1 / HZ;
      for (const v of views) { const e = h.danger.strike(v, 1 / HZ, h.f, h.me, 1.75, emit); if (e === 'hurt' || e === 'down') stats.landed++; if (e === 'dodged') stats.dodged++; }
      h.danger.fly(1 / HZ, h.f, h.me, emit);
      Object.assign(realm.players.get(h.id), { x: h.me.x, z: h.me.z, vx: h.me.vx, vz: h.me.vz, face: h.me.face, down: h.f.act === 'down' });
    }
    if (heroes.every((h) => h.f.act === 'down')) return { won: false, t, stats, heroes, left: alive.reduce((s, v) => s + realm.foes.get(v.id).hp / realm.foes.get(v.id).max, 0) / foes.reduce((s, [, n]) => s + n, 0) };
  }
  return { won: false, t, stats, heroes, left: 1, stuck: true };
}

/** Seconds until the weapon of the big one reaches this place, or null if it passes by. */
function arrives(v, s, me) {
  const step = s.cut / 14;
  for (let t = Math.max(v.wind, v.t); t < v.wind + s.cut; t += step) if (strikeTouches(v.kind, s, v.wind, t, t + step, v, me.x, me.z, FOOT.radius + 0.25)) return t - v.t;
  return null;
}

/** The bot's head: it sees strikes only after its reaction time and makes its own kind of mistakes. */
export function decide(h, foes, q, r, t, aims = foes) {
  const { me, f } = h, intent = { x: 0, z: 0, attack: false, held: false, roll: false, swap: false, heal: false, aim: null };
  let target = null, best = Infinity, threat = null;
  for (const v of aims) {
    const d = Math.hypot(v.x - me.x, v.z - me.z), worth = d - (v.part === 'head' || v.part === 'rope' ? 4 * q.smart : 0) - (v.id === f.target ? 1 : 0) - (v.kind === 'gunman' ? 3 * q.smart : 0);
    if (worth < best) { best = worth; target = v; }
  }
  for (const v of foes) {
    const d = Math.hypot(v.x - me.x, v.z - me.z);
    if (v.act < ACT.strike) { h.plan.delete(v.id); continue; }
    const s = FOES[v.kind].strikes[v.act - ACT.strike], began = t - v.t, old = h.plan.get(v.id);
    if (!old || Math.abs(old.began - began) > 0.12) h.plan.set(v.id, { began, blind: r() < q.miss, greedy: r() < q.greed, slip: (r() - 0.35) * 2 * q.early, done: false });
    const plan = h.plan.get(v.id);
    if (plan.blind || plan.done || v.t < q.react || s.shape === 'gun' || s.shape === 'noose' || v.t > v.wind + s.cut) continue;
    // Is it going to reach me at all?
    const run = s.go[1] * s.cut + s.go[0] * Math.max(0, v.wind - v.t);
    if (d > (s.far ?? 4) + 0.8 + run * 0.3) continue;
    const left = v.kind === 'hangman' ? arrives(v, s, me) : v.wind - v.t;
    if (left === null) continue;
    if (!threat || left < threat.left) threat = { v, s, plan, left, d };
  }
  const d = target ? Math.hypot(target.x - me.x, target.z - me.z) || 0.001 : 99, to = target ? { x: (target.x - me.x) / d, z: (target.z - me.z) / d } : { x: 0, z: 1 };
  if ((h.think -= 1 / HZ) < 0) { h.think = 0.7 + r() * 1.3; h.strafe = r() < 0.5 ? 1 : -1; }

  // Out from under the noose, late enough that he cannot follow.
  if (h.snare?.seen && h.snare.left < 0.14 + q.early && f.act !== 'hung' && Math.hypot(me.x - h.snare.x, me.z - h.snare.z) < 2) { h.snare.seen = false; return Object.assign(intent, { x: -to.z * h.strafe, z: to.x * h.strafe, roll: true }); }
  if (threat) {
    const { v, s, plan, left } = threat;
    // Roll so that the blow meets the first instant of the roll.
    if (left < 0.1 + plan.slip && !(plan.greedy && f.act === 'swing')) {
      let pick = { x: -to.x, z: -to.z };
      if (r() < q.smart) {
        // Look for a direction that really gets out of the way of the cut.
        let least = Infinity;
        for (let a = 0; a < 8; a++) {
          const dx = Math.sin(a * Math.PI / 4), dz = Math.cos(a * Math.PI / 4);
          let bad = 0;
          for (let u = 0; u <= 6; u++) {
            const at = v.wind + (s.cut * u) / 6, go = Math.min(4.5, 9 * Math.max(0, left + (s.cut * u) / 6));
            const foe = { x: v.x + Math.sin(v.face) * s.go[1] * (s.cut * u) / 6, z: v.z + Math.cos(v.face) * s.go[1] * (s.cut * u) / 6, face: v.face };
            if (strikeTouches(v.kind, s, v.wind, at - 0.02, at, foe, me.x + dx * go, me.z + dz * go, FOOT.radius)) bad++;
          }
          bad += r() * 0.5 - (dx * to.x + dz * to.z) * 0.2;
          if (bad < least) { least = bad; pick = { x: dx, z: dz }; }
        }
      }
      Object.assign(intent, pick, { roll: true });
      plan.done = true;
      return intent;
    }
    if (!plan.greedy && left < 0.35 && f.act !== 'swing') { intent.x = -to.z * h.strafe; intent.z = to.x * h.strafe; return intent; }
  }
  // A bullet about to arrive is worth a roll across its path, for those who are quick enough.
  if (q.smart && f.breath >= 1 && me.roll <= 0 && f.act !== 'heal') for (const b of h.danger.bullets) {
    const along = (me.x - b.x) * b.dx + (me.z - b.z) * b.dz - b.gone, side = Math.abs((me.x + me.vx * along / b.v - b.x) * b.dz - (me.z + me.vz * along / b.v - b.z) * b.dx);
    if (b.seen === undefined) b.seen = r() < q.smart * 0.5;
    if (b.seen && along > 0 && along < b.v * 0.12 && side < 0.45) { b.seen = false; intent.x = -b.dz * h.strafe; intent.z = b.dx * h.strafe; intent.roll = true; return intent; }
  }
  // Losing the thread for a moment, as people do.
  if (h.lost > 0) { h.lost -= 1 / HZ; intent.x = -to.x * 0.4 - to.z * h.strafe * 0.6; intent.z = -to.z * 0.4 + to.x * h.strafe * 0.6; intent.held = false; return intent; }
  if (!f.act && f.chainFor <= 0 && r() < q.dither / HZ * 2.5) h.lost = 0.3 + r() * 0.5;
  // Bullets: run across the line of fire.
  const shooter = foes.find((v) => v.kind === 'gunman' && v.act >= ACT.strike && v.t > q.react);

  const w = BLADES[f.build.blade.type], g = GUNS[f.build.gun.type], calm = !foes.some((v) => v.act >= ACT.strike && Math.hypot(v.x - me.x, v.z - me.z) < 6);
  if (f.hp < 45 && f.heals > 0 && f.hp < 100 - f.scar - 15 && (calm || q.greed > 0.5) && d > 3) { intent.heal = true; return intent; }
  if (f.act === 'heal') { intent.x = -to.x; intent.z = -to.z; return intent; }

  if (f.hand === 'gun') {
    const dry = !canShoot(f), loading = f.act === 'reload';
    const clear = foes.every(v => Math.hypot(v.x-me.x, v.z-me.z) - v.r > 4.3);
    const sheltered = (x,z) => foes.every(v => {
      if (v.kind !== 'gunman') return true;
      const dx = v.x-x, dz = v.z-z, dist = Math.hypot(dx,dz) || 1;
      return ray(x,z,dx/dist,dz/dist,dist) < dist-v.r;
    });
    const snap = loading && !f.tried && q.smart > 0 && f.t * pace(f,'gun') / g.reload >= QUICK[0] + q.early;
    // Step behind nearby cover before reloading. On open ground use a lull.
    if ((dry || loading) && clear && foes.some(v => v.kind === 'gunman')) {
      if (sheltered(me.x,me.z)) {
        if (!loading) { intent.attack = !f.act; return intent; }
        intent.attack = snap;
        return intent;
      } else {
        for (const side of [1,-1]) {
          const x = -to.z*side, z = to.x*side;
          if (ray(me.x,me.z,x,z,2) >= 2 && sheltered(me.x+x*2,me.z+z*2))
            return Object.assign(intent,{x,z});
        }
      }
    }
    if (loading) {
      intent.attack = snap;
    } else if (dry) {
      intent.attack = !f.act && clear && (calm || h.mode === 'gun');
      intent.swap = !f.act && !intent.attack && h.mode !== 'gun';
    } else if (f.drum[0] === 'cold' && d < 3 && h.mode !== 'gun' && !f.free) {
      intent.swap = !f.act;
    } else if (d < g.range * 0.94) {
      intent.attack = !f.act;
      intent.held = !!g.auto || ((g.needsAim || (d > 5 && q.smart > 0)) && (!f.act || f.act === 'raise' || (f.act === 'aim' && f.power < 1)));
    }
    const keep = dry || loading ? 9 : g.cone ? 3 : 7;
    const pull = d > keep + 1 ? 1 : d < keep - 1.5 ? -1 : 0;
    intent.x = to.x * pull - to.z * h.strafe * 0.8;
    intent.z = to.z * pull + to.x * h.strafe * 0.8;
  } else {
    const hot = f.drum.filter(round => round === 'hot').length;
    const ready = hot >= Math.min(f.traits.drum, Math.ceil(q.fill / g.feed)) ||
      (hot && (d > 4 || f.warm >= SWAP.warm)) || f.free;
    intent.swap = h.mode !== 'blade' && (h.mode === 'gun' || !!ready) &&
      (!f.act || (f.act === 'swing' && f.swing.struck));
    intent.aim = to;
    const reach = w.reach + w.lunge * 0.7 + (target?.r ?? 0);
    const wary = threat && !threat.plan.greedy && threat.left < w.chain[0].wind + 0.15;
    if (d < reach && !wary && !intent.swap && h.mode !== 'gun') {
      intent.attack = !f.act || (f.act === 'swing' && f.t > f.swing.wind);
      // Heavy blows are for those who cannot answer.
      intent.held = (target.act === ACT.stagger && f.act !== 'charge') || (f.act === 'charge' && f.power < 0.95);
    }
    intent.x = to.x;
    intent.z = to.z;
    if (d < reach * 0.7) { intent.x = -to.z * h.strafe * 0.5; intent.z = to.x * h.strafe * 0.5; }
  }
  if (shooter && !f.act) { const a = Math.atan2(shooter.x - me.x, shooter.z - me.z); intent.x = intent.x * 0.4 + Math.cos(a) * h.strafe; intent.z = intent.z * 0.4 - Math.sin(a) * h.strafe; }
  const m = Math.hypot(intent.x, intent.z);
  if (m > 1) { intent.x /= m; intent.z /= m; }
  return intent;
}

export function table(name, runs, build) {
  const rows = [];
  for (const skill of Object.keys(SKILLS)) {
    const all = Array.from({ length: runs }, (_, i) => fight({ foes: FIGHTS[name], skill, build, seed: i * 7919 + 13 })), won = all.filter((a) => a.won);
    const mean = (pick, list = all) => (list.length ? list.reduce((s, a) => s + pick(a), 0) / list.length : 0), by = {};
    for (const a of all) for (const [k, v] of Object.entries(a.stats.hurtBy)) by[k] = (by[k] ?? 0) + v / runs;
    rows.push({
      бой: name, бот: skill, 'побед %': Math.round((won.length / runs) * 100), 'время, с': +mean((a) => a.t).toFixed(1), 'осталось hp': Math.round(mean((a) => a.heroes[0].f.hp, won)), шрам: Math.round(mean((a) => a.heroes[0].f.scar, won)),
      ударов: +mean((a) => a.stats.begun).toFixed(1), сбито: +mean((a) => a.stats.cutShort).toFixed(1), попало: +mean((a) => a.stats.landed).toFixed(1), сквозь: +mean((a) => a.stats.dodged).toFixed(1), рывков: +mean((a) => a.stats.rolls).toFixed(1),
      'ствол %': Math.round((100 * mean((a) => a.stats.dmgGun)) / Math.max(1, mean((a) => a.stats.dealt))), 'давят %': Math.round(100 * mean((a) => a.stats.pressure / a.t)),
      'чем били': Object.entries(by).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k, v]) => `${k.split(':')[1]} ${v.toFixed(1)}`).join(', '), завис: all.filter((a) => a.stuck).length,
    });
  }
  return rows;
}

/** Every blade with every gun, with and without elements: nothing should be useless and nothing should win by itself. */
function arsenal(runs) {
  for (const [be, ge] of [[null, null], ['fire', 'fire'], ['fire', 'rot'], ['storm', 'fire'], ['blood', 'storm'], ['rot', 'blood'], ['rot', 'storm'], ['fire', 'blood']]) {
    console.log(`\n${be ?? 'plain'} blade, ${ge ?? 'plain'} gun: seconds (hp left) for posse / dead / brute`);
    for (const b of Object.keys(BLADES)) console.log(b.padEnd(11), Object.keys(GUNS).map((g) => {
      const build = { blade: { type: b, el: be, power: 1 }, gun: { type: g, el: ge, power: 1 } };
      return `${g} ` + ['posse', 'dead', 'brute'].map((name) => {
        const all = Array.from({ length: runs }, (_, i) => fight({ foes: FIGHTS[name], skill: 'normal', build, seed: i * 7919 + 13 })), won = all.filter((a) => a.won);
        return `${Math.round(all.reduce((s, a) => s + a.t, 0) / runs)}(${Math.round(won.reduce((s, a) => s + a.heroes[0].f.hp, 0) / runs)})`.padEnd(7);
      }).join(' ');
    }).join(' | '));
  }
}

function benchmark(runs) {
  console.log('Master, mean seconds on wins (wins/runs), 12 m, 420 s limit. Both weapons by rank; single weapons rusty.');
  const totals = {};
  for (const kind of Object.keys(FOES)) {
    const row = {};
    for (const mode of ['both','blade','gun']) for (const rank of mode === 'both' ? [0,1,2,3] : [0]) {
      let wins = 0, seconds = 0;
      for (let i = 0; i < runs; i++) {
        const seed = 13 + 7919*i, rand = rng(seed+101), build = rusty();
        if (rank) for (const hand of ['blade','gun']) build[hand] = makeItem(rand, {id: hand, rank, type: build[hand].type});
        const result = fight({foes:[[kind,1]], skill:'master', mode, build, seed, limit:420});
        if (result.won) { wins++; seconds += result.t; }
      }
      row[rank ? 'rank'+rank : mode] = (wins ? (seconds/wins).toFixed(2) : '—')+' ('+wins+'/'+runs+')';
      if (!rank) totals[mode] = (totals[mode] ?? 0) + wins;
    }
    console.log(kind, ...Object.entries(row).map(([k,v]) => k+' '+v));
  }
  console.log('Rusty wins out of', runs*Object.keys(FOES).length, totals);
}

if (import.meta.url === `file://${encodeURI(process.argv[1])}` || process.argv[1]?.endsWith('bots.mjs')) {
  const runs = Number(process.argv[3] ?? 10), names = process.argv[2] && process.argv[2] !== 'all' ? [process.argv[2]] : Object.keys(FIGHTS);
  if (!process.argv[2] || process.argv[2] === 'bench') benchmark(runs);
  if (process.argv[2] === 'bench') process.exit();
  if (process.argv[2] === 'arsenal') { arsenal(runs); process.exit(); }
  if (process.argv[4]) { // tell the story of the lost fights of one bot
    for (let i = 0; i < runs; i++) { const a = fight({ foes: FIGHTS[names[0]], skill: process.argv[4], seed: i * 7919 + 13 }); if (!a.won) console.log(i, a.t.toFixed(1), JSON.stringify(a.stats.hurtBy), 'rolls', a.stats.rolls, 'heals left', a.heroes[0].f.heals, a.stuck ? 'STUCK' : ''); }
    process.exit();
  }
  for (const n of names) {
    const rows = table(n, runs), keys = Object.keys(rows[0]).slice(1), width = keys.map((k) => Math.max(k.length, ...rows.map((r) => String(r[k]).length)));
    console.log(`\n${n}\n${keys.map((k, i) => k.padEnd(width[i])).join('  ')}`);
    for (const r of rows) console.log(keys.map((k, i) => String(r[k]).padEnd(width[i])).join('  '));
  }
}
