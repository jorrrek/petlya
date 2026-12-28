// Your own body: turns presses into the rules of fighter.js, and what the rules say into picture, sound and news for the others.
import * as THREE from 'three';
import { BLADES, GUNS, HEAL } from '../../shared/arsenal.js';
import { Danger } from '../../shared/danger.js';
import { createSight } from './sight.js';
import { killed } from '../../shared/charms.js';
import { MERCY } from '../../shared/mercy.js';
import { ceiling, dress, hangUp, letDown, newFighter, raised, reacted, stepFighter, takeBlow } from '../../shared/fighter.js';
import { BELL, partHit } from '../../shared/hangman.js';
import { SKILLS } from '../../shared/skills.js';
import { FOOT, HORSE, callHorse, jumpMount, newFoot, newHorse, startRoll, wrap } from '../../shared/move.js';
import { Guide } from '../../shared/nav.js';
import { idleSteed, newMind, rideSteed } from '../../shared/steed.js';
import { ACT } from '../../shared/act.js';
import { CURSED_Z, EDGE, PLACES, clamp, collide } from '../../shared/world.js';
import { ELEMENTS } from './fx.js';
import { HERO_LIGHT, Person } from './actors.js';
import { arm } from './outfit.js';

const GUN_NAMES = { revolver: 'Револьвер', pistols: 'Пара', sawnoff: 'Обрез', musket: 'Мушкет' };
const HEIGHT = 1.75, SADDLE = 2.5; // how high the head is, for blades that pass above it
const NOTHING = { x: 0, z: 0 };
const SCARY = { coyote: 0.7, gunman: 0.4, cutter: 0.6, dead: 1, brute: 1.7, hangman: 2.8, rider: 0.4, raider: 0.4 }; // to a horse
const A = new THREE.Vector3(), B = new THREE.Vector3();

/** game: { kit, scene, sex, build, input, audio, fx, ui, net, foes, eye, motes, height, horse, dust } */
export function createPlayer(game) {
  const { kit, scene, input, audio, fx, ui, foes, eye, motes, height, horse } = game;
  const me = newFoot(PLACES.town.x, PLACES.town.z), steed = newHorse(PLACES.town.x + 3, PLACES.town.z), guide = new Guide(HORSE.radius + 0.05), mind = newMind(), pasture = { x: steed.x, z: steed.z }, threats = [];
  const hero = new Person(kit[game.sex === 'f' ? 'heroF' : 'heroM'].scene, kit.human, HERO_LIGHT), danger = new Danger(), f = newFighter(game.build);
  let gear = arm(hero, game.build, game.auras);
  scene.add(hero.group, horse.group);
  const sight = createSight(eye, input);
  const leap = new THREE.Vector3(), timers = [], incoming = new Map();
  let mode = 'foot'; // foot | mounting | riding
  let mounting = 0, called = 0, stride = 0, trail = null, edge = null, aimed = 0, dying = 0, calm = 0, spin = 0, idle = 0;
  let snared = null, lift = 0, fallV = 0; // whose rope is round the neck; how far the feet are off the ground

  const after = (delay, run) => timers.push({ delay, run });
  const here = (y = 1.2) => ({ x: me.x, y: height(me.x, me.z) + y + (mode === 'foot' ? 0 : 0.9), z: me.z });

  // ---------- what the rules say ----------

  const HANDLERS = {
    swing(e) {
      hero.strike(e.move, e.wind, e.cut, e.rest);
      edge = { t: 0, from: e.wind - 0.03, to: e.wind + e.cut + 0.07, wide: e.heavy ? 1.5 : 1 };
      game.net.deed('swing', e.move, e.wind, e.cut, e.rest, f.build.blade.type, e.heavy ? 1 : 0);
      after(Math.max(0, e.wind - 0.05), () => audio.swing({ type: f.build.blade.type, heavy: e.heavy ? 0.4 + 0.6 * e.power : 0 }));
    },
    held(e) { hero.hold(e.move); },
    charge(e) { hero.hold(e.move); game.net.deed('charge', e.move); },
    load(e) { for (let i = 0; i < Math.min(e.n, 6); i++) after(0.05 + i * 0.07, () => audio.load({ near: 1 })); },
    hit(e) {
      if (e.foe.rival) return duel(e);
      if (e.foe.duel) return game.duel.strike(e);
      const foe = foes.get(e.foe.id);
      if (!foe) return;
      const part = foe.boss ? partHit(e.foe, e.hit, e.dx, e.dz, foe.boss.broken) : undefined;
      if (e.hit.by === 'charm') return smitten(foe, e, part);
      const blade = e.hit.by === 'blade', w = blade ? BLADES[f.build.blade.type] : null, g = GUNS[f.build.gun.type], el = f.build[e.hit.by].el, heavy = blade ? e.hit.charge !== null : e.hit.aimed || !!g.heavy;
      const power = blade ? (w.stop / 0.1) * (heavy ? 1.4 : 1) : 0.4 + (e.hit.hot ? 0.15 : 0) + (heavy ? 0.4 : 0) + (g.heavy ? 0.4 : 0);
      const at = part ? spotOn(foe, part, e) : { x: foe.x - e.dx * foe.k.r * 0.7, y: height(foe.x, foe.z) + Math.min(foe.k.h * 0.62, 1.5), z: foe.z - e.dz * foe.k.r * 0.7 };
      // A blade draws blood sideways, along its own path.
      const dx = e.dx - e.dz * 0.7 * e.side, dz = e.dz + e.dx * 0.7 * e.side, l = Math.hypot(dx, dz);
      if (part === 'gallows' || part === 'rope') fx.chips({ ...at, dx: -e.dx, dz: -e.dz, kind: 'wood' }); else fx.blood({ ...at, dx: dx / l, dz: dz / l, power });
      if (el) { fx.impact({ ...at, dx: e.dx, dz: e.dz, element: el, power }); audio.mark(el); }
      foe.body.shove(e.dx, e.dz, 2.5 + power * 5);
      audio.hit({ type: blade ? f.build.blade.type : 'knife', heavy: heavy ? 1 : 0, on: foes.sound(foe.kind) });
      if (blade) eye.kick(dx / l, dz / l, 0.05 + 0.09 * power);
      if (e.hit.back) eye.punch(0.6);
      game.net.send({ t: 'hit', f: foe.id, h: e.hit, dx: e.dx, dz: e.dz, p: part });
    },
    // ----- the noose -----
    hung() {
      if (mode !== 'foot') unseat();
      hero.stop();
      hero.play('Jump_Loop', 0, 0.8, 0.8, { fade: 0.15, legs: 1 });
      eye.shake(0.6);
      ui.hint(f.drum.length ? 'Стреляй: пуля режет верёвку' : 'Патронов нет. Дёргайся: жми удар');
      audio.breath();
    },
    struggle() { hero.shove(Math.random() - 0.5, Math.random() - 0.5, 9, 0); audio.noose?.('struggle', { near: 1 }); },
    loose({ how }) {
      ui.hint(null);
      if (how === 'shot') {
        audio.shot({ type: f.build.gun.type, aimed: true });
        const from = hero.tip('gun', gear.gun.tip, A);
        fx.muzzle({ x: from.x, y: from.y, z: from.z, dx: 0, dz: -1, size: 1, element: 'plain' });
        eye.punch(1);
      }
      if (how !== 'friend' && snared !== null) game.net.send({ t: 'loose', f: snared, how });
      snared = null;
    },
    // ----- the rules of the weapons -----
    charm(e) { game.wonders.charm(e, true); },
    field(e) { game.wonders.field(e); game.net.deed('field', e.x, e.z, e.r, e.left, e.el); },
    raven({ goal }) { game.wonders.raven(me, goal); game.net.deed('raven', goal ?? 0); },
    peck({ goal }) { game.wonders.peck(goal); },
    drink({ x, z }) { fx.blood({ x, y: height(x, z) + 1.2, z, dx: me.x - x, dz: me.z - z, power: 0.4 }); audio.heal({ near: 0.5 }); },
    toll() { ui.sting({ dx: 0, dz: 0, power: 0.35 }); audio.heart(0.9); },
    free() { audio.steady(); },
    doom({ time }) { ui.say(`Отсрочка: убей за ${time} секунд`); audio.down(); eye.shake(0.6); },
    spared() { ui.say('Ещё нет'); audio.sharp(); eye.punch(1); },
    steady() { audio.steady(); if (!f.focus) eye.punch(0.5); },
    shot(e) {
      me.sneaking = false;
      const g = GUNS[e.type], from = hero.tip('gun', gear.gun.tip, A), size = { revolver: 1, pistols: 0.7, sawnoff: 2, musket: 2.6 }[e.type] * (e.aimed ? 1.3 : 1) * (e.hot ? 1.2 : 0.85), element = e.hot ? e.el ?? 'fire' : 'plain';
      const p = { x: from.x, y: from.y, z: from.z };
      fx.muzzle({ ...p, dx: e.dx, dz: e.dz, size, element });
      const lines = g.cone ? [-0.24, -0.12, 0, 0.12, 0.24] : [0];
      for (const off of lines) {
        const a = Math.atan2(e.dx, e.dz) + off, far = g.cone ? g.range : e.end, tx = me.x + Math.sin(a) * far, tz = me.z + Math.cos(a) * far;
        fx.tracer({ ...p, tx, ty: height(tx, tz) + 1.1, tz, width: size * 0.7, element });
      }
      if (e.wall) {
        const x = me.x + e.dx * e.end, z = me.z + e.dz * e.end;
        after(e.end / 90, () => { fx.chips({ x, y: height(x, z) + 1.2, z, dx: -e.dx, dz: -e.dz, kind: 'wood' }); audio.thud(game.ear(x, z)); });
      }
      hero.play('Pistol_Shoot', 0.02, 0.4, Math.min(0.3, g.gap), { fade: 0.02, out: 0.1, legs: 0 });
      hero.shove(-e.dx, -e.dz, size * 1.6, 0);
      eye.kick(-e.dx, -e.dz, 0.05 * size);
      audio.shot({ type: e.type, aimed: e.aimed, drawn: e.drawn });
      game.net.deed('shot', e.dx, e.dz, e.end, element, e.type, size);
    },
    roll({ tired }) {
      me.sneaking = false;
      hero.roll();
      audio.roll();
      if (tired) audio.breath();
      game.net.deed('roll');
    },
    swap({ hand }) {
      gear.hold(hand);
      if (hand === 'gun') audio.draw(); else audio.sheathe();
    },
    skill() { eye.punch(0.35); },
    guard() { hero.guard(); audio.sheathe(); game.net.deed('guard'); },
    parry(e) {
      const at = here(1.3);
      audio.sharp();
      audio.ricochet();
      fx.sparks({ x: at.x - e.dx * 0.6, y: at.y, z: at.z - e.dz * 0.6, dx: -e.dx, dz: -e.dz, power: 1 });
      eye.kick(e.dx, e.dz, 0.16);
      eye.punch(1);
      hero.shove(e.dx, e.dz, 5, 0.6);
      if (!e.met) return;
      hero.stop();
      game.net.deed('lower');
      const foe = e.shot ? null : foes.all.get(e.foe);
      if (foe) { foe.body.shove(-e.dx, -e.dz, 7); game.net.send({ t: 'hit', f: foe.id, h: { by: 'blade', parry: true }, dx: -e.dx, dz: -e.dz, p: foe.boss ? 'arm' : null }); }
    },
    lower() { hero.stop(); game.net.deed('lower'); },
    slide({ dx, dz }) { hero.slide(SKILLS.pistols.dash); audio.roll(); motes.dust(me.x, height(me.x, me.z), me.z, -dx * 2, -dz * 2, 0.8, game.dust); game.net.deed('slide'); },
    kicked() { hero.thrown(); eye.shake(0.45); game.net.deed('kicked'); },
    throw({ dx, dz, far }) { spin = 0; audio.swing({ type: 'axe', heavy: 0.7 }); game.net.deed('throw', dx, dz, far); },
    catch() { gear.caught(); audio.draw(); eye.punch(0.3); },
    heal() { hero.play('Consume', 0, 1.33, HEAL.time, { fade: 0.12, legs: 0 }); audio.heal(); game.net.deed('heal'); },
    healed() { eye.punch(0.3); },
    sharp() { audio.sharp(); eye.punch(1); hero.flash = 0.8; },
    hurt(e) {
      const at = here(1.2);
      fx.blood({ ...at, dx: e.dx, dz: e.dz, power: clamp(e.dmg / 26, 0.3, 1.2) });
      audio.hurt({ heavy: clamp(e.dmg / 30, 0.2, 1) });
      ui.sting({ dx: e.dx, dz: e.dz, power: clamp(e.dmg / 30, 0.25, 1) });
      eye.kick(e.dx, e.dz, 0.08 + e.dmg * 0.006);
      if (e.dmg > 15) eye.shake(e.dmg / 45);
      hero.shove(e.dx, e.dz, 3 + e.dmg * 0.3);
      // A heavy blow throws a rider out of the saddle.
      if (e.push > 0) { if (mode !== 'foot') unseat(); hero.thrown(); } else if (!f.act) hero.flinch(e.dmg > 12);
      game.net.deed('hurt', e.dx, e.dz, e.push > 0 ? 1 : 0);
    },
    down() {
      if (mode !== 'foot') unseat();
      hero.fall(height);
      audio.down();
      eye.shake(0.8);
      dying = 0;
      game.net.deed('down');
    },
    whizz({ side }) { audio.whizz({ near: 1 - side / 2 }); },
  };
  /** A blow at another player. What it does to him he will decide himself. */
  function duel(e) {
    const { x, y, z } = e.foe.rival.hero.group.position, blade = e.hit.by === 'blade', at = { x, y: y + 1.2, z };
    fx.blood({ ...at, dx: e.dx, dz: e.dz, power: 0.7 });
    e.foe.rival.hero.shove(e.dx, e.dz, 5);
    audio.hit({ type: blade ? f.build.blade.type : 'knife', heavy: e.hit.charge != null || e.hit.aimed ? 1 : 0, on: 'flesh' });
    if (blade) eye.kick(e.dx, e.dz, 0.1);
    game.net.send({ t: 'strike', id: e.foe.rival.id, h: e.hit, dx: e.dx, dz: e.dz });
  }
  /** People one may strike: strangers, and only beyond the line where the law ends. */
  function rivals() {
    const list = [];
    if (me.z >= CURSED_Z) return list;
    for (const o of game.crowd.all.values()) {
      const p = o.hero.group.position;
      if (!o.hero.group.visible || o.hero.fallen || p.z >= CURSED_Z || game.allied(o.id)) continue;
      list.push(Object.assign(o.target ?? (o.target = {}), { id: `p${o.id}`, rival: o, x: p.x, z: p.z, r: 0.42, face: o.hero.group.rotation.y, act: 0, hp: 1, max: 1, mark: null }));
    }
    return list;
  }
  /** The point of a big body that was struck, on the side of whoever struck. */
  function spotOn(foe, part, e) {
    const p = foe.boss.point(part, B);
    return { x: p.x - e.dx * 0.5, y: Math.min(p.y, height(p.x, p.z) + (e.hit.by === 'gun' ? 5.5 : 1.7)), z: p.z - e.dz * 0.5 };
  }
  /** A blow no hand struck. */
  function smitten(foe, e, part) {
    const at = part ? spotOn(foe, part, e) : { x: foe.x, y: height(foe.x, foe.z) + foe.k.h * 0.55, z: foe.z };
    if (e.hit.el) fx.impact({ ...at, dx: e.dx, dz: e.dz, element: e.hit.el, power: 0.5 });
    if (e.hit.id !== 'trail') { fx.blood({ ...at, dx: e.dx, dz: e.dz, power: 0.5 }); foe.body.shove(e.dx, e.dz, 3); audio.hit({ type: 'knife', heavy: 0, on: foes.sound(foe.kind), near: 0.7 }); }
    game.net.send({ t: 'hit', f: foe.id, h: e.hit, dx: e.dx, dz: e.dz, p: part });
  }
  const emit = (type, e = {}) => HANDLERS[type]?.(e);

  // ---------- the horse ----------

  /** Whatever a horse would rather keep away from. */
  function alarm() {
    threats.length = 0;
    for (const o of foes.all.values()) if (!o.hidden && !o.dead && o.act !== ACT.dead && Math.hypot(o.x - steed.x, o.z - steed.z) < 18) threats.push({ x: o.x, z: o.z, k: SCARY[o.kind] * (o.act >= ACT.strike ? 1.6 : o.awake ? 1 : 0.5) });
    return { threats, brave: f.traits.curses.has('shy') ? 0.45 : 1 };
  }
  const STEED = {
    rear() { audio.neigh(); eye.shake(0.25); game.net.deed('rear'); },
    jump() { audio.cloth?.({ near: 0.5 }); },
    blown() { ui.say(game.loot.own?.mount === 'raccoon' ? 'Полоскун выдохся.' : 'Конь выдохся.'); audio.breath(); },
  };

  function whistle() {
    audio.whistle({ near: 1 });
    game.net.deed('whistle');
    if (mode !== 'foot') return;
    called = 16;
    if (Math.hypot(steed.x - me.x, steed.z - me.z) < 62) return;
    // Too far to wait for: bring it in from just outside the picture, behind the camera if possible.
    const from = Math.random() * 0.8 - 0.4;
    for (let i = 0; i < 12; i++) {
      const a = from + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 0.5, p = { x: me.x + Math.sin(a) * 42, z: me.z + Math.cos(a) * 42 }, { x, z } = p;
      if (Math.max(Math.abs(x), Math.abs(z)) > EDGE - 4 || collide(p, HORSE.radius + 0.5)) continue;
      Object.assign(steed, { x, z, v: HORSE.gallop, face: a + Math.PI });
      break;
    }
  }

  function mount() {
    me.sneaking = false;
    mode = 'mounting';
    mounting = 0;
    leap.copy(hero.group.position);
    // A running jump keeps its speed; from a standstill the horse is caught and held.
    const run = Math.hypot(me.vx, me.vz), pushing = Math.hypot(input.move.x, input.move.z) > 0.3;
    if (run > 2 && Math.abs(wrap(Math.atan2(me.vx, me.vz) - steed.face)) > 1.4) steed.face = Math.atan2(me.vx, me.vz);
    steed.v = pushing ? Math.max(run, Math.min(steed.v, 9)) : Math.min(steed.v, 2.5);
    Object.assign(mind, { gait: pushing ? 2 : 0, way: steed.face, held: 0, loose: 0, rear: 0, veer: 0 });
    f.act = f.act === 'down' ? 'down' : null;
    hero.stop();
    hero.mount();
    audio.saddle();
    game.net.deed('mount');
  }

  function leave() {
    mode = 'foot';
    me.sneaking = false;
    const side = steed.face + Math.PI / 2;
    me.x = steed.x + Math.sin(side) * 1.25;
    me.z = steed.z + Math.cos(side) * 1.25;
    collide(me, FOOT.radius);
    me.roll = me.rest = 0;
    Object.assign(pasture, { x: me.x, z: me.z });
    hero.group.rotation.set(0, me.face, 0);
  }
  /** Thrown off: the horse bolts a little and comes back by itself. */
  function unseat() { leave(); called = 6; audio.neigh(); }
  function dismount() {
    const v = steed.v, s = Math.sin(steed.face), c = Math.cos(steed.face);
    leave();
    me.face = steed.face;
    me.vx = s * Math.min(v, FOOT.speed);
    me.vz = c * Math.min(v, FOOT.speed);
    called = v > 5 ? 8 : 0;
    if (v > 6 && startRoll(me, s, c)) { hero.roll(); audio.roll(); f.safe = 0.26; } else audio.step({ near: 1 });
    game.net.deed(v > 6 ? 'roll' : 'dismount');
  }

  // ---------- every frame ----------

  /** Where the player points: the cursor on a computer, a thumb dragged off the attack button on a phone. */
  function pointing(dt) {
    const { attack, aim } = input;
    if (input.touch) {
      aimed = attack.held && attack.dragging ? 0.2 : Math.max(0, aimed - dt);
      return aimed > 0 && Math.hypot(attack.dx, attack.dy) > 0.2 ? { x: attack.dx, z: attack.dy } : null;
    }
    if (!aim.moved) return null;
    eye.ground(aim.x, aim.y, B);
    const x = B.x - me.x, z = B.z - me.z, l = Math.hypot(x, z);
    return l > 0.4 ? { x: x / l, z: z / l } : null;
  }

  function control(dt) {
    const { x, z } = input.move, down = f.act === 'down', targets = game.duel.targets([...foes.targets(), ...rivals()]), aim = pointing(dt);
    const silentMount = mode === 'riding' && horse.kind === 'panther';
    const ableToSneak = (mode === 'foot' || silentMount) && !down && f.act !== 'hung' && f.act !== 'hurt' && me.roll <= 0;
    if (!ableToSneak || !game.net.stealth) me.sneaking = false;
    if (input.take('sneak') && !game.loot.bag.isOpen && !game.map.isOpen && !down) {
      if (!game.net.stealth) ui.say('Для скрытности нужен обновлённый сервер.');
      else if (ableToSneak) me.sneaking = !me.sneaking;
      else if (mode !== 'foot') ui.say('Сначала спешься.');
    }
    if (input.take('whistle') && !down) {
      if (mode === 'riding' && game.loot.own?.mount === 'raccoon') game.loot.market.grab();
      else whistle();
    }
    const roll = input.take('roll'), use = input.take('use');
    if (help(dt)) return;
    const mounted = mode === 'riding';
    input.setJump(mounted);
    if (mounted && roll && !down && f.act !== 'hurt' && f.act !== 'hung') { if (jumpMount(steed)) me.sneaking = false; }
    // Retain the thumb direction for the release frame, when the aimed shot actually fires.
    const thumbAim = input.touch && input.attack.dragging && (input.attack.held || f.act === 'aim' || f.act === 'raise');
    const blocked = game.map.isOpen || game.loot.bag.isOpen || game.loot.store.isOpen;
    const precise = f.hand === 'gun' && !!aim && (input.aim.right || thumbAim) && !blocked;
    const secondary = input.take('secondary') && !blocked;
    const intent = {
      x, z, aim, precise, loose: input.touch, held: input.attack.held, attack: input.take('attack'),
      roll: mode === 'foot' && roll, parry: input.take('parry') || (secondary && f.hand === 'blade'), swap: input.take('swap'), heal: input.take('heal'), skill1: input.take('skill1'), skill2: input.take('skill2'),
    };
    if (mode === 'foot') {
      stepFighter(f, me, intent, targets, dt, emit);
      const v = Math.hypot(me.vx, me.vz), gap = Math.hypot(steed.x - me.x, steed.z - me.z);
      if (called > 0) { callHorse(steed, me, guide, dt); called -= gap < 4 && v < 1 ? dt * 2 : gap < 5 ? dt * 0.5 : dt * 0.25; Object.assign(pasture, { x: me.x, z: me.z }); } else {
        if (gap < 45) Object.assign(pasture, { x: me.x, z: me.z });
        idleSteed(steed, mind, pasture, alarm(), dt);
      }
      if (me.roll <= 0 && (stride += v * dt) > 1.55) {
        stride = 0;
        audio.step({ near: me.sneaking ? .22 : 1 });
        if (v > 4) motes.dust(me.x, height(me.x, me.z), me.z, 0, 0, 0.15, game.dust);
      }
      idle = v < 0.5 ? idle + dt : 0;
      const able = !down && f.act !== 'hurt' && f.act !== 'hung' && me.roll <= 0, find = able ? game.loot.offer({ x: me.x, z: me.z, idle }) ?? (Math.hypot(me.x - BELL.x, me.z - BELL.z) < BELL.reach ? { label: 'Ударить в колокол', run: game.knell } : null) : null, near = able && gap < HORSE.reach;
      game.loot.market.hold(find?.pay && input.useHeld);
      input.setUse(beside ? `Держи: поднять · ${beside.name}` : find?.label ?? (near ? 'В седло' : null));
      const busy = beside;
      beside = null;
      if (!busy && (find || near) && use) { if (find) find.run(); else mount(); }
    } else {
      if (mode === 'mounting' && (mounting += dt / 0.42) >= 1) mode = 'riding';
      rideSteed(steed, mind, mode === 'riding' ? { x, z, spur: input.run && !me.sneaking, sneaking: me.sneaking } : { x, z, spur: false }, alarm(), dt, (what) => STEED[what]?.());
      steed.v = Math.min(steed.v, HORSE.spur * f.traits.horse);
      if (steed.skid && Math.random() < 0.5) motes.dust(steed.x, height(steed.x, steed.z), steed.z, Math.sin(steed.face) * 3, Math.cos(steed.face) * 3, 1, game.dust);
      me.x = steed.x;
      me.z = steed.z;
      me.vx = Math.sin(steed.face) * steed.v;
      me.vz = Math.cos(steed.face) * steed.v;
      if (!f.act && f.ready <= 0) me.face = steed.face;
      stepFighter(f, me, intent, targets, dt, emit, steed);
      input.setUse(steed.jump ? null : 'Спешиться');
      if (mode === 'riding' && use && !steed.jump) dismount();
    }
  }

  let helping = null; // { id, t }
  /** Kneeling beside a friend who is down. True while the hands are busy. */
  function help(dt) {
    const able = mode === 'foot' && (!f.act || helping) && f.act !== 'hurt' && f.act !== 'down' && f.act !== 'hung' && me.roll <= 0;
    const friend = able ? game.mates().find((m) => m.down && Math.hypot(m.x - me.x, m.z - me.z) < MERCY.reach) : null;
    if (friend && input.useHeld) {
      if (helping?.id !== friend.id) {
        helping = { id: friend.id, t: 0 };
        game.net.send({ t: 'raise', id: friend.id });
        hero.play('Fixing_Kneeling', 0.4, 0.4 + MERCY.hold, MERCY.hold, { fade: 0.2, out: 0.25 });
        game.net.deed('raise', MERCY.hold);
      }
      helping.t += dt;
      me.vx = me.vz = 0;
      me.face = Math.atan2(friend.x - me.x, friend.z - me.z);
      ui.raise(helping.t / MERCY.hold);
      input.setUse(`Держи · ${friend.name}`);
      stepFighter(f, me, { x: 0, z: 0, aim: null }, [], dt, emit);
      return f.act !== 'hurt';
    }
    if (helping) { helping = null; ui.raise(null); hero.stop(); game.net.send({ t: 'raise', id: 0 }); }
    if (!friend) return false;
    beside = friend;
    return false;
  }
  let beside = null;

  function defend(dt) {
    for (const v of foes.views()) {
      // How long this strike has been going since the last look.
      const was = incoming.get(v.id) ?? 0;
      incoming.set(v.id, v.t);
      danger.strike(v, v.t > was ? Math.min(0.1, v.t - was) : dt, f, me, mode === 'foot' ? HEIGHT : SADDLE, emit);
    }
    danger.fly(dt, f, me, emit);
    rope(dt);
  }

  /** The noose comes down where he believed you would be. Rolling through it is as good as not being there. */
  function rope(dt) {
    const foe = foes.boss, view = foe?.boss;
    if (view?.snare && (view.snare.left -= dt) <= 0) {
      const { x, z, r } = view.snare;
      if (f.act !== 'down' && f.safe <= 0 && me.roll <= 0 && Math.hypot(me.x - x, me.z - z) < r + FOOT.radius) {
        view.snare = null;
        snared = foe.id;
        hangUp(f, emit);
        game.net.send({ t: 'caught', f: foe.id });
        view.body.rope.catch(() => B.set(me.x, height(me.x, me.z) + lift + 1.45, me.z));
      } else if (Math.hypot(me.x - x, me.z - z) < 14) view.missed();
    }
    if (f.act === 'hung') {
      if (!view || foe.dead || (f.t > 0.8 && view.hung !== game.net.id)) letDown(f, emit, 'friend');
      else if (f.t > 0.25) {
        const { x, y, z } = view.neck, k = 1 - Math.exp(-12 * dt);
        me.x += (x - me.x) * k;
        me.z += (z - me.z) * k;
        lift += (Math.max(0, y - 1.5 - height(me.x, me.z)) - lift) * k;
        fallV = 0;
      }
    } else if (lift > 0) {
      fallV += 24 * dt;
      lift -= fallV * dt;
      if (lift <= 0) {
        lift = 0;
        collide(me, FOOT.radius);
        if (f.act !== 'down') hero.roll();
        audio.roll();
        eye.shake(0.4);
        motes.dust(me.x, height(me.x, me.z), me.z, 0, 0, 1, game.dust);
      }
    }
  }

  function pose(dt) {
    steed.rear = mode === 'foot' ? 0 : mind.rear;
    steed.tired = mind.wind < 0.4;
    horse.update(dt, steed, height);
    hero.saddled += ((mode === 'foot' ? 0 : 1) - hero.saddled) * (1 - Math.exp(-14 * dt));
    const pointed = f.hand === 'gun' && (['raise', 'aim', 'shot', 'skill'].includes(f.act) || f.ready > 0 || input.aim.right) ? 1 : 0;
    // While the blow hangs in the air the body hangs with it.
    const flow = f.stop > 0 ? dt * 0.06 : dt;
    if (mode === 'foot') {
      const v = me.roll > 0 || f.act === 'swing' || f.act === 'hurt' || (f.act === 'skill' && !['greatsword', 'revolver', 'musket', 'axe'].includes(f.skill.type)) ? 0 : Math.hypot(me.vx, me.vz);
      hero.update(flow, { sneaking: me.sneaking, speed: v, heading: Math.atan2(me.vx, me.vz), face: me.face, aim: pointed });
      hero.group.position.set(me.x, height(me.x, me.z) + lift, me.z);
      hero.group.rotation.set(0, me.face, 0);
    } else {
      horse.group.updateMatrixWorld(true);
      hero.update(flow, { aim: pointed, twist: clamp(wrap(me.face - steed.face), -2.1, 2.1) });
      hero.sit(horse, mode === 'mounting' ? Math.min(1, mounting) : 1, leap);
    }
    gear.support(f.act !== 'heal' && f.act !== 'hurt' && f.act !== 'down' && me.roll <= 0 && mode === 'foot');

    if (edge && (edge.t += flow) > edge.from) {
      trail ??= fx.trail({ element: f.build.blade.el ?? 'plain', width: edge.wide });
      hero.smear(trail, 'blade', gear.blade.tip, 0.35);
    }
    if (edge && (edge.t > edge.to || f.act === 'hurt' || f.act === 'down' || me.roll > 0)) { trail?.end(); trail = edge = null; }
    if (f.flying) {
      const { x, z, dx, dz } = f.flying;
      gear.fly(scene, { x, y: height(x, z) + 1.15, z }, Math.atan2(dx, dz), (spin += dt * 24));
    }
    if (f.act === 'charge') audio.charge(f.power);
  }

  /** Dead: the noose tightens, and one wakes up in the town. */
  async function die() {
    const fell = performance.now(), told = await game.loot.bury();
    if (told.raised) {
      raised(f, emit);
      hero.rise(0.7);
      eye.punch(1);
      audio.steady();
      dying = 0;
      return;
    }
    const { lines, wake } = told;
    await new Promise((r) => setTimeout(r, Math.max(0, 1800 - (performance.now() - fell))));
    await ui.death({ title: 'Петля затянулась', lines });
    await ui.fade(true);
    Object.assign(f, newFighter(f.build));
    dress(f, f.build, game.perks());
    Object.assign(me, newFoot(wake?.x ?? PLACES.town.x + 2, wake?.z ?? PLACES.town.z + 6));
    collide(me, FOOT.radius);
    Object.assign(steed, newHorse(me.x + 3, me.z));
    danger.bullets.length = 0;
    hero.stand();
    hero.stop();
    gear.hold('blade');
    fx.clear();
    eye.jump(me.x, me.z);
    game.net.send({ t: 'wake' });
    dying = 0;
    ui.fade(false);
  }

  function sightOpen() {
    return f.hand === 'gun' && (input.aim.right || (input.touch && input.attack.held && input.attack.dragging))
      && !game.map.isOpen && !game.loot.bag.isOpen && !game.loot.store.isOpen && !helping
      && f.hp > 0 && me.roll <= 0 && (!f.act || ['raise', 'aim', 'shot'].includes(f.act));
  }

  return {
    me, steed, hero, fighter: f, danger,
    get mode() { return mode; },
    drawSight() {
      sight(f, me, () => game.duel.targets([...foes.targets(), ...rivals()]), sightOpen());
    },
    meetMount(den, bought) {
      if (mode !== 'foot' || f.hp <= 0 || Math.hypot(me.x - den.x, me.z - den.z) > HORSE.reach) return;
      called = 0;
      Object.assign(steed, newHorse(den.x, den.z), { face: .64 });
      if (bought) mount();
    },
    get riding() { return mode !== 'foot'; },
    get lift() { return lift; },
    enter(s) {
      [me.x, me.z, me.face] = s;
      [steed.x, steed.z, steed.face] = [s[4], s[5], s[6]];
      collide(steed, HORSE.radius);
      f.scar = s[12];
      f.hp = ceiling(f);
      eye.jump(me.x, me.z);
    },
    back(s) {
      [me.x, me.z] = s;
      if (mode !== 'foot') [steed.x, steed.z] = s;
    },
    state: () => [me.x, me.z, me.face, f.act === 'down' ? 1 : f.act === 'hung' ? 4 : f.act === 'charge' ? 2 : f.act === 'aim' || f.ready > 0 || (f.hand === 'gun' && input.aim.right) ? 3 : 0, steed.x, steed.z, steed.face, steed.v, mode === 'foot' ? 0 : 1, me.vx, me.vz, f.hp, f.scar, f.hand === 'gun' ? 1 : 0, steed.jump, ...(me.sneaking ? [1] : [])],
    /** New weapons in the hands. Rounds that no longer fit are lost. */
    equip(build) {
      gear.dispose();
      gear = arm(hero, build, game.auras);
      dress(f, build, game.perks());
      gear.hold(f.hand);
    },
    /** One of them died by our hand. */
    killed(m) { killed(f, me, m, foes.targets(), emit); },
    /** New knots on the rope. */
    learn() { dress(f, f.build, game.perks()); },
    reacted() { reacted(f, emit); },
    /** Another player says that he has struck us. */
    struck(m) { if (me.z < CURSED_Z && takeBlow(f, me, { dmg: m.dmg, scar: m.scar, push: m.push, dx: m.dx, dz: m.dz }, emit) === 'dodged') audio.whizz({ near: 0.8 }); },
    set night(k) { f.night = k; },
    heal(n) { f.hp = Math.min(ceiling(f), f.hp + n); },
    /** rest: true by a fire in the town, where scars close. */
    update(dt, rest) {
      for (let i = 0; i < timers.length;) if ((timers[i].delay -= dt) <= 0) timers.splice(i, 1)[0].run(); else i++;
      control(dt);
      defend(dt);
      if (f.act === 'down') { if (dying >= 0 && (dying += dt) > 0.25) { dying = -1; die(); }
        if (game.loot.lying) { input.setUse('Сдаться'); if (game.loot.lying.left < game.loot.lying.total - 2 && input.take('use')) game.loot.letGo(); } } else {
        calm = f.calm > 8 ? calm + dt : 0;
        f.scar = Math.max(0, f.scar - (rest ? 1.2 : calm > 0 ? 0.05 : 0) * dt);
        if (rest) f.heals = f.traits.heals;
      }
      if (f.act === 'down' || f.act === 'hung' || f.act === 'hurt') me.sneaking = false;
      input.setSneak(me.sneaking, (mode === 'foot' || horse.kind === 'panther') && game.net.stealth && f.hp > 0);
      pose(dt);
      const room = f.traits.drum;
      ui.health({ hp: f.hp / 100, max: 1, scar: f.scar / 100 });
      ui.heals(f.heals);
      ui.skills(['blade', 'gun'].map((hand) => {
        const { type } = f.build[hand], k = SKILLS[type];
        return { name: k.name, cool: f.cool[hand] / k.cool, ready: type === 'revolver' ? f.drum.length > 0 : !(type === 'axe' && f.flying) };
      }));
      ui.hand(f.hand, { blade: f.build.blade, gun: f.build.gun });
      ui.magazine({ type: f.build.gun.type, rounds: Array.from({ length: room }, (_, i) => f.drum[i] ?? null), el: f.build.gun.el, name: GUN_NAMES[f.build.gun.type] });
      const low = clamp((38 - f.hp) / 38, 0, 1);
      ui.low(f.act === 'down' ? 1 : low * 0.8);
      if (f.act !== 'down') audio.heart(low);
    },
    /** How far the eye leans towards what is aimed at. */
    look() {
      const sighting = sightOpen();
      if (sighting || f.act === 'aim' || (f.hand === 'gun' && f.ready > 0)) {
        return { x: Math.sin(me.face) * 1.6, z: Math.cos(me.face) * 1.6, sighting };
      }
      return NOTHING;
    },
    color: () => ELEMENTS[f.build.blade.el ?? 'plain'],
  };
}
