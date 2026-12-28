// Everybody who wants you dead, drawn from what the server tells, a tenth of a second in the past.
import * as THREE from 'three';
import { ELEMENTS } from '../../shared/arsenal.js';
import { ACT, ELITE, FOES, KINDS } from '../../shared/foes.js';
import { wrap } from '../../shared/move.js';
import { clamp, collide, rng } from '../../shared/world.js';
import { Coyote, Horse, Person, weaponMesh } from './actors.js';
import { buildWeapon } from './arms.js';
import { BossView } from './boss.js';

const LOOKS = {
  gunman: { models: ['bandit_a'], bright: 2.2, gun: 'revolver' },
  cutter: { models: ['bandit_b'], bright: 1.9, blade: 'sabre' },
  rider: { models: ['bandit_b'], bright: 1.9, blade: 'sabre' },
  raider: { models: ['bandit_a'], bright: 2.2, gun: 'revolver' },
  dead: { models: ['dead_a', 'dead_b'], bright: 1.5, gaits: { idle: 'Zombie_Idle_Loop', walk: 'Zombie_Walk_Fwd_Loop', jog: 'Jog_Fwd_Loop', sprint: 'Jog_Fwd_Loop' } },
  brute: { models: ['brute'], bright: 1.7, blade: 'axe', gaits: { sprint: 'Jog_Fwd_Loop' }, big: 1.45 },
};
const ON = { coyote: 'hide', dead: 'bone' }; // what a blade sounds like on them
const TRAIL = { slashUp: 0.85, slashBack: 0.85, dashCut: 0.85, chop: 1.05, slam: 1.05, wideRight: 1.05 };
const BOLTS = 6; // seconds a horse without its rider is still seen
const voice = (kind) => FOES[kind].thrown ?? kind;
const TMP = new THREE.Vector3();

export class Foes {
  /** world: { scene, kit, ground, fx, audio, ear(x, z) -> { near, pan }, shake(x, z, power), bar(id, point, hp, seen), unbar(id) } */
  constructor(world) {
    this.world = world;
    this.all = new Map();
    this.arms = {};
    this.stable = []; // horses nobody rides now: they are dear to build, so they are used again
    this.loose = [];
  }

  weapon(type, seed) {
    const key = `${type}${seed % 4}`;
    return (this.arms[key] ??= buildWeapon({ type, parts: { blade: seed, barrel: seed, guard: seed >> 1, grip: seed, extra: 0 }, wear: 0.75, metal: 'iron' }));
  }

  meet(id, kind, elite) {
    const look = LOOKS[kind], r = rng(id * 7919), { kit, scene } = this.world, k = FOES[kind];
    const seed = Math.floor(r() * 97);
    if (k.boss) return this.meetBoss(id, kind, seed);
    let body;
    if (kind === 'coyote') body = new Coyote(kit);
    else {
      body = new Person(kit.foes[look.models[Math.floor(r() * look.models.length)]].scene, kit.human, { ...look.gaits, bright: look.bright, rim: elite ? 6 : 2.2, scale: (elite ? ELITE.scale : 1) * (k.scale ?? 1) * (0.97 + r() * 0.07) });
      if (look.blade) {
        const arm = this.weapon(look.blade, seed), mesh = weaponMesh(arm);
        mesh.scale.setScalar(look.big ?? 1);
        body.carry('blade', mesh, 'blade r');
        body.tipAt = new THREE.Vector3(...arm.tip);
      }
      if (look.gun) { const arm = this.weapon(look.gun, seed); body.carry('gun', weaponMesh(arm), 'gun r'); body.tipAt = new THREE.Vector3(...arm.tip); }
    }
    if (elite && kind === 'coyote') body.group.scale.multiplyScalar(ELITE.scale * 1.08);
    body.group.visible = false;
    scene.add(body.group);
    const f = { id, kind, k, body, elite, track: [], act: -9, t: 0, hp: 1, x: 0, z: 0, face: 0, seed, sunk: 0, speed: 0, stepped: 0, view: null, lift: 0, fallV: 0 };
    if (k.mounted) { f.horse = this.saddle(); f.h = { x: 0, z: 0, face: 0, v: 0, lean: 0, skid: false, jump: 0, rear: 0 }; body.saddled = 1; }
    this.all.set(id, f);
    return f;
  }

  saddle() {
    const horse = this.stable.pop() ?? new Horse(this.world.kit);
    horse.select('horse');
    horse.onHoof = this.world.hoof;
    horse.group.visible = false;
    this.world.scene.add(horse.group);
    return horse;
  }
  /** Back to the stable. */
  unsaddle(horse) { horse.group.removeFromParent(); this.stable.push(horse); }

  /** The man falls where he sat, the horse runs on by itself. */
  unseat(f) {
    const { horse, h } = f, { ear, audio, ground } = this.world;
    f.horse = null;
    f.lift = Math.max(0, f.body.group.position.y - ground(f.x, f.z));
    this.loose.push({ horse, h, t: 0, turn: f.seed % 2 ? 0.5 : -0.5 });
    audio.neigh(ear(f.x, f.z));
  }
  bolt(dt) {
    this.loose = this.loose.filter((o) => {
      const { h } = o;
      if ((o.t += dt) > BOLTS) { this.unsaddle(o.horse); return false; }
      h.v = Math.min(11.5, h.v + 7 * dt);
      h.face += o.turn * dt * Math.max(0, 1 - o.t / 2);
      h.lean *= 1 - Math.min(1, 5 * dt);
      h.x += Math.sin(h.face) * h.v * dt;
      h.z += Math.cos(h.face) * h.v * dt;
      collide(h, 0.7);
      o.horse.update(dt, h, this.world.ground);
      return true;
    });
  }

  meetBoss(id, kind, seed) {
    const f = { id, kind, k: FOES[kind], track: [], act: -9, t: 0, hp: 1, x: 0, z: 0, face: 0, seed, sunk: 0, speed: 0, stepped: 0 };
    f.boss = new BossView(f, this.world);
    f.body = f.boss.body;
    this.all.set(id, f);
    return (this.boss = f);
  }

  drop(f) {
    f.trail?.end();
    if (f.horse) this.unsaddle(f.horse);
    if (f.boss) { f.boss.dispose(); if (this.boss === f) this.boss = null; } else f.body.dispose();
    this.world.unbar(f.id);
    this.all.delete(f.id);
  }

  clear() { for (const f of [...this.all.values()]) this.drop(f); }

  /** A snapshot from the server, stamped in local time. */
  tell(rows, at) {
    const seen = new Set();
    for (const [id, kind, ...s] of rows) {
      seen.add(id);
      const f = this.all.get(id) ?? this.meet(id, KINDS[kind], s[10] > 0);
      f.track.push({ at, s, kind: KINDS[kind] });
      if (f.track.length > 12) f.track.shift();
      f.gone = 0;
    }
    for (const f of this.all.values()) if (!seen.has(f.id)) f.gone = (f.gone ?? 0) + 1;
  }

  /** Where everybody was at local time `t`; dt is the time since the last look. */
  update(dt, t, me) {
    const marks = [];
    this.bolt(dt);
    for (const f of this.all.values()) {
      const k = f.track;
      if (f.gone > 3 || !k.length) { if (f.gone > 3) this.drop(f); continue; }
      let i = k.length - 1;
      while (i > 0 && k[i - 1].at > t) i--;
      const b = k[i], a = k[Math.max(0, i - 1)], span = b.at - a.at, mix = span > 0 ? clamp((t - a.at) / span, 0, 1) : 1;
      const [bx, bz, bf, , bt] = b.s, x = a.s[0] + (bx - a.s[0]) * mix, z = a.s[1] + (bz - a.s[1]) * mix;
      // Between two snapshots an action either goes on, or has just begun.
      const before = b.at - t > bt + 0.001 && a !== b, now = before ? a : b;
      if (now.kind && now.kind !== f.kind) { f.kind = now.kind; f.k = FOES[f.kind]; if (f.horse) this.unseat(f); } // thrown from the saddle
      const [, , , act, , wind, , el, n, awake] = now.s, since = Math.max(0, now.s[4] + (t - now.at));
      Object.assign(f, { x, z, awake: awake > 0, face: wrap(a.s[2] + wrap(bf - a.s[2]) * mix), wind, mark: el >= 0 ? { element: ELEMENTS[el], n } : null });
      if (b.s[11] !== undefined) { const way = a.s[11] ?? b.s[11]; f.way = wrap(way + wrap(b.s[11] - way) * mix); }
      const v = span > 0 ? Math.hypot(bx - a.s[0], bz - a.s[1]) / span : 0;
      f.speed += (v - f.speed) * (1 - Math.exp(-14 * dt));
      f.heading = v > 0.3 ? Math.atan2(bx - a.s[0], bz - a.s[1]) : f.heading;
      const dead = f.dead || act === ACT.dead;
      this.act(f, dead ? ACT.dead : act, since, dt);
      f.t = since;
      f.hidden = act < 0;
      if (f.boss) f.boss.update(dt); else this.pose(f, dt);
      if (f.mark && !dead) marks.push({ ...f.mark, x, y: f.body.group.position.y, z, r: f.k.r, h: f.k.h });
      if (f.boss) { f.hp = f.told?.until > t ? Math.min(f.told.hp, b.s[6]) : b.s[6]; continue; }
      const seen = !dead && !f.hidden && Math.hypot(x - me.x, z - me.z) < 34;
      this.world.bar(f.id, TMP.set(x, (f.horse ? this.world.ground(x, z) : f.body.group.position.y) + f.k.h + 0.45, z), f.hp = f.told?.until > t ? Math.min(f.told.hp, b.s[6]) : b.s[6], seen);
    }
    return marks;
  }

  /** Starts the picture of whatever has just begun. */
  act(f, act, since, dt) {
    if (f.boss) {
      f.boss.act(act, since, dt);
      f.act = act;
      if (act === ACT.dead) { f.fallen = true; f.sunk += dt; }
      return;
    }
    const { body, k, kind } = f, { audio, ear, fx, ground } = this.world, near = ear(f.x, f.z);
    const fresh = act !== f.act || since + 0.03 < f.t;
    if (act >= ACT.strike) {
      const s = k.strikes[act - ACT.strike], end = f.wind + s.cut;
      if (fresh) {
        if (s.shape !== 'gun' && s.move !== 'rush') body.strike(s.move, f.wind, s.cut, s.rest, { since, legs: f.horse ? 0 : 1 });
        audio.foe(voice(kind), s.heavy ? 'heavy' : 'light', { ...near, variant: f.seed });
      }
      if (since >= f.wind && (fresh || f.t < f.wind)) {
        if (s.shape === 'blade' || s.side) audio.swing({ type: kind === 'brute' ? 'greatsword' : 'sabre', heavy: s.heavy ? 1 : 0.3, ...near });
        if (TRAIL[s.move] && f.body.held?.blade) f.trail = fx.trail({ element: 'plain', width: 0.4 * (k.scale ?? 1) });
      }
      if (s.ground && since >= end && f.t < end) {
        const reach = 2.3 * (k.scale ?? 1), x = f.x + Math.sin(f.face) * reach, z = f.z + Math.cos(f.face) * reach;
        fx.slam({ x, z, power: 1 });
        audio.slam({ ...ear(x, z), power: 0.9 });
        this.world.shake(x, z, 0.5);
      }
      if (since > end && f.trail) { f.trail.end(); f.trail = null; }
    } else {
      f.trail?.end();
      f.trail = null;
    }
    if (fresh) {
      if (act === ACT.flinch) body.flinch();
      if (act === ACT.stagger) { body.stagger(k.stagger); audio.foe(voice(kind), 'stagger', { ...near, variant: f.seed }); }
      if (act === ACT.rise) { body.rise?.(k.rises); fx.slam({ x: f.x, z: f.z, power: 0.35 }); }
      if (act === ACT.dead && !f.fallen) {
        f.fallen = true;
        if (f.horse) this.unseat(f);
        body.fall(ground);
        audio.foe(voice(kind), 'die', { ...near, variant: f.seed });
      }
    }
    f.act = act;
    if (act === ACT.dead) {
      const was = f.sunk;
      f.sunk += dt;
      if (was < .9 && f.sunk >= .9 && kind !== 'dead') {
        const at = body.bones?.pelvis?.getWorldPosition(TMP) ?? f;
        fx.pool({ x: at.x, z: at.z, size: kind === 'coyote' ? .6 : kind === 'brute' ? 1.6 : 1 });
      }
    }
    // Heavy feet are heard before they are seen.
    if (kind === 'brute' && act !== ACT.dead && (f.stepped += f.speed * dt) > 2.1) { f.stepped = 0; audio.heavyStep(near); this.world.shake(f.x, f.z, 0.07); }
    if (act === ACT.dead && f.sunk > 14) f.body.group.position.y = ground(f.x, f.z) + (f.lift ?? 0) - (f.sunk - 14) * 0.12;
  }

  pose(f, dt) {
    const { body } = f, g = body.group, s = f.act >= ACT.strike ? f.k.strikes[f.act - ACT.strike] : null;
    g.visible = !f.hidden;
    if (f.horse) return this.ridden(f, s, dt);
    // Thrown from the saddle he comes down from that height; the dead are let down by their own bones.
    if (f.lift > 0 && f.act !== ACT.dead) { f.fallV += 24 * dt; f.lift = Math.max(0, f.lift - f.fallV * dt); body.saddled = Math.max(0, body.saddled - 6 * dt); }
    if (f.sunk < 14) g.position.set(f.x, this.world.ground(f.x, f.z) + (f.lift ?? 0), f.z);
    if (f.lift === undefined) g.rotation.y = f.face; else g.rotation.set(0, f.face, 0);
    const lead = f.act === ACT.dead ? 0 : f.speed;
    body.update(dt, { speed: lead, heading: f.heading, face: f.face, aim: s?.shape === 'gun' || (f.kind === 'gunman' && f.act === ACT.none && f.speed < 2.5 && f.awake) ? 1 : 0 });
    if (f.trail) body.smear(f.trail, 'blade', body.tipAt, 0.45);
  }

  ridden(f, s, dt) {
    const { body, horse, h } = f, turn = dt > 0 ? wrap(f.way - h.face) / dt : 0;
    h.lean += (clamp(turn * f.speed * 0.02, -0.3, 0.3) - h.lean) * (1 - Math.exp(-7 * dt));
    Object.assign(h, { x: f.x, z: f.z, face: f.way, v: f.speed });
    horse.group.visible = body.group.visible;
    horse.update(dt, h, this.world.ground);
    horse.group.updateMatrixWorld(true);
    // The sabre comes down over the right knee; a gun looks where the man looks.
    const cut = s?.side ? -0.85 * clamp(f.t / 0.3, 0, 1) * clamp((f.wind + s.cut + s.rest - f.t) / 0.3, 0, 1) : 0;
    body.update(dt, { aim: s?.shape === 'gun' ? 1 : 0, twist: clamp(wrap(f.face - f.way), -2.1, 2.1) + cut });
    body.sit(horse, 1);
    if (f.trail) body.smear(f.trail, 'blade', body.tipAt, 0.45);
  }

  /** What the fighter can strike: everybody alive, where he is seen. */
  targets() {
    const list = [];
    for (const f of this.all.values()) if (f.track.length && !f.hidden && f.act !== ACT.dead && !f.dead) if (f.boss) list.push(...f.boss.targets()); else list.push(f.target = Object.assign(f.target ?? {}, { id: f.id, x: f.x, z: f.z, r: f.k.r, face: f.face, act: f.act, hp: f.hp ?? 1, max: 1, mark: f.mark }));
    return list;
  }

  /** What they are doing right now, for judging whether it touched us. */
  views() {
    const list = [];
    for (const f of this.all.values()) if (f.act >= ACT.strike && !f.dead) list.push(f);
    return list;
  }

  sound(kind) { return ON[kind] ?? 'flesh'; }
  /** By number, or by the name of a part of somebody big: '12:legL'. */
  get(id) { return this.all.get(typeof id === 'string' ? parseInt(id, 10) : id); }
}
