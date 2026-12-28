// Puts the game together: the picture, the world, the body, the wire, and one loop that drives them all.
import * as THREE from 'three';
import { buildRuins } from './ruins.js';
import { createFolk } from './folk.js';
import { createConvoy } from './convoy.js';
import { createTree } from './tree.js';
import { CAMPFIRE } from '../../shared/yard.js';
import { ACT, FOES } from '../../shared/foes.js';
import { HORSE } from '../../shared/move.js';
import { CAMPS } from '../../shared/layout.js';
import { PARRY } from '../../shared/fighter.js';
import { DAY_LENGTH, PLACES, clamp, nightness, placeAt, smooth } from '../../shared/world.js';
import { Horse } from './actors.js';
import { Air, Mist, Motes } from './air.js';
import { createAmbient } from './ambient.js';
import { createStealthMeter } from './stealth.js';
import { createDuel } from './duel.js';
import { createRoster } from './roster.js';
import { createAudio } from './audio.js';
import { createAuras } from './auras.js';
import { buildBell } from './boss.js';
import { createCamera } from './camera.js';
import { createCrowd } from './crowd.js';
import { Foes } from './foes.js';
import { createFx } from './fx.js';
import { createInput } from './input.js';
import { createCompass } from './compass.js';
import { buildLitter } from './litter.js';
import { bakeStreet, buildStreet } from './street.js';
import { Surface, buildGrass, buildGround, buildProps } from './land.js';
import { loadKit } from './load.js';
import { shared } from './look.js';
import { createLoot } from './loot.js';
import { createMap } from './map.js';
import { createChat } from './chat.js';
import { createNet } from './net.js';
import { createPlayer } from './player.js';
import { createSteps } from './steps.js';
import { buildTown } from './town.js';
import { buildTraces } from './traces.js';
import { createUI } from './ui.js';
import { createWonders } from './wonders.js';

const phone = matchMedia('(pointer: coarse)').matches;
if (phone) document.documentElement.classList.add('touch'); // the right buttons at once, not after the first tap
const canvas = document.getElementById('view');
const ui = createUI(), audio = createAudio(), input = createInput(canvas), map = createMap(document.getElementById('ui'));
input.show({ combat: true });

let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: !phone, powerPreference: 'high-performance' });
} catch (cause) {
  const error = new Error('WebGL renderer unavailable', { cause });
  error.name = 'RendererError';
  throw error;
}
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.15;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
const scene = new THREE.Scene();

const remember = JSON.parse(localStorage.getItem('petlya-who') ?? '{}');
const ready = ui.start({ name: remember.name ?? '', body: remember.body ?? 'm' }).then((who) => {
  audio.unlock();
  localStorage.setItem('petlya-who', JSON.stringify(who));
  return who;
});
const kit = await loadKit({ phone, report: (p) => ui.loading(p * 0.95) });

// ---------- the world ----------

const surface = new Surface(phone ? 20 : 28), height = surface.at, eye = createCamera(renderer, height);
const feet = new THREE.Vector4(0, 0, 0, 1.3);
const town = buildTown({ planks: kit.planks }), ruins = buildRuins({ planks: kit.planks }), traces = buildTraces({ planks: kit.planks, ground: height, phone });
const air = new Air(scene, { shadows: phone ? 1024 : 2048, lights: phone ? 2 : 4 });
const fx = createFx(scene, { ground: height, phone });
const fires = [...town.fires, ...CAMPS.map((c) => ({ x: c.x, y: height(c.x, c.z) + 0.15, z: c.z }))];
fires.forEach((f) => fx.flame(f));
const LAMPS = [...town.lamps, ...fires.map((f) => ({ x: f.x, y: f.y + 0.9, z: f.z, fire: true }))];
/** The merchant's lantern moves with him from day to day. */
const lights = () => { air.lamps = folk.lamp ? [...LAMPS, folk.lamp] : LAMPS; };
air.lamps = LAMPS;
const litter = buildLitter({ surface, feet, phone });
const mist = new Mist(phone ? 14 : 30), motes = new Motes(phone ? 260 : 600);
scene.add(buildGround({ ...kit, street: bakeStreet(phone) }, surface), buildStreet({ planks: kit.planks, ground: height, phone }), buildGrass(phone ? 20000 : 60000, feet, surface), buildProps(kit.props), litter.group, town.group, ruins.group, traces.group, mist.mesh, motes.points);
const DUST = new THREE.Color(0x8d8375);
const bell = buildBell(height);
scene.add(bell.group);

// ---------- picture size, lowered on its own if the device cannot keep up ----------

let quality = 1, slow = 0;
function resize() {
  renderer.setPixelRatio(Math.min(devicePixelRatio, phone ? 1.6 : 2) * quality);
  renderer.setSize(innerWidth, innerHeight, false);
  eye.camera.aspect = innerWidth / innerHeight;
  eye.camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();

function watchSpeed(dt) {
  if (dt > 0.25) return; // a hidden tab, not a slow one
  slow = clamp(slow + (dt > 1 / 42 ? dt : -dt * 0.7), 0, 3);
  if (slow >= 2.5 && quality > 0.6) { quality -= 0.13; slow = 0; resize(); }
}

ui.loading(1);
const who = await ready;

// ---------- everybody in it ----------

/** How loud something is over there, and on which side. */
const ear = (x, z) => ({ near: 1 - smooth(5, 55, Math.hypot(x - player.me.x, z - player.me.z)), pan: clamp((x - player.me.x) / 14, -0.9, 0.9) });
const shake = (x, z, power) => eye.shake(power * (1 - smooth(4, 22, Math.hypot(x - player.me.x, z - player.me.z))));
const hoof = (own) => (h, paw, accent) => {
  const at = ear(h.x, h.z), hard = Math.min(1, h.v / HORSE.gallop);
  if (at.near <= 0.02) return;
  audio.hoof({ ...at, hard, paw, accent: own ? accent : accent * .65 });
  if (h.v > 3) motes.dust(h.x, height(h.x, h.z), h.z, -Math.sin(h.face) * h.v * 0.12, -Math.cos(h.face) * h.v * 0.12, hard, DUST);
};

const foes = new Foes({
  scene, kit, ground: height, fx, audio, ear, shake, phone, hoof: hoof(false),
  dust: (x, z, power) => motes.dust(x, height(x, z), z, 0, 0, power, DUST),
  /** Where somebody's feet are, for the rope. */
  body(id) { return (id === net.id ? player?.hero : crowd.all.get(id)?.hero)?.group.position; },
  bar(id, point, hp, seen) {
    const at = eye.screen(point);
    ui.foe(id, { x: at.x, y: at.y, hp, w: (26 + FOES[foes.get(id).kind].r * 44) * (foes.get(id).elite ? 1.7 : 1), visible: seen && at.seen });
  },
  unbar: (id) => ui.dropFoe(id),
});
const auras = createAuras({ scene, ground: height, fx, phone }), wonders = createWonders({ fx, auras, audio, height, ear, foes, shake, net: { deed: (...d) => net.deed(...d) } });
const ambient = createAmbient({ scene, height, phone, audio });
/** Somebody rang the bell on the hill. */
const knell = () => { bell.ring(); (audio.knell ?? audio.bell)(ear(bell.group.position.x, bell.group.position.z)); };
const noose = (id) => (foes.boss?.boss.hung === id ? foes.boss.boss.neck : null);
const crowd = createCrowd({ knell, noose, wonders, auras, kit, scene, fx, audio, ui, eye, ear, hoof, height });
const folk = createFolk({ kit, scene, height, planks: kit.planks, ui }), convoy = createConvoy({ kit, scene, height, planks: kit.planks, ui, audio, ear, hoof: hoof(false) });
const horse = new Horse(kit);
horse.onHoof = hoof(true);

/** What the server says has just happened to enemies. */
const NEWS = {
  boss(f, m) { f.boss?.hear(m); },
  rope(f, m) { f.boss?.hear(m); },
  foe(f, m) {
    if (f.boss) return;
    if (m.e === 'wake') audio.foe(f.k.thrown ?? f.kind, 'wake', { ...ear(f.x, f.z), variant: f.seed });
    if (m.e === 'wake' && f.k.mounted) audio.neigh(ear(f.x, f.z));
  },
  bullet(f, m) {
    const from = f.body.tip('gun', f.body.tipAt, new THREE.Vector3()), tx = m.x + m.dx * m.far, tz = m.z + m.dz * m.far, y = height(m.x, m.z) + (f.horse ? 2.1 : 1.3);
    fx.muzzle({ x: from.x, y: from.y, z: from.z, dx: m.dx, dz: m.dz, size: 1, element: 'plain' });
    const stop = fx.tracer({ x: m.x, y, z: m.z, tx, ty: height(tx, tz) + 1.2, tz, width: 1.7, element: 'fire', speed: m.v });
    audio.shot({ type: 'revolver', ...ear(m.x, m.z) });
    f.body.play('Pistol_Shoot', 0.02, 0.4, 0.3, { fade: 0.02, out: 0.1, legs: 0 });
    player.danger.shoot({ ...m, stop });
  },
  hurt(f, m) {
    const mine = m.by === net.id, spot = f.boss?.point(m.part, new THREE.Vector3()), at = spot ? { x: spot.x, y: spot.y, z: spot.z } : { x: f.x, y: height(f.x, f.z) + f.k.h * 0.6, z: f.z };
    f.told = { hp: m.hp, until: net.shown + 0.4 };
    if (!mine) {
      fx.blood({ ...at, dx: m.dx, dz: m.dz, power: m.heavy ? 1 : 0.6 });
      f.body.shove(m.dx, m.dz, m.heavy ? 6 : 3);
      audio.hit({ type: 'sabre', heavy: m.heavy ? 1 : 0, on: foes.sound(f.kind), ...ear(f.x, f.z) });
    }
    if (m.r) {
      fx.burst(m.r, { ...at, r: 1 + 0.45 * m.n });
      audio.reaction(m.r, ear(f.x, f.z));
      shake(f.x, f.z, 0.15 + 0.12 * m.n);
      if (mine) player.reacted();
      if (mine && m.heal) player.heal(m.heal);
    }
    if (m.pin) fx.slam({ x: f.x, z: f.z, power: 0.4 });
    if (m.ambush && mine) ui.say('Удар из тени · урон ×' + m.ambush);
    if (m.broke && mine) eye.punch(0.5);
  },
  dead(f, m) {
    f.dead = true;
    f.body.shove(m.dx, m.dz, 9);
    fx.blood({ x: f.x, y: height(f.x, f.z) + f.k.h * 0.6, z: f.z, dx: m.dx, dz: m.dz, power: 1.6 });
    audio.hit({ type: 'axe', heavy: 0.6, on: foes.sound(f.kind), kill: true, wet: f.kind !== 'dead', ...ear(f.x, f.z) });
    if (m.by === net.id) { eye.kick(m.dx, m.dz, 0.12); player.killed({ x: f.x, z: f.z, hand: m.h, heavy: m.v }); }
  },
};

let player = null, loot = null;
const early = []; // word about things that came before there was anybody to own them
const net = createNet(who, {
  hello(m, again) {
    duel.enable(m.duels);
    roster.join(m.name);
    if (again && loot) return loot.market.access(m);
    loot = createLoot({ folk, convoy, mountGame: { horse, input, eye, ambient, access: m, player: () => player }, scene, height, planks: kit.planks, fx, phone, ui, audio, net, ear, crowd, equip: (build) => player.equip(build) });
    player = createPlayer({ map, duel, mates: () => roster.friends(), allied: (id) => roster.allied(id), perks: () => tree.perks, crowd, knell() { knell(); net.send({ t: 'knell' }); }, loot, auras, wonders, kit, scene, sex: who.body, build: m.build, input, audio, fx, ui, net, foes, eye, motes, height, horse, ear, dust: DUST });
    player.enter(m.s);
    for (const o of early.splice(0)) loot.hear(o);
    lights();
    chat.show();
    begin();
  },
  enter: (p) => crowd.enter(p),
  leave: (id) => crowd.leave(id),
  back: (s) => player.back(s),
  gear: (m) => crowd.gear(m.id, m.build),
  other(m) {
    if (m.t === 'team') return roster.team(m);
    if (m.t === 'duel') return duel.hear(m);
    if (m.t === 'chat' || m.t === 'chatSlow') return chat.receive(m);
    if (m.t === 'growth') return grow(m);
    if (m.t === 'pool') return void (pool = m.n);
    if (m.t === 'struck') return player?.struck(m);
    if (loot) loot.hear(m); else early.push(m);
    if (m.t === 'roamer' && loot) lights();
  },
  deed: (id, d) => crowd.deed(id, d),
  foes: (rows, at) => foes.tell(rows, at),
  news(m) { const f = foes.get(m.f); if (f?.track.length) NEWS[m.t]?.(f, m); },
  boss(b) { foes.get(b.id)?.boss?.tell(b); },
  link(state) {
    if (state !== 'ok') { foes.clear(); chat.clearSpeech(); duel.clear(); }
    ui.status({ ok: null, lost: 'Связь потеряна. Возвращаюсь…', full: 'Округ переполнен.', elsewhere: 'Ты вошёл с другого устройства.', saveError: 'Не удалось загрузить сохранение. Попробуй зайти позже.' }[state]);
  },
});

const stealthMeter = createStealthMeter(document.getElementById('ui'), net, ui.reticle);
const duel = createDuel(document.getElementById('ui'), net, ui, () => player, crowd, audio);
const roster = createRoster(document.getElementById('ui'), net, duel, () => player, () => map.isOpen || loot?.bag.isOpen || loot?.store.isOpen || tree.isOpen, map, ui);
const tree = createTree(document.getElementById('ui'), net, { audio, blocked: () => !player || map.isOpen || loot.bag.isOpen || loot.store.isOpen, atFire: () => Math.hypot(player.me.x - CAMPFIRE.x, player.me.z - CAMPFIRE.z) < 8 });
let pool = null;
const compass = createCompass(document.getElementById('ui'), { phone, onOpen: () => player && map.open() });
/** Experience and knots. */
function grow(m) {
  const changed = tree.hear(m);
  if (!steps) guide(m.xp);
  if (changed) player?.learn();
  if (m.level) { audio.sharp(); ui.say(`Уровень ${m.level}. Можно завязать узел.`); }
  if (m.tied) { audio.coin({ near: 1 }); ui.say(`${m.tied}: завязано.`); }
}
const speechAt = new THREE.Vector3(), lead = new THREE.Vector3();
const chat = createChat(document.getElementById('ui'), net, input, () => player && !map.isOpen && !loot.bag.isOpen && !loot.store.isOpen && !tree.isOpen, (id) => {
  const self = id === net.id, hero = self ? player?.hero : crowd.all.get(id)?.hero;
  if (!hero) return null;
  speechAt.copy(hero.group.position);
  speechAt.y += self ? 2.2 : 2.65;
  const at = eye.screen(speechAt);
  at.seen = at.seen && hero.group.visible;
  return at;
});

// ---------- every frame ----------

let last = 0, place = '', wasNight = null, heat = 0;

/** What the music should know: whether there is a fight, how bad it is, or only the feeling of being watched. */
function mood(dt, night, speed) {
  const { me, fighter: f, riding } = player;
  let hunted = 0, watched = 0, giant = null;
  for (const o of foes.all.values()) {
    if (o.act === ACT.dead || o.hidden || o.dead) continue;
    const d = Math.hypot(o.x - me.x, o.z - me.z);
    if (o.boss?.awake) { if (d < 45) giant = o; } else if (o.awake && d < 24) hunted += o.kind === 'brute' ? 3 : 1;
    else if (d < 34) watched++;
  }
  if (giant && f.act !== 'down') { heat = 5; audio.score({ state: 'boss', phase: giant.boss.phase, tension: 1 - giant.hp, night }); return 1; }
  heat = hunted ? 5 : Math.max(0, heat - dt); // the fight rings on for a moment after the last one falls
  const tension = clamp(hunted * 0.16 + (100 - f.hp) / 160, 0, 1), inTown = Math.hypot(me.x - PLACES.town.x, me.z - PLACES.town.z) < 45;
  const state = f.act === 'down' ? 'dead' : heat > 0 ? 'fight' : inTown ? 'town' : riding && speed > 6 && !watched ? 'ride' : 'lurk';
  audio.score({ state, tension: heat > 0 ? tension : clamp(watched * 0.2 + night * 0.25, 0, 0.8), night });
  return heat > 0 ? tension : 0;
}

const footAt = new THREE.Vector3(), headAt = new THREE.Vector3();
/** Whoever the cursor rests on; of a giant, the part of him. */
function pointedAt({ x, y }) {
  let best = null, least = 1;
  const weigh = (far, reach, who) => { if (far / reach < least) { least = far / reach; best = who; } };
  for (const o of foes.all.values()) {
    if (!o.track.length || o.hidden || o.dead || o.act === ACT.dead) continue;
    if (o.boss) {
      for (const part of o.boss.card().parts) {
        const at = eye.screen(o.boss.point(part.id, headAt));
        if (at.seen) weigh(Math.hypot(at.x - x, at.y - y), 64, part);
      }
      continue;
    }
    const ground = height(o.x, o.z), a = eye.screen(footAt.set(o.x, ground, o.z)), b = eye.screen(headAt.set(o.x, ground + o.k.h, o.z));
    if (!a.seen) continue;
    const dx = b.x - a.x, dy = b.y - a.y, k = clamp(((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy || 1), 0, 1);
    weigh(Math.hypot(a.x + dx * k - x, a.y + dy * k - y), Math.max(26, Math.hypot(dx, dy) * 0.4), { name: FOES[o.kind].name, hp: o.hp ?? 1 });
  }
  return best;
}
let lookDue = 0;
function crosshair(dt) {
  const f = player.fighter, active = f.hp > 0 && !map.isOpen && !loot.bag.isOpen && !loot.store.isOpen && !tree.isOpen;
  ui.reticle.update({ active, hp: f.hp, parry: f.act === 'parry' && f.t <= PARRY.window });
  if ((lookDue -= dt) > 0) return;
  lookDue = 1 / 15;
  ui.reticle.target(active && !input.touch ? pointedAt(input.aim) : null);
}

function frame(now) {
  const raw = Math.max(0, now / 1000 - last), dt = Math.min(raw, 0.05), { me } = player;
  last = now / 1000;
  shared.time.value += dt;
  watchSpeed(raw);

  const night = nightness((net.clock / DAY_LENGTH) % 1), speed = Math.hypot(me.vx, me.vz);
  player.night = night;
  net.tick(dt, player.state);
  const rest = !player.riding && town.fires.some((f) => Math.hypot(f.x - me.x, f.z - me.z) < 6);
  player.update(dt, rest);
  if (player.riding) convoy.block(player.steed, HORSE.radius);
  convoy.block(me, player.riding ? HORSE.radius : 0.35);
  crowd.update(dt, net, me);
  folk.update(dt, me);
  convoy.update(dt, me);
  loot.update(dt, shared.time.value, night, me);
  tree.show(!map.isOpen && !loot.bag.isOpen && !loot.store.isOpen);
  const mates = roster.friends();
  ui.party(mates.length ? { state: 'joined', members: mates } : null);
  ui.pool(mates.length ? pool : null);
  ui.down(loot.lying);
  wonders.update(dt);
  fx.marks(foes.update(dt, net.shown, me));
  const giant = foes.boss && !foes.boss.hidden && foes.boss.track.length && foes.boss.sunk < 4 ? foes.boss : null;
  eye.update(dt, me, player.riding, player.look(), giant?.boss.awake || giant?.dead ? giant : null);
  ui.boss(giant?.boss.awake && !giant.dead && Math.hypot(giant.x - me.x, giant.z - me.z) < 45 ? giant.boss.card() : null);
  bell.update(dt);
  eye.reveal(player.hero.group.position);
  player.drawSight();
  loot.market.update(dt);
  chat.update();
  duel.update();
  roster.update();
  stealthMeter(me.sneaking && !map.isOpen && !loot.bag.isOpen);
  crosshair(dt);

  if (night > 0.5 !== wasNight) { if (night > 0.5 && wasNight !== null) audio.bell(); wasNight = night > 0.5; }
  feet.set(me.x, me.z, player.riding ? Math.abs(player.steed.v) : Math.hypot(me.vx, me.vz), player.riding ? 1.9 : 1.1);
  air.update(dt, player.hero.group.position, night);
  town.setNight(night);
  traces.update(shared.time.value);
  mist.update(dt, eye.focus, air, height);
  ambient.update(dt, me, night, heat > 0 || map.isOpen || loot.bag.isOpen || player.fighter.hp <= 0);
  motes.update(dt, air, renderer.domElement.height / (2 * Math.tan(THREE.MathUtils.degToRad(eye.camera.fov / 2))));
  litter.update(me);
  auras.update(dt, shared.time.value, night, me);
  fx.update(dt, night, eye.camera);
  audio.update(dt, { night, speed, riding: player.riding, danger: mood(dt, night, speed) });
  const here = placeAt(me.x, me.z);
  if (here !== place) ui.place((place = here));
  const busy = map.isOpen || loot.bag.isOpen || loot.store.isOpen || tree.isOpen, own = [...loot.graves.values()].filter((g) => g.own);
  compass.update(dt, { me, friends: mates, graves: own, job: loot.board.mark, roamer: folk.roamer && Math.hypot(folk.roamer.x - me.x, folk.roamer.z - me.z) < 130 ? folk.roamer : null, riding: player.riding, hidden: busy || !!document.querySelector('.death'), project: (x, z) => eye.screen(lead.set(x, height(x, z) + 1, z)) });
  compass.wagon = convoy.mark;
  if (map.isOpen) map.update({ wagon: convoy.mark, me: { x: me.x, z: me.z, face: me.face }, friends: mates, job: loot.board.mark, roamer: folk.roamer && Math.hypot(folk.roamer.x - me.x, folk.roamer.z - me.z) < 130 ? folk.roamer : null, graves: [...loot.graves.values()].filter((g) => g.own), known });
  if (steps && !steps.over) steps.update(dt, newcomer(busy));
  if (input.take('bag') && !tree.isOpen) loot.toggle();

  renderer.render(scene, eye.camera);
}

const known = new Set(JSON.parse(localStorage.getItem('petlya-known') ?? '[]'));
addEventListener('keydown', (e) => { if (e.code === 'KeyM' && !e.repeat && !e.target.closest?.('input')) map.toggle(); });

/** What the first steps look at. */
let steps = null;
function newcomer(busy) {
  const { me, fighter: f, riding } = player, { mark, held } = loot.board, to = (o) => Math.hypot(o.x - me.x, o.z - me.z);
  let foe = Infinity;
  for (const o of foes.all.values()) if (o.act !== ACT.dead && !o.hidden && !o.dead) foe = Math.min(foe, to(o));
  return { x: me.x, z: me.z, hp: f.hp, rounds: f.drum.length, hand: f.hand, riding, town: to(PLACES.town) < 60, job: held, gap: mark ? to(mark) : Infinity, foe, busy: busy || f.act === 'down' || f.act === 'hung' };
}

/** A newcomer is led by the hand; whoever has been here before gets the whole list of keys for a moment. */
function guide(xp) {
  steps = createSteps({ say: (text) => ui.hint(text), touch: () => phone || input.touch, fresh: xp < 40 });
  if (!steps.over) return;
  ui.hint(input.touch ? null : 'WASD: идти   Мышь: удар, зажать сильный   ПКМ: парировать / целиться   Пробел: уклон / прыжок в седле   C: парировать   X: красться   Q: клинок / ствол   E R: приёмы   1: перевязать   H: конь   F: взять, в седло   G: монета   T: рядом   Shift+T: всем');
  setTimeout(() => ui.hint(null), 16000);
}

function begin() {
  last = performance.now() / 1000;
  renderer.setAnimationLoop(frame);
  if (location.hash === '#dev') window.game = { ambient, convoy, loot, auras, player, net, eye, renderer, scene, air, foes, fx, crowd: crowd.all, step: frame, me: player.me, steed: player.steed, hero: player.hero, horse, get mode() { return player.mode; }, get quality() { return quality; } };
}
