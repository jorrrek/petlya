// The Hangman on the screen: turns what the server tells about him into his body, his rope, his sounds and the bar with his name.
import * as THREE from 'three';
import { ACT } from '../../shared/foes.js';
import { BELL, HANGMAN, PARTS, targetsOf } from '../../shared/hangman.js';
import { Hangman } from './hangman.js';
import { noir } from './look.js';

const A = new THREE.Vector3(), B = new THREE.Vector3();
const STANDS_AT = HANGMAN.stagger - 1.7; // when he starts getting off his knee
const SHOWN = ['head', 'arm', 'legL', 'legR', 'gallows'];

export class BossView {
  /** world: { scene, kit, ground, fx, audio, ear, shake, phone, dust(x, z, power) } */
  constructor(f, world) {
    Object.assign(this, { f, world, phase: 1, parts: {}, broken: {}, hung: null, awake: false, trail: null, snare: null, breath: 3, creak: 0, whirl: 0, tugged: false });
    this.body = new Hangman(world.kit, world.scene, { ground: world.ground, planks: world.kit.planks, phone: world.phone });
    this.body.onStep = (x, z, power) => {
      const near = world.ear(x, z);
      if (power >= 1.9) this.say('fall', near); else if (power >= 1.3) this.say('stomp', near); else this.say('step', { ...near, power });
      world.shake(x, z, power >= 1.3 ? 0.55 * Math.min(1.5, power) : 0.13 * power);
      if (power >= 1.3) world.fx.slam({ x, z, power: 0.5 * power }); else world.dust(x, z, power);
    };
    // He is far too heavy to be pushed about by one blow.
    this.body.shove = (dx, dz, v) => { this.body.leanV.y -= Math.min(0.5, v * 0.035); };
    this.body.group.visible = this.body.loose.visible = false;
  }

  say(what, more = this.world.ear(this.f.x, this.f.z)) { this.world.audio.boss?.(what, more); }
  noose(what) { const p = this.body.rope.point; this.world.audio.noose?.(what, this.world.ear(p.x, p.z)); }

  // ---------- what the server says ----------

  tell({ phase, parts, broken, hung, awake }) {
    Object.assign(this, { parts, hung, awake });
    if (parts.arm < 0.5) this.body.wear('arm');
    for (const part of Object.keys(broken)) if (!this.broken[part]) this.shatter(part, phase);
    this.broken = broken;
    this.phase = phase;
    this.f.mirror = !!broken.arm;
  }
  shatter(part, phase) {
    this.broken = { ...this.broken, [part]: true };
    if (part === 'gallows') { if (phase < 3) { this.body.breakPart('gallows'); this.say('gallows'); } } else this.body.breakPart(part);
  }

  /** A row of news: parts that gave way, phases, the rope. mine: whether it is our own neck. */
  hear(m, mine) {
    const { rope } = this.body;
    if (m.t === 'boss') {
      if (m.e === 'break') {
        const p = this.point(m.part, A);
        this.world.fx.blood({ x: p.x, y: p.y, z: p.z, dx: Math.sin(this.f.face), dz: Math.cos(this.f.face), power: 2.2 });
        this.world.shake(this.f.x, this.f.z, 0.7);
        if (m.part !== 'gallows') this.say('break');
        if (m.part === 'legL') this.body.breakPart('leg');
        if (m.part === 'legR') this.body.breakPart('legR');
      }
      if (m.e === 'phase') { this.say(m.phase === 3 ? 'tear' : 'wake'); this.world.shake(this.f.x, this.f.z, 0.5); }
      return;
    }
    if (m.e === 'throw') {
      const y = this.world.ground(m.x, m.z);
      rope.throw({ x: m.x, y: y + 1.45, z: m.z }, m.time);
      this.snare = { x: m.x, z: m.z, r: m.r, left: m.time };
      this.noose('throw');
    }
    if (m.e === 'hung') { this.hung = m.p; this.snare = null; rope.catch(() => this.neckOf(m.p, B)); this.lifting = 0.22; this.noose('catch'); }
    if (m.e === 'cut') { rope.cut(); this.noose('cut'); this.hung = null; this.slack = 2.2; this.body.flinch(true); }
    if (m.e === 'free') { rope.miss(); this.noose('miss'); this.hung = null; this.slack = 1.4; }
  }

  /** The throw caught nobody. */
  missed() { this.snare = null; if (this.hung === null) { this.body.rope.miss(); this.noose('miss'); this.slack = 1.2; } }

  /** Where the noose is: the hanged one's neck. */
  get neck() { return this.body.rope.point; }

  // ---------- what he does ----------

  act(act, since, dt) {
    const { f, body, world } = this, fresh = act !== f.act || since + 0.03 < f.t, near = world.ear(f.x, f.z);
    const s = act >= ACT.strike ? HANGMAN.strikes[act - ACT.strike] : null;
    if (fresh) {
      this.trail?.end();
      this.trail = null;
      this.tugged = false;
      if (f.act === ACT.stagger) body.kneel(false);
      if (s && s.shape !== 'noose') { body.blow(s.move, f.wind, s.cut, s.rest, since); this.say(s.heavy ? 'heavy' : 'light', near); }
      if (act === ACT.wake) this.say('wake', near);
      if (act === ACT.stagger) { body.kneel(true); this.say('kneel', near); }
      if (act === ACT.flinch) { body.stagger(1.4); }
      if (act === ACT.tear) this.torn = false;
      if (act === ACT.dead) { body.fall(); this.say('die', near); body.rope.miss(); }
    }
    if (act === ACT.stagger && since > STANDS_AT) body.kneel(false);
    if (act === ACT.tear && !this.torn && since > 0.9) { this.torn = true; body.wieldGallows(); world.shake(f.x, f.z, 0.8); this.say('gallows', near); }
    if (!s) return;

    const { wind } = f, end = wind + s.cut, crossed = (t) => since >= t && (fresh || f.t < t);
    if (s.shape === 'noose') {
      if (since < wind) {
        body.rope.spin(since / wind);
        if ((this.whirl -= dt) < 0) { this.whirl = 0.42 - 0.2 * (since / wind); this.noose('spin'); }
      }
      return;
    }
    const armed = s.arm || s.club;
    if (crossed(Math.max(0, wind - 0.06)) && armed) this.say(s.club ? 'post' : 'whoosh', near);
    if (armed && since >= wind - 0.04 && since < end + 0.05) {
      this.trail ??= world.fx.trail({ element: 'plain', width: s.club ? 2.2 : 1.9 });
      const tip = body.tip(s.club ? 'club' : 'blade', A), hand = body.bones[f.mirror ? 'hand_l' : 'hand_r'].getWorldPosition(B).lerp(tip, 0.45);
      this.trail.push(hand, tip, body.bones.spine_03.getWorldPosition(new THREE.Vector3()));
    } else if (this.trail && since > end) { this.trail.end(); this.trail = null; }
    if (s.ground && !s.lies && crossed(end - s.cut * 0.25)) {
      const x = f.x + Math.sin(f.face) * s.ground + Math.cos(f.face) * (s.x ?? 0), z = f.z + Math.cos(f.face) * s.ground - Math.sin(f.face) * (s.x ?? 0);
      if (armed) { world.fx.slam({ x, z, power: 1.5 }); world.shake(x, z, 0.9); this.say('slam', world.ear(x, z)); }
    }
    if ((s.move === 'kick' || s.move.startsWith('heel') || s.bare) && crossed(end - 0.05)) this.say('kick', near);
    if (s.stuck && !this.tugged && since > end + s.rest * 0.4) { this.tugged = true; this.say('stuck', near); }
  }

  update(dt) {
    const { f, body } = this;
    body.group.visible = body.loose.visible = true;
    if (f.sunk < 16) body.group.position.set(f.x, this.world.ground(f.x, f.z), f.z);
    body.update(dt, { speed: f.act >= ACT.strike || f.act === ACT.stagger || f.act === ACT.dead ? 0 : f.speed, face: f.face });
    if (this.lifting > 0 && (this.lifting -= dt) <= 0 && this.hung !== null) { const id = this.hung; body.rope.lift(() => this.neckOf(id, B), 0.55); }
    if (this.slack > 0 && (this.slack -= dt) <= 0 && !this.broken.gallows) body.rope.hang();
    if (f.act === ACT.dead) return;
    if (this.hung !== null && (this.creak -= dt) < 0) { this.creak = 0.6; this.noose('creak'); }
    if ((this.breath -= dt) < 0) { this.breath = 4 + Math.random() * 2; if (f.act === ACT.none) this.say('breath'); }
  }

  neckOf(id, out) { const at = this.world.body(id); return at ? out.set(at.x, at.y + 1.45, at.z) : out.copy(this.body.rope.point); }

  /** A part of him in the world, for blood and sparks. */
  point(part, out) {
    const { body, f } = this, list = body.parts(), p = { head: list.head, arm: list.armR, legL: list.legL, legR: list.legR, gallows: list.gallows }[part];
    if (part === 'rope') return out.copy(body.rope.point);
    return p ? out.set(p.x, p.y, p.z) : body.bones.spine_02.getWorldPosition(out);
  }

  // ---------- for the fight and the screen ----------

  targets() {
    const { f } = this;
    return targetsOf({ id: f.id, x: f.x, z: f.z, face: f.face, act: f.act, wind: f.wind, t: f.t, hp: f.hp, max: 1, mark: f.mark, broken: this.broken });
  }
  card() {
    return { name: HANGMAN.name, hp: this.f.hp, parts: SHOWN.map((id) => ({ id, name: PARTS[id].name, hp: this.parts[id] ?? 1, broken: !!this.broken[id] })) };
  }
  dispose() { this.trail?.end(); this.body.dispose(); }
}

/** The bell on the hill: two posts, a beam, and a cracked thing that brings him. */
export function buildBell(ground) {
  const group = new THREE.Group(), wood = noir({ color: 0x4d4239 }, { rim: 1.2 }), iron = noir({ color: 0x55504a }, { rim: 2 });
  const add = (geometry, material, x, y, z, rx = 0, rz = 0) => { const m = new THREE.Mesh(geometry, material); m.position.set(x, y, z); m.rotation.set(rx, 0, rz); m.castShadow = true; group.add(m); return m; };
  add(new THREE.BoxGeometry(0.24, 3.1, 0.24), wood, -0.95, 1.5, 0, 0.02, 0.04);
  add(new THREE.BoxGeometry(0.24, 3.1, 0.24), wood, 0.95, 1.5, 0, -0.02, -0.03);
  add(new THREE.BoxGeometry(2.7, 0.24, 0.28), wood, 0, 3.05, 0, 0, 0.03);
  const bell = new THREE.Group();
  bell.position.set(0, 2.92, 0);
  const shape = [[0.03, 0], [0.17, -0.02], [0.24, -0.12], [0.27, -0.42], [0.34, -0.68], [0.47, -0.84], [0.44, -0.88]].map(([x, y]) => new THREE.Vector2(x, y));
  const cup = new THREE.Mesh(new THREE.LatheGeometry(shape, 14), iron), tongue = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.09, 0.95, 6).translate(0, -0.5, 0), iron), cord = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.8, 4).translate(0, -1.35, 0), wood);
  iron.side = THREE.DoubleSide;
  cup.castShadow = true;
  bell.add(cup, tongue, cord);
  group.add(bell);
  group.position.set(BELL.x, ground(BELL.x, BELL.z), BELL.z);
  group.rotation.y = 0.5;
  let swing = 0, t = 0;
  return {
    group,
    ring() { swing = 0.55; t = 0; },
    update(dt) {
      if (swing < 0.004) return;
      t += dt;
      swing *= Math.exp(-0.5 * dt);
      bell.rotation.x = Math.sin(t * 4.2) * swing;
      tongue.rotation.x = Math.sin(t * 4.2 - 0.9) * swing * 0.8;
    },
  };
}
