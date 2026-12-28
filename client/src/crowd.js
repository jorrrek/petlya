// The other players: their bodies, horses and deeds, a tenth of a second in the past.
import * as THREE from 'three';
import { GUNS } from '../../shared/arsenal.js';
import { HORSE, newHorse, wrap } from '../../shared/move.js';
import { SKILLS, stepFlying } from '../../shared/skills.js';
import { clamp } from '../../shared/world.js';
import { HERO_LIGHT, Horse, Person } from './actors.js';
import { arm } from './outfit.js';

const A = new THREE.Vector3();

/** game: { kit, scene, net, fx, audio, ui, eye, ear, hoof, height, motes } */
export function createCrowd({ knell, noose, wonders, auras, kit, scene, fx, audio, ui, eye, ear, hoof, height }) {
  const all = new Map();

  const DEEDS = {
    swing(o, near, move, wind, cut, rest, type, heavy) {
      o.hero.strike(move, wind, cut, rest);
      o.cut = { t: 0, from: wind, to: wind + cut + 0.06 };
      audio.swing({ type, heavy, ...near });
    },
    guard(o) { o.hero.guard(); },
    charm(o, near, id, x, z, r, el, tx, tz) { wonders.charm({ id, x, z, r, el: el || null, tx, tz, dx: tx, dz: tz }, false); },
    field(o, near, x, z, r, left, el) { wonders.field({ x, z, r, left, el }); },
    raven(o, near, goal) { wonders.raven(o.hero.group.position, goal || null, false); },
    slide(o, near) { o.hero.slide(SKILLS.pistols.dash); audio.roll(near); },
    kicked(o) { o.hero.thrown(); },
    throw(o, near, dx, dz, far) {
      const { x, z } = o.hero.group.position;
      Object.assign(o.axe, { flying: { x, z, dx, dz, far, gone: 0, home: false, hit: new Set() }, spin: 0 });
      audio.swing({ type: 'axe', heavy: 0.7, ...near });
    },
    charge(o, near, move) { o.hero.hold(move); },
    shot(o, near, dx, dz, end, element, type, size) {
      if (!GUNS[type]) return;
      const p = o.hero.tip('gun', o.gear.gun.tip, A), at = { x: p.x, y: p.y, z: p.z };
      fx.muzzle({ ...at, dx, dz, size, element });
      fx.tracer({ ...at, tx: at.x + dx * end, ty: height(at.x + dx * end, at.z + dz * end) + 1.1, tz: at.z + dz * end, width: size * 0.7, element });
      o.hero.play('Pistol_Shoot', 0.02, 0.4, 0.3, { fade: 0.02, out: 0.1, legs: 0 });
      audio.shot({ type, ...near });
    },
    reload(o, near, time) { o.hero.play('Pistol_Reload', 0, 1.67, Math.min(4, Math.max(0.3, time || 1)), { fade: 0.12, legs: 0 }); audio.draw(near); },
    roll(o, near) { o.hero.roll(); audio.roll(near); },
    heal(o, near) { o.hero.play('Consume', 0, 1.33, 0.9, { fade: 0.12, legs: 0 }); audio.heal(near); },
    hurt(o, near, dx, dz, thrown) {
      const { x, y, z } = o.hero.group.position;
      fx.blood({ x, y: y + 1.2, z, dx, dz, power: thrown ? 1 : 0.5 });
      o.hero.shove(dx, dz, 5);
      if (thrown) o.hero.thrown(); else o.hero.flinch(false);
      audio.hurt({ heavy: thrown, ...near });
    },
    knell() { knell(); },
    raise(o, near, time) { o.hero.play('Fixing_Kneeling', 0.4, 0.4 + time, time, { fade: 0.2, out: 0.25 }); },
    rear(o, near) { o.h.rear = 0.95; audio.neigh(near); },
    whistle(o, near) { audio.whistle(near); },
    mount(o) { o.hero.mount(); },
  };

  return {
    all,
    enter(p) {
      const hero = new Person(kit[p.body === 'f' ? 'heroF' : 'heroM'].scene, kit.human, HERO_LIGHT), horse = new Horse(kit);
      const o = { id: p.id, name: p.name, hero, horse, gear: arm(hero, p.build, auras), h: newHorse(0, 0), sat: 0, from: new THREE.Vector3(), cut: null, trail: null, axe: { flying: null, spin: 0 } };
      horse.select(p.mount);
      horse.onHoof = hoof(false);
      hero.group.visible = horse.group.visible = false;
      scene.add(hero.group, horse.group);
      all.set(p.id, o);
    },
    leave(id) {
      const o = all.get(id);
      if (!o) return;
      o.trail?.end();
      o.gear.dispose();
      o.hero.dispose();
      scene.remove(o.horse.group);
      all.delete(id);
      ui.dropLabel(id);
    },
    gear(id, build) {
      const o = all.get(id);
      if (!o) return;
      o.gear.dispose();
      o.gear = arm(o.hero, build, auras);
    },
    deed(id, [name, ...args]) {
      const o = all.get(id);
      if (o?.hero.group.visible) DEEDS[name]?.(o, ear(o.hero.group.position.x, o.hero.group.position.z), ...args);
    },
    update(dt, net, me) {
      for (const [id, o] of all) {
        const s = net.sample(net.others.get(id));
        if (!s) continue;
        const { hero, h } = o;
        hero.group.visible = o.horse.group.visible = true;
        const turn = dt > 0 ? wrap(s.hface - h.face) / dt : 0;
        h.lean += (clamp(turn * s.hv * 0.02, -0.3, 0.3) - h.lean) * (1 - Math.exp(-7 * dt));
        Object.assign(h, { x: s.hx, z: s.hz, face: s.hface, v: s.hv, jump: Math.min(HORSE.jump, Math.max(0, s.jump)) });
        h.rear = Math.max(0, (h.rear ?? 0) - dt);
        o.horse.update(dt, h, height);
        if (s.riding && o.sat === 0) o.from.copy(hero.group.position);
        o.sat = s.riding ? Math.min(1, o.sat + dt / 0.42) : 0;
        hero.saddled += ((s.riding ? 1 : 0) - hero.saddled) * (1 - Math.exp(-14 * dt));
        if (s.stance === 1 && !hero.fallen) hero.fall(height);
        else if (s.stance !== 1 && hero.fallen) hero.rise(0.7);
        o.gear.hold(s.hand);
        const aim = s.hand === 'gun' && s.stance === 3 ? 1 : 0;
        if (s.riding) {
          o.horse.group.updateMatrixWorld(true);
          hero.update(dt, { aim, twist: clamp(wrap(s.face - s.hface), -2.1, 2.1) });
          hero.sit(o.horse, o.sat, o.from);
        } else {
          hero.update(dt, { sneaking: s.sneaking, speed: s.speed, heading: s.heading, face: s.face, aim });
          // Hanging in the noose, or just let out of it.
          const y = height(s.x, s.z), neck = s.stance === 4 ? noose(id) : null;
          if (neck) o.lift = Math.max(0, neck.y - 1.5 - y); else if (o.lift > 0) o.lift = Math.max(0, o.lift - (o.drop = (o.drop ?? 0) + 24 * dt) * dt); else o.drop = 0;
          if (neck) hero.group.position.set(neck.x, y + o.lift, neck.z); else hero.group.position.set(s.x, y + (o.lift ?? 0), s.z);
          hero.group.rotation.set(0, s.face, 0);
        }
        o.gear.support(!s.riding && s.stance !== 1);
        this.trail(o, dt);
        if (o.axe.flying) {
          stepFlying(o.axe, s, [], dt, () => o.gear.caught());
          const a = o.axe.flying;
          if (a) o.gear.fly(scene, { x: a.x, y: height(a.x, a.z) + 1.15, z: a.z }, Math.atan2(a.dx, a.dz), (o.axe.spin += dt * 24));
        }
        const at = eye.screen(A.copy(hero.group.position).setY(hero.group.position.y + 2.25));
        ui.label(id, o.name, at.x, at.y, at.seen && Math.hypot(s.x - me.x, s.z - me.z) < 60);
      }
    },
    trail(o, dt) {
      if (o.cut && (o.cut.t += dt) >= o.cut.from) {
        o.trail ??= fx.trail({ element: 'plain', width: 1 });
        o.hero.smear(o.trail, 'blade', o.gear.blade.tip, 0.35);
      }
      if (o.cut && o.cut.t > o.cut.to) { o.trail?.end(); o.trail = o.cut = null; }
    },
  };
}
