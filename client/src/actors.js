// People, beasts and horses: models, blending of movement, strikes in time with the rules, weapons in hands.
import * as THREE from 'three';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { HORSE, mountAir, wrap } from '../../shared/move.js';
import { BODY_MOVES, JOINED, MOVES, clipTime } from '../../shared/moves.js';
import { clamp, smooth } from '../../shared/world.js';
import { half, join } from './clips.js';
import { ragdoll } from './ragdoll.js';
import { panther } from './panther.js';
import { raccoon } from './raccoon.js';
import { noir } from './look.js';

export const HORSE_SCALE = 0.46;
const GET_UP = 0.7; // seconds it takes to stand up after a knockdown
const SEAT = 0.36; // how far the hips sit above the horse's back bone

const Q = new THREE.Quaternion(), Q2 = new THREE.Quaternion(), Q3 = new THREE.Quaternion(), V = new THREE.Vector3(), V2 = new THREE.Vector3(), V3 = new THREE.Vector3(), E = new THREE.Euler();
const UP = new THREE.Vector3(0, 1, 0);
const euler = (x, y, z) => new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z, 'ZXY'));
const RIDE = {
  thigh_l: euler(0.62, 0, 0.62), thigh_r: euler(0.62, 0, -0.62),
  calf_l: euler(-0.15, 0, -0.3), calf_r: euler(-0.15, 0, 0.3),
};
const ease = (rate, dt) => 1 - Math.exp(-rate * dt);

// Living things are lit a little more than the world, so the eye finds them first.
const FLASH = 0.2; // how white a body turns under a blow
const LIFE = new THREE.Color(1, 0.97, 0.93);
const lively = (bright = 2.7, rim = 1.8) => noir({ color: LIFE.clone().multiplyScalar(bright) }, { rim });
/** Heroes wear dark coats and must still be found first. */
export const HERO_LIGHT = { bright: 4.6, rim: 3 };
const weaponMaterial = noir({ color: new THREE.Color(1.9, 1.85, 1.8) }, { rim: 1.2 });

function body(scene, material) {
  const root = clone(scene), bones = {};
  root.traverse((o) => {
    if (o.isBone || o.type === 'Object3D') bones[o.name] = o;
    if (!o.isMesh) return;
    o.material = material;
    o.castShadow = o.receiveShadow = true;
    o.frustumCulled = false; // the bind pose box says nothing about where the limbs are
  });
  return { root, bones };
}

/** Prepares the shared human recordings once: joined halves, and every clip split at the waist. */
export function humanClips(animations) {
  const clips = Object.fromEntries(animations.map((a) => [a.name, a]));
  for (const [name, [a, b]] of Object.entries(JOINED)) clips[name] = join(name, clips[a], clips[b]);
  return Object.fromEntries(Object.entries(clips).map(([n, c]) => [n, { up: half(c, true), low: half(c, false), duration: c.duration }]));
}

/**
 * Layers over a base of blended gaits. Every layer owns its clock: the rules say how far a strike has come,
 * the picture only follows. Layers cover one another from the top, separately for the torso and for the legs.
 */
class Layers {
  constructor(root, clips) {
    this.mixer = new THREE.AnimationMixer(root);
    this.clips = clips;
    this.base = {};
    this.stack = [];
  }
  parts(name) {
    const c = this.clips[name];
    return c.up ? [this.mixer.clipAction(c.up), this.mixer.clipAction(c.low)] : [this.mixer.clipAction(c)];
  }
  gait(name) {
    const parts = this.parts(name);
    for (const a of parts) a.play().setEffectiveWeight(0);
    this.base[name] = { parts, k: 0, duration: this.clips[name].duration };
    return this.base[name];
  }
  /** at(t) gives the clip time, or null when it is over. legs: 0..1, how much of the lower body it takes. */
  add(name, at, { fade = 0.06, out = 0.14, legs = 1, keep = false } = {}) {
    const layer = { name, at, fade, out, legs, keep, t: 0, k: 0, last: 0, leaving: false };
    // A clip has one action per body, so a repeated clip takes over from its older self.
    const twin = this.stack.find((l) => l.name === name);
    if (twin) { layer.parts = twin.parts; layer.k = twin.k * 0.6; this.stack.splice(this.stack.indexOf(twin), 1); } else layer.parts = this.parts(name);
    for (const a of layer.parts) { a.play(); a.paused = true; }
    this.stack.push(layer);
    return layer;
  }
  update(dt, gaits) {
    let coverUp = 1, coverLow = 1;
    for (let i = this.stack.length - 1; i >= 0; i--) {
      const l = this.stack[i];
      l.t += dt;
      const time = l.at(l.t);
      if (time === null) l.leaving = !l.keep; else l.last = time;
      l.k = l.leaving ? l.k - dt / l.out : Math.min(1, l.k + dt / l.fade);
      if (l.k <= 0 && l.leaving) { for (const a of l.parts) a.stop(); this.stack.splice(i, 1); continue; }
      const k = Math.max(0.001, l.k * l.k * (3 - 2 * l.k));
      l.parts.forEach((a, n) => {
        const low = n === 1, share = low ? l.legs : 1;
        a.time = Math.min(l.last, a.getClip().duration - 1e-3);
        a.setEffectiveWeight(k * share * (low ? coverLow : coverUp));
      });
      coverUp *= 1 - k;
      coverLow *= 1 - k * l.legs;
    }
    for (const name in this.base) {
      const g = this.base[name];
      g.k += ((gaits[name] ?? 0) - g.k) * ease(13, dt);
      g.parts.forEach((a, n) => a.setEffectiveWeight(g.k * (n === 1 ? coverLow : coverUp)));
    }
    this.mixer.update(dt);
  }
}

const once = (from, to, time) => (t) => (t < time ? from + (to - from) * (t / time) : null);
const stay = (from, to, time) => (t) => from + (to - from) * Math.min(1, t / time);

/** Anyone on the shared human skeleton: heroes, bandits, the dead, the brute. */
export class Person {
  /** idle, walk, jog, sprint pick the gaits; scale makes giants; bright and rim say how well the light finds him. */
  constructor(scene, clips, { idle = 'Idle_Loop', walk = 'Walk_Loop', jog = 'Jog_Fwd_Loop', sprint = 'Sprint_Loop', scale = 1, bright, rim } = {}) {
    this.material = lively(bright, rim);
    const { root, bones } = body(scene, this.material);
    this.group = new THREE.Group();
    this.group.add(root);
    root.scale.setScalar(scale);
    this.scale = scale;
    this.root = root;
    this.bones = bones;
    this.names = { idle, walk, jog, sprint };
    this.anim = new Layers(root, clips);
    for (const n of new Set([idle, walk, jog, sprint, 'Driving_Loop'])) this.anim.gait(n);
    this.saddled = 0; // 0 on foot .. 1 in the saddle
    this.legs = 0; // how far the hips are turned towards the way of walking
    this.back = false; // walking backwards
    this.aiming = 0;
    this.lean = new THREE.Vector2(); // the body thrown by a blow, and its speed
    this.leanV = new THREE.Vector2();
    this.flash = 0;
    this.dazed = 0; // seconds left on the ground
    this.landing = 0; // seconds left in the air
    this.bent = new Map(); // bones turned by hand after the recording, and how the recording had left them
    this.held = {};
    this.grips = {};
    for (const s of ['l', 'r']) this.grips[s] = this.fist(s);
  }

  /** Where a fist holds things and which way they point, taken from the knuckles. */
  fist(side) {
    const hand = this.bones[`hand_${side}`];
    this.root.updateMatrixWorld(true);
    const at = (n) => hand.worldToLocal(this.bones[`${n}_01_${side}`].getWorldPosition(new THREE.Vector3()));
    const up = at('index').sub(at('pinky')).normalize(), middle = at('middle'), out = middle.clone().addScaledVector(up, -middle.dot(up)).normalize();
    const place = (size) => middle.clone().multiplyScalar(0.85).multiplyScalar(size);
    const frame = (z, y) => new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3().crossVectors(y, z), y, z));
    return { at: place(1), blade: frame(out, up), gun: frame(out, up) };
  }

  /** Hangs a mesh on a bone: in the fist, or put away. */
  carry(key, mesh, where) {
    if (this.held[key]?.where === where && this.held[key].mesh === mesh) return;
    this.held[key]?.mesh.removeFromParent();
    this.held[key] = { mesh, where };
    if (!mesh) return;
    const spot = STOWED[where];
    if (spot) {
      mesh.position.fromArray(spot.at);
      mesh.quaternion.copy(spot.turn);
      this.bones[spot.bone].add(mesh);
    } else {
      const [, side] = where.split(' '), g = this.grips[side];
      mesh.position.copy(g.at);
      mesh.quaternion.copy(where.startsWith('gun') ? g.gun : g.blade);
      this.bones[`hand_${side}`].add(mesh);
    }
  }

  // ---------- one-off actions ----------

  /** A strike with the timing of the rules. since: seconds that have already passed. */
  strike(name, wind, cut, rest, { since = 0, legs = 1, hold = false } = {}) {
    const move = MOVES[name] ?? BODY_MOVES[name], end = wind + cut + rest;
    this.cutting = this.anim.add(move.clip, (t) => (hold ? move.at[1] : t + since < end ? clipTime(move, wind, cut, rest, t + since) : null), { fade: Math.min(0.06, wind * 0.6), out: 0.16, legs });
    return this.cutting;
  }
  /** The weapon stays raised until the next strike replaces it. */
  hold(name) { this.stop(); this.raised = this.anim.add(MOVES[name].clip, () => MOVES[name].at[1], { fade: 0.12, legs: 0.35 }); }
  stop() { this.dazed = this.landing = 0; for (const l of this.anim.stack) if (!l.keep) l.leaving = true; }
  play(clip, from, to, time, options) { return this.anim.add(clip, once(from, to, time), options); }
  roll(time = 0.56) { this.stop(); this.play('Roll', 0.08, 1.12, time, { fade: 0.04, out: 0.14 }); }
  slide(time) { this.stop(); const { duration } = this.anim.clips.Slide_Loop; this.anim.add('Slide_Loop', (t) => (t < time ? t % duration : null), { fade: 0.07, out: 0.18 }); }
  guard() { this.stop(); this.raised = this.anim.add('Sword_Block', (t) => Math.min(0.35, t * 3), { fade: 0.08, legs: 0.4 }); }
  mount() { this.play('Jump_Start', 0.25, 0.95, 0.4, { fade: 0.06, out: 0.2 }); }
  flinch(strong) { this.stop(); this.play(strong ? 'Hit_Head' : 'Hit_Chest', 0, strong ? 0.43 : 0.33, 0.34, { fade: 0.03, out: 0.12, legs: 0.5 }); }
  /** Knocked through the air, over the shoulder and back on his feet. */
  thrown() {
    this.stop();
    this.play('Hit_Knockback', 0, 0.6, 0.3, { fade: 0.03, out: 0.1 });
    this.landing = 0.28;
  }
  /** Off his feet, flat on the ground, and up again just before he can fight. */
  stagger(time) {
    this.stop();
    this.anim.add('Hit_Knockback', (t) => (t < time - GET_UP ? 0.1 + 0.73 * Math.min(1, t / 0.5) : null), { fade: 0.04, out: 0.12 });
    this.dazed = time - GET_UP;
  }
  fall(ground) {
    this.stop();
    this.fallen = true;
    this.floor = ground;
  }
  rise(time) { this.stand(); this.play('LayToIdle', 0, 1.5, time, { fade: 0.001, out: 0.25 }); }
  stand() {
    this.doll?.restore();
    this.doll = this.fallen = this.impact = null;
  }
  /** A blow is felt at once, before anybody has decided what it did. */
  shove(dx, dz, power, flash = 0.5 + power * 0.06) {
    this.impact = { dx, dz, power };
    // Into the body's own frame.
    const a = this.group.rotation.y, s = Math.sin(a), c = Math.cos(a);
    this.leanV.x += (dx * c - dz * s) * power;
    this.leanV.y += (dx * s + dz * c) * power;
    this.flash = Math.max(this.flash, Math.min(1, flash));
  }

  // ---------- every frame ----------

  /**
   * speed along `heading` (world angle) while the body looks at `face`.
   * aim: 0..1 how much the arms point the gun. twist: extra turn of the torso, for riders.
   */
  update(dt, { speed = 0, heading = null, face = 0, aim = 0, twist = 0, sneaking = false } = {}) {
    if (this.fallen) {
      this.doll ??= ragdoll(this, this.floor, this.impact);
      this.doll.update(dt);
      this.material.emissive.setScalar(0);
      return;
    }
    const { base } = this.anim, { idle, walk, jog, sprint } = this.names, ride = this.saddled, foot = 1 - ride, size = this.scale;
    // Legs go where the body goes: hips turn up to a right angle, beyond that the feet walk backwards.
    let turn = heading === null || speed < 0.4 || this.fallen ? 0 : wrap(heading - face);
    const reverse = Math.abs(turn) > (this.back ? 1.45 : 1.9);
    this.back = reverse;
    if (reverse) turn = wrap(turn + Math.PI);
    this.legs += wrap(turn * foot - this.legs) * ease(14, dt);
    const pace = speed / size, way = reverse ? -1 : 1;
    const run = smooth(1.9, 3.4, pace), still = 1 - smooth(0.1, 0.9, pace), fast = smooth(5.0, 6.2, pace) * 0.5;
    const rate = (name, v, least) => base[name].parts.forEach((a) => a.setEffectiveTimeScale(Math.max(least, v) * way));
    rate(walk, pace / 1.45, 0.5);
    if (jog !== walk) rate(jog, pace / 4.4, 0.7);
    if (sprint !== jog) rate(sprint, pace / 6.6, 0.7);
    const gaits = { Driving_Loop: ride };
    const give = (name, k) => (gaits[name] = (gaits[name] ?? 0) + k * foot);
    if (sneaking) {
      if (!base.Crouch_Idle_Loop) {
        this.anim.gait('Crouch_Idle_Loop');
        this.anim.gait('Crouch_Fwd_Loop');
      }
      rate('Crouch_Fwd_Loop', pace / 1.65, .5);
      give('Crouch_Idle_Loop', still);
      give('Crouch_Fwd_Loop', 1 - still);
    } else {
      give(idle, still);
      give(walk, (1 - still) * (1 - run));
      give(jog, (1 - still) * run * (1 - fast));
      give(sprint, (1 - still) * run * fast);
    }

    this.aiming += (aim - this.aiming) * ease(aim > this.aiming ? 30 : 9, dt);
    if (this.aiming > 0.02 && !this.gunpoint) this.gunpoint = this.anim.add('Pistol_Aim_Neutral', () => 0.1, { fade: 0.05, out: 0.2, legs: 0 });
    if (this.gunpoint) {
      const top = this.anim.stack.indexOf(this.gunpoint);
      if (this.aiming < 0.02 || top < 0) { this.gunpoint.leaving = true; this.gunpoint = null; }
    }
    if (this.landing > 0 && (this.landing -= dt) <= 0) this.play('Roll', 0.66, 1.12, 0.3, { fade: 0.1, out: 0.14 });
    if (this.dazed > 0 && (this.dazed -= dt) <= 0) this.play('LayToIdle', 0, 1.5, GET_UP, { fade: 0.001, out: 0.2 });

    // The mixer writes only what has changed, so a bone at rest would keep every turn we gave it.
    for (const [bone, was] of this.bent) bone.quaternion.copy(was);
    this.bent.clear();
    this.anim.update(dt, gaits);

    this.root.rotation.y = this.legs;
    if (Math.abs(this.legs) > 0.01 || Math.abs(twist) > 0.01) this.turnTorso(twist - this.legs);
    if (ride > 0.01) this.straddle(ride);
    this.sway(dt);
    this.flash = Math.max(0, this.flash - dt * 7);
    this.material.emissive.setScalar(this.flash * this.flash * FLASH);
  }

  /** Turns everything above the hips about the vertical, spread over the spine. */
  turnTorso(angle) {
    for (const [name, share] of [['spine_01', 0.4], ['spine_02', 0.35], ['spine_03', 0.25]]) this.turnBone(name, Q3.setFromAxisAngle(UP, angle * share));
  }

  bend(bone) { if (!this.bent.has(bone)) this.bent.set(bone, bone.quaternion.clone()); }

  /** Turns a bone by a rotation given in the body's upright frame. */
  turnBone(name, turn) {
    const bone = this.bones[name];
    this.bend(bone);
    this.group.updateWorldMatrix(true, false);
    bone.parent.updateWorldMatrix(true, false);
    const parent = this.group.getWorldQuaternion(Q2).invert().multiply(bone.parent.getWorldQuaternion(Q));
    bone.quaternion.premultiply(Q.copy(parent).invert().multiply(turn).multiply(parent));
  }

  /** A blow bends the spine and it springs back. */
  sway(dt) {
    const steps = Math.max(1, Math.ceil(dt / 0.012)), h = dt / steps;
    for (let i = 0; i < steps; i++) {
      this.leanV.addScaledVector(this.lean, -260 * h).multiplyScalar(Math.max(0, 1 - 15 * h));
      this.lean.addScaledVector(this.leanV, h);
    }
    if (this.lean.lengthSq() < 1e-5) return;
    const x = clamp(this.lean.y, -0.8, 0.8), z = clamp(-this.lean.x, -0.8, 0.8);
    this.turnBone('spine_01', Q3.setFromEuler(E.set(x * 0.5, 0, z * 0.5)));
    this.turnBone('spine_03', Q3.setFromEuler(E.set(x * 0.5, 0, z * 0.5)));
    this.turnBone('neck_01', Q3.setFromEuler(E.set(x * 0.4, 0, z * 0.4)));
  }

  /** The seated clip is made for a chair; spread and lower the legs around a horse. */
  straddle(k) {
    for (const name in RIDE) this.turnBone(name, Q3.identity().slerp(RIDE[name], k));
  }

  /** Puts the hips on the saddle and lets the body follow the horse. */
  sit(horse, k, from) {
    const seat = horse.seat(V), hips = this.root.worldToLocal(this.bones.pelvis.getWorldPosition(V2));
    const up = V3.copy(UP).applyQuaternion(horse.group.quaternion);
    const goal = seat.addScaledVector(up, SEAT - hips.y);
    if (k < 1) {
      this.group.position.lerpVectors(from, goal, k);
      this.group.position.y += Math.sin(k * Math.PI) * 0.55;
    } else this.group.position.copy(goal);
    this.group.quaternion.slerp(horse.group.quaternion, k);
  }

  /** World position of a point on something carried. */
  tip(key, local, out) {
    const { mesh } = this.held[key];
    mesh.updateWorldMatrix(true, false);
    return out.copy(local).applyMatrix4(mesh.matrixWorld);
  }

  /** Draws the edge of a carried blade into its trail. from: where along the blade the ribbon begins. */
  smear(trail, key, local, from) {
    const tip = this.tip(key, local, V), root = this.held[key].mesh.getWorldPosition(V2).lerp(tip, from);
    trail.push(root, tip, this.bones.spine_03.getWorldPosition(V3));
  }

  /** Bends an arm so that the hand reaches a world point: for weapons held with both hands. */
  reach(side, goal, k = 1) {
    const upper = this.bones[`upperarm_${side}`], lower = this.bones[`lowerarm_${side}`], hand = this.bones[`hand_${side}`];
    this.bend(upper);
    this.bend(lower);
    upper.updateWorldMatrix(true, true);
    for (let i = 0; i < 2; i++) for (const bone of [lower, upper]) {
      const from = bone.getWorldPosition(V), at = hand.getWorldPosition(V2).sub(from).normalize(), to = V3.copy(goal).sub(from).normalize();
      const turn = Q3.setFromUnitVectors(at, to);
      if (k < 1) turn.slerp(Q.identity(), 1 - k);
      const parent = bone.parent.getWorldQuaternion(Q2);
      bone.quaternion.premultiply(Q.copy(parent).invert().multiply(turn).multiply(parent));
      bone.updateWorldMatrix(false, true);
    }
  }

  dispose() {
    this.anim.mixer.stopAllAction();
    this.material.dispose();
    this.group.removeFromParent();
  }
}

/** Where weapons rest when they are not in the hand. Positions are in the bone's own frame. */
const lay = (x, y, z) => new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z));
export const STOWED = {
  back: { bone: 'spine_03', at: [0.02, 0.06, -0.17], turn: lay(0, 0, 2.55) },
  back2: { bone: 'spine_03', at: [-0.05, -0.05, -0.2], turn: lay(-1.35, 0.35, 0) },
  side: { bone: 'pelvis', at: [0.19, 0.04, 0.0], turn: lay(-2.5, 0, 0) },
  hip: { bone: 'pelvis', at: [-0.19, 0.0, 0.03], turn: lay(1.75, 0, 0) },
  hip2: { bone: 'pelvis', at: [0.19, 0.0, 0.03], turn: lay(1.75, 0, 0) },
};

/** A mesh for a weapon built by arms.js. */
export function weaponMesh({ geometry, glow }, color) {
  const mesh = new THREE.Mesh(geometry, weaponMaterial);
  mesh.castShadow = true;
  if (glow && color) mesh.add(new THREE.Mesh(glow, new THREE.MeshBasicMaterial({ color, toneMapped: false })));
  return mesh;
}

const GALLOP_BEATS = [[.05, .86], [.22, .62], [.4, .73], [.62, 1]];
const WALK_BEATS = [[.1, .95], [.35, .76], [.6, 1], [.85, .79]];

/** Four legs: the horse, and the coyote. */
export class Horse {
  constructor(models) {
    const { root, bones } = body(models.horse.scene, lively());
    root.scale.setScalar(HORSE_SCALE);
    this.horse = root;
    this.group = new THREE.Group();
    this.group.rotation.order = 'YXZ';
    this.group.add(root);
    this.bones = bones;
    this.anim = new Layers(root, models.horse.clips);
    for (const n of ['Idle', 'Idle_2', 'Idle_Headlow', 'Eating', 'Walk', 'Gallop']) this.anim.gait(n);
    this.mood = 'Idle';
    this.patience = 5;
    this.pitch = 0;
    this.beat = 0;
    this.onHoof = null;
  }

  select(kind) {
    if (this.kind === kind) return;
    this.kind = kind;
    if (this.pet) this.group.remove(this.pet.group);
    this.pet = kind === 'panther' ? panther() : kind === 'raccoon' ? raccoon() : null;
    if (this.pet) this.group.add(this.pet.group);
    this.horse.visible = !this.pet;
  }

  seat(out) { return this.horse.visible ? this.bones.Torso2.getWorldPosition(out) : this.pet.seat(out); }

  update(dt, h, ground) {
    const { base } = this.anim, v = h.v, idle = 1 - smooth(0.15, 1.1, v), gallop = smooth(2.4, 5, v);
    if ((this.patience -= dt) < 0) {
      this.patience = 4 + Math.random() * 7;
      this.mood = h.tired ? 'Idle_Headlow' : ['Idle', 'Idle_2', 'Eating'][(Math.random() * 3) | 0];
    }
    const pace = v < HORSE.gallop ? 0.62 + 0.5 * (v / HORSE.gallop) : 1.12 + (v - HORSE.gallop) * 0.045;
    base.Walk.parts[0].setEffectiveTimeScale(Math.max(0.6, v / 1.75));
    base.Gallop.parts[0].setEffectiveTimeScale(pace);
    const jump = h.jump;
    if (this.horse.visible && jump && !this.jumping) {
      this.anim.add('Gallop_Jump', () => h.jump ? 0.18 + 1.14 * (1 - h.jump / HORSE.jump) : null,
        { fade: 0.09, out: 0.09 });
    }
    this.jumping = jump > 0;
    if (this.horse.visible) this.anim.update(dt, { [this.mood]: idle, Walk: (1 - idle) * (1 - gallop), Gallop: (1 - idle) * gallop });

    // Stand on the slope, lean into turns, sit back on the haunches in a skid.
    const s = Math.sin(h.face), c = Math.cos(h.face), y = ground(h.x, h.z);
    const slope = Math.atan2(ground(h.x + s, h.z + c) - ground(h.x - s, h.z - c), 2);
    // Up on the hind legs the weight goes back at once and comes down with a stamp.
    const up = h.rear > 0 ? Math.sin(Math.PI * Math.min(1, (0.95 - h.rear) / 0.95)) : 0;
    this.pitch += ((h.skid ? -0.2 : 0) - 0.95 * up - slope - this.pitch) * ease(up ? 16 : 9, dt);
    if (this.up > 0 && !(h.rear > 0)) this.onHoof?.(h, !this.horse.visible, 1.35);
    this.up = h.rear;
    const air = mountAir(h);
    // Both saddles follow the same arc. Gallop_Jump supplies part of the lift in the horse rig.
    const arc = 4 * air * (1 - air), paw = !this.horse.visible;
    const lift = 1.15 * arc - (paw ? 0 : 0.6 * arc);
    this.group.position.set(h.x, y + lift, h.z);
    this.group.rotation.set(this.pitch, h.face, -h.lean);
    if (this.flying && air === 1) this.onHoof?.(h, paw, 1.35);
    this.flying = air > 0 && air < 1;

    if (paw) {
      const accent = this.pet.animate(dt, v, air);
      if (!jump && accent && v > .6) this.onHoof?.(h, true, accent);
      return;
    }
    if (jump) { this.lastGait = null; return; }
    // Four hoof beats per stride.
    const lead = gallop > 0.5 ? base.Gallop : base.Walk, phase = lead.parts[0].time / lead.duration;
    // Switching clips is not a loop wrap. Never stack missed impacts in one frame.
    if (v > .6 && lead === this.lastGait) {
      const beats = gallop > .5 ? GALLOP_BEATS : WALK_BEATS;
      for (const [at, accent] of beats) {
        const crossed = this.beat <= phase ? at > this.beat && at <= phase : at > this.beat || at <= phase;
        if (crossed) { this.onHoof?.(h, false, accent); break; }
      }
    }
    this.lastGait = lead;
    this.beat = phase;
  }
}

const COYOTE = 0.36;
export class Coyote {
  constructor(models) {
    this.material = lively(1.9, 2.2);
    const { root, bones } = body(models.coyote.scene, this.material);
    root.scale.setScalar(COYOTE);
    this.group = new THREE.Group();
    this.group.add(root);
    this.root = root;
    this.bones = bones;
    this.anim = new Layers(root, models.coyote.clips);
    for (const n of ['Idle', 'Walk', 'Gallop']) this.anim.gait(n);
    this.flash = 0;
    this.push = new THREE.Vector3();
  }
  strike(name, wind, cut, rest, { since = 0 } = {}) {
    const move = BODY_MOVES.bite, end = wind + cut + rest;
    this.anim.add('Attack', (t) => (t + since < end ? clipTime(move, wind, cut, rest, t + since) : null), { fade: 0.06, out: 0.16 });
    this.spring = { t: since, wind, cut };
  }
  /** Sinks back on its haunches before the bite, then flies. That crouch is the whole warning one gets. */
  coil(dt) {
    const s = this.spring;
    if (!s) return;
    s.t += dt;
    const up = smooth(0, s.wind * 0.6, s.t), fly = clamp((s.t - s.wind) / s.cut, 0, 1);
    const back = s.t < s.wind ? up : Math.max(0, 1 - fly * 4), air = Math.sin(fly * Math.PI);
    this.root.position.z -= 0.34 * back;
    this.root.position.y += 0.34 * air - 0.05 * back;
    this.root.rotation.x = 0.2 * back - 0.4 * air * (1 - fly);
    if (fly >= 1) { this.spring = null; this.root.rotation.x = 0; }
  }
  flinch() { this.stop(); this.anim.add(Math.random() < 0.5 ? 'Idle_HitReact_Left' : 'Idle_HitReact_Right', once(0, 0.6, 0.32), { fade: 0.03, out: 0.12 }); }
  stagger(time) { this.stop(); this.anim.add('Death', (t) => (t > time ? null : 0.9 * Math.min(1, t / 0.4, (time - t) / 0.45)), { fade: 0.05, out: 0.15 }); }
  fall() { this.stop(); this.fallen = this.anim.add('Death', stay(0, 0.98, 0.75), { fade: 0.05, keep: true }); }
  stop() { this.spring = null; this.root.rotation.x = 0; for (const l of this.anim.stack) if (!l.keep) l.leaving = true; }
  shove(dx, dz, power) {
    this.push.set(dx, 0.4, dz).multiplyScalar(power * 0.02);
    this.flash = 1;
  }
  update(dt, { speed = 0 } = {}) {
    const { base } = this.anim, idle = 1 - smooth(0.15, 0.9, speed), gallop = smooth(2.6, 4.4, speed);
    base.Walk.parts[0].setEffectiveTimeScale(Math.max(0.6, speed / 1.2));
    base.Gallop.parts[0].setEffectiveTimeScale(Math.max(0.7, speed / 6));
    this.anim.update(dt, { Idle: idle, Walk: (1 - idle) * (1 - gallop), Gallop: (1 - idle) * gallop });
    this.push.multiplyScalar(Math.max(0, 1 - 14 * dt));
    this.root.position.copy(this.push).applyAxisAngle(UP, -this.group.rotation.y);
    this.coil(dt);
    this.flash = Math.max(0, this.flash - dt * 7);
    this.material.emissive.setScalar(this.flash * this.flash * FLASH);
  }
  dispose() {
    this.anim.mixer.stopAllAction();
    this.material.dispose();
    this.group.removeFromParent();
  }
}
