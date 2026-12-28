// What makes a weapon worth a name: rules that bend the fight, and curses that charge for power.
// A rule belongs to its own weapon; the price of a curse is paid whichever weapon is in the hand.
import { ACT } from './act.js';
import { BLADES, GUNS, HEAL, SWAP, worth } from './arsenal.js';
import { bodyOf, loadRounds } from './hands.js';
import { clamp } from './world.js';

const pct = (k) => `${Math.round(k * 100)}%`;
const n1 = (v) => String(Math.round(v * 10) / 10).replace('.', ',');

/**
 * hand: whose rule it is. text(k): k is the strength of the rule, 1 as found, less after a graft.
 * most: the largest damage multiplier it can give. blast: what its own blows do, checked by the server.
 * not: types for which it makes no sense.
 */
export const RULES = {
  scars: { hand: 'blade', text: (k) => `Чем глубже шрамы, тем быстрее бьёшь. До +${pct(0.55 * k)}.` },
  trail: { hand: 'blade', text: () => 'Уклон оставляет за тобой горящую полосу.', blast: { dmg: 4, poise: 2, marks: 1 } },
  whirl: { hand: 'blade', most: 1.35, text: (k) => `Последний удар цепи бьёт всех вокруг, на ${pct(0.3 * k)} сильнее.` },
  bones: { hand: 'blade', text: (k) => `Убитый сильным ударом разлетается костями: ${n1(26 * k)} урона всем рядом.`, blast: { dmg: 26, poise: 24, radius: 3 } },
  thirst: { hand: 'blade', text: (k) => `Удар в спину возвращает ${n1(5 * k)} здоровья.` },
  echo: { hand: 'blade', text: (k) => `Последний и сильный удары повторяются сами, на ${pct(0.6 * k)} силы.`, blast: { blade: 0.6, poise: 6 } },
  leap: { hand: 'blade', most: 1.75, text: (k) => `Сменил ствол на клинок: прыгаешь втрое дальше и бьёшь на ${pct(0.6 * k)} сильнее.` },
  iron: { hand: 'blade', text: (k) => `Пока бьёшь, тебя не сбить, и раны на ${pct(0.45 * k)} мельче.` },
  reap: { hand: 'blade', most: 3.4, text: (k) => `Кто при смерти, получает в ${n1(1 + 2 * k)} раза больше.` },
  crowd: { hand: 'blade', most: 1.85, text: (k) => `Каждый враг рядом после первого: +${pct(0.16 * k)} к урону, до пяти.` },
  powder: { hand: 'blade', text: () => 'Последний удар цепи взрывает в теле патрон из твоего ствола.', blast: { dmg: 24, poise: 16, marks: 1 } },
  hook: { hand: 'blade', text: () => 'Сильный удар подтаскивает к тебе всех, кто рядом.', blast: { dmg: 5, poise: 10, fling: 11 }, reach: 6 },

  back: { hand: 'gun', text: () => 'Пули бьют насквозь. Прошла через двоих: вернулась раскалённой.', not: ['sawnoff'] },
  raven: { hand: 'gun', text: () => 'Расстрелял полный запас: прилетает ворон и клюёт того, в кого ты стрелял.', blast: { dmg: 9, poise: 5 } },
  debt: { hand: 'gun', text: () => 'Убил клинком: следующие выстрелы не тратят патронов. Половина обоймы.' },
  blast: { hand: 'gun', text: (k) => `Промах взрывается там, куда попал: ${n1(17 * k)} урона.`, blast: { dmg: 17, poise: 14, radius: 2.6 } },
  last: { hand: 'gun', most: 3, text: (k) => `Последний патрон бьёт в ${n1(1 + 1.7 * k)} раза сильнее.`, not: ['musket'] },
  noose: { hand: 'gun', text: () => 'Быстрый выхват затягивает петлю: всех вокруг цели стаскивает к ней.', blast: { dmg: 6, poise: 16, fling: 11 }, reach: 6.5 },
  bounce: { hand: 'gun', text: (k) => `Пуля отскакивает в соседа, ${pct(0.65 * k)} силы.`, blast: { gun: 0.65, poise: 6, marks: 1 }, reach: 8 },
  breath: { hand: 'gun', text: () => 'Уклон раскаляет патрон. В последний миг раскаляет три.' },
  veins: { hand: 'gun', text: () => 'Пустой ствол стреляет твоей кровью. Чем он тяжелее, тем дороже.' },
  twice: { hand: 'gun', most: 2.6, text: (k) => `Тратит вдвое больше патронов и бьёт в ${n1(1 + 1.4 * k)} раза сильнее.`, not: ['musket'] },
  marks: { hand: 'gun', most: 1.85, text: (k) => `Каждая метка на враге: +${pct(0.25 * k)} к урону.` },
  saddle: { hand: 'gun', most: 1.95, text: (k) => `Из седла бьёт на ${pct(0.8 * k)} сильнее, а галоп сам заряжает ствол.` },
};

/** most: the largest multiplier it gives to its own weapon; the rest is read by the helpers below. */
export const CURSES = {
  glass: { most: 1.5, text: 'Урон +50%. Шрамы вдвое глубже.' },
  nine: { most: 1, hand: 'gun', text: 'Зарядов в полтора раза больше. Уклон на четверть короче.' },
  beacon: { most: 1.35, text: 'Ночью бьёт на треть сильнее и светится. Твари видят тебя издалека.' },
  slow: { most: 1.4, text: 'Урон +40%. Всё делает на пятую часть медленнее.' },
  dry: { most: 1, text: 'Бинты не держатся. Каждое убийство возвращает 14 здоровья.' },
  pride: { most: 1.4, text: 'Пока ты цел, урон +40%. Раненый бьёшь слабее на 15%.' },
  open: { most: 1.3, text: 'Урон +30%. Раны сами не затягиваются.' },
  greed: { most: 1, text: 'Добычи вдвое больше. Умрёшь: в могиле останется всё сразу.' },
  hunted: { most: 1, text: 'За тобой приходят. С тех, кто пришёл, добыча лучше.' },
  pact: { most: 3, text: 'Каждый пятый удар втрое сильнее и забирает 6 твоего здоровья.' },
  shy: { most: 1.25, text: 'На ногах урон +25%. Конь тебя боится и бежит медленнее.' },
  gasp: { most: 1, text: 'Дыхания хватает на один уклон. Зато он прячет почти вдвое дольше.' },
};

const HANDS = ['blade', 'gun'];

/** Everything the rules of the fight must know about these two weapons and the knots of the tree, worked out once. */
export function traitsOf(build, perks = []) {
  const knots = new Set(perks);
  const rules = {}, curses = new Set();
  for (const hand of HANDS) {
    for (const { id, k } of build[hand].rules ?? []) if (RULES[id]?.hand === hand) rules[id] = k;
    if (build[hand].curse) curses.add(build[hand].curse);
  }
  return {
    rules, curses, perks: knots,
    drum: Math.ceil(GUNS[build.gun.type].room * (curses.has('nine') ? 1.5 : 1)) + (knots.has('seventh') ? 1 : 0),
    heals: curses.has('dry') ? 0 : HEAL.count,
    breath: (curses.has('gasp') ? 1 : 2) + (knots.has('lungs') ? 1 : 0),
    safe: curses.has('gasp') ? 1.8 : 1,
    roll: curses.has('nine') ? 0.75 : 1,
    scar: curses.has('glass') ? 2 : 1,
    regen: !curses.has('open'),
    horse: curses.has('shy') ? 0.78 : 1,
  };
}

const SOFT = 1.5; // above this rules and curses add less than they say to each other
const AXE = 12; // how many times harder an execution strikes
const slack = (f, hand) => (f.build[hand].curse === 'slow' ? 0.82 : 1);
const DOOM = { time: 5, rest: 120 };
/** A death put off: true when the knot takes it upon itself. */
export function putOff(f, emit) {
  if (!f.traits.perks.has('doom') || f.doomed > 0) return false;
  Object.assign(f, { doom: DOOM.time, doomed: DOOM.rest, hp: 1 });
  emit('doom', { time: DOOM.time });
  return true;
}
/** How much faster than usual the hand works. */
export const pace = (f, hand) => slack(f, hand) * (hand === 'blade' ? 1 + (0.55 * (f.traits.rules.scars ?? 0) * f.scar) / 75 : 1);

/** The largest honest multiplier these weapons can give: the server believes no more. */
export function mostOf(build, hand, perks = []) {
  const item = build[hand], knots = (perks.includes('heat') ? 1.35 : 1) * (perks.includes('prone') ? 1.4 : 1) * (hand === 'gun' && perks.includes('brow') ? 1.45 : 1) * (hand === 'blade' && perks.includes('axe') ? AXE : 1);
  return knots * (item.rules ?? []).reduce((m, r) => m * (RULES[r.id]?.most ?? 1), CURSES[item.curse]?.most ?? 1) * 1.02;
}

const health = (o) => o.hp / (o.max ?? 1);
const away = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

/** What the moment adds to a blow. */
function boost(f, me, o, hit, targets, ride) {
  const { rules, perks } = f.traits, hand = hit.by, whole = f.hp >= (100 - f.scar) * 0.95;
  let k = 1;
  switch (f.build[hand].curse) {
    case 'glass': k *= 1.5; break;
    case 'slow': k *= 1.4; break;
    case 'open': k *= 1.3; break;
    case 'beacon': k *= 1 + 0.35 * (f.night ?? 0); break;
    case 'pride': k *= whole ? 1.4 : 0.85; break;
    case 'shy': k *= ride ? 1 : 1.25; break;
    case 'pact': k *= f.toll ? 3 : 1; break;
  }
  if (hand === 'blade') {
    if (rules.crowd) k *= 1 + 0.16 * rules.crowd * clamp(targets.filter((t) => away(t, me) < 7).length - 1, 0, 5);
    if (rules.reap && health(o) < 0.28) k *= 1 + (o.boss ? 0.5 : 2) * rules.reap;
    if (rules.leap && f.pounce > 0) k *= 1 + 0.6 * rules.leap;
    if (rules.whirl && last(f, hit)) k *= 1 + 0.3 * rules.whirl;
  } else {
    if (rules.last && f.lastRound) k *= 1 + 1.7 * rules.last;
    if (rules.twice && f.doubled) k *= 1 + 1.4 * rules.twice;
    if (rules.marks) k *= 1 + 0.25 * rules.marks * (o.mark?.n ?? 0);
    if (rules.saddle && ride) k *= 1 + 0.8 * rules.saddle;
    if (perks.has('brow') && hit.aimed && health(o) < 0.5) k *= 1.45;
  }
  // Everything together may help, but not turn a fight into one blow.
  if (k > SOFT && !f.toll) k = SOFT + (k - SOFT) * 0.45;
  if (perks.has('heat')) k *= 1 + (0.35 * f.scar) / 75;
  if (perks.has('prone') && o.act === ACT.stagger) k *= 1.4;
  if (perks.has('axe') && hand === 'blade' && hit.charge >= 0.95 && health(o) <= 0.2 && !o.boss) k *= AXE;
  return k;
}

const last = (f, hit) => hit.charge == null && !hit.skill && hit.step === BLADES[f.build.blade.type].chain.length - 1;
const big = (f, hit) => hit.by === 'blade' && (hit.charge != null || last(f, hit));

/** A blow struck by the rule itself. */
function smite(emit, id, o, from, el = null) {
  const d = away(o, from) || 1, sign = RULES[id].blast.fling ? -1 : 1;
  emit('hit', { foe: o, hit: { by: 'charm', id, el }, dx: (sign * (o.x - from.x)) / d, dz: (sign * (o.z - from.z)) / d, side: 0 });
}
const around = (targets, at, r) => {
  const met = new Set();
  return targets.filter((o) => away(o, at) < r + o.r && !met.has(bodyOf(o)) && met.add(bodyOf(o)));
};

function burst(f, targets, id, at, el, emit) {
  const { radius } = RULES[id].blast;
  emit('charm', { id, x: at.x, z: at.z, r: radius, el });
  for (const o of around(targets, at, radius)) smite(emit, id, o, at, el);
}

/** Once per swing or shot, however many bodies it touched. */
const once = (f, key) => (f.done.has(key) ? false : (f.done.add(key), true));

function afterHit(f, me, { foe, hit, dx, dz }, targets, emit) {
  const { rules } = f.traits, blade = f.build.blade.el, gun = f.build.gun.el;
  if (hit.by === 'blade') {
    if (f.rage > 0) { f.hp = Math.min(100 - f.scar, f.hp + 4); emit('drink', { x: foe.x, z: foe.z }); }
    if (rules.thirst && hit.back) { f.hp = Math.min(100 - f.scar, f.hp + 5 * rules.thirst); emit('drink', { x: foe.x, z: foe.z }); }
    if (!big(f, hit)) return;
    if (rules.echo) f.echoes.push({ id: foe.id, t: 0.42, dx, dz });
    if (rules.powder && last(f, hit) && f.drum.length && once(f, 'powder')) {
      const { el } = f.build.gun;
      f.drum.pop();
      emit('charm', { id: 'powder', x: foe.x, z: foe.z, r: 1, el });
      smite(emit, 'powder', foe, me, el);
    }
    if (rules.hook && hit.charge != null && once(f, 'hook')) {
      emit('charm', { id: 'hook', x: me.x, z: me.z, r: RULES.hook.reach, el: blade });
      for (const o of around(targets, me, RULES.hook.reach)) if (away(o, me) > 1.6 + o.r) smite(emit, 'hook', o, me);
    }
    return;
  }
  f.shotAt = foe.id;
  if (rules.noose && hit.drawn && once(f, 'noose')) {
    emit('charm', { id: 'noose', x: foe.x, z: foe.z, r: RULES.noose.reach, el: gun });
    for (const o of around(targets, foe, RULES.noose.reach)) if (bodyOf(o) !== bodyOf(foe)) smite(emit, 'noose', o, foe);
  }
  if (rules.bounce && once(f, 'bounce')) {
    const next = around(targets, foe, RULES.bounce.reach).filter((o) => bodyOf(o) !== bodyOf(foe)).sort((a, b) => away(a, foe) - away(b, foe))[0];
    if (next) { emit('charm', { id: 'bounce', x: foe.x, z: foe.z, tx: next.x, tz: next.z, el: gun }); smite(emit, 'bounce', next, foe, gun); }
  }
  if (rules.back && hit.pierced && once(f, 'back')) loadRounds(f, 1, emit);
}

function afterShot(f, me, e, targets, emit) {
  const { rules, perks } = f.traits;
  const one = worth(f.build.gun.type);
  f.fired += one;
  if (perks.has('smoke')) f.cool.blade = Math.max(0, f.cool.blade - one);
  if (rules.blast && e.missed) burst(f, targets, 'blast', { x: me.x + e.dx * e.end, z: me.z + e.dz * e.end }, e.el, emit);
  if (rules.raven && f.fired >= 5.9) {
    f.fired = 0;
    const goal = targets.find((o) => o.id === f.shotAt) ?? targets[0];
    if (goal) { f.raven = { id: goal.id, left: Math.round(5 * rules.raven), t: 0.9 }; emit('raven', { goal: goal.id }); }
  }
}

function afterRoll(f, me, emit) {
  const { rules } = f.traits;
  if (rules.trail) f.burning = 0;
  if (rules.breath) loadRounds(f, rules.breath, emit);
}

/** Puts the rules between the fight and the world: every blow, shot and roll passes through here. */
export function charmed(f, me, targets, emit, ride) {
  return (type, e = {}) => {
    if (type === 'hit' && e.hit.by !== 'charm') {
      e.hit.k = boost(f, me, e.foe, e.hit, targets, ride);
      emit(type, e);
      afterHit(f, me, e, targets, emit);
      return;
    }
    if (type === 'swing' || type === 'shot') {
      f.done.clear();
      if (f.build[type === 'swing' ? 'blade' : 'gun'].curse === 'pact' && !e.again) {
        f.toll = ++f.blows % 5 === 0;
        if (f.toll) { f.hp = Math.max(1, f.hp - 6); emit('toll', {}); }
      }
    }
    emit(type, e);
    if (type === 'shot') afterShot(f, me, e, targets, emit);
    if (type === 'roll') afterRoll(f, me, emit);
  };
}

/** Things that go on by themselves: fires on the ground, blows that come back, the raven, a gun loaded by the gallop. */
export function stepCharms(f, me, targets, dt, emit, ride) {
  const { rules } = f.traits;
  f.pounce = Math.max(0, f.pounce - dt);
  if (f.burning !== null) {
    if (me.roll <= 0) f.burning = null;
    else if ((f.burning -= dt) <= 0) {
      f.burning = 0.1;
      const patch = { x: me.x, z: me.z, r: 0.95, left: 2.4 * rules.trail, tick: 0.12 };
      f.fields.push(patch);
      emit('field', { ...patch, el: f.build.blade.el ?? 'fire' });
    }
  }
  for (let i = f.fields.length - 1; i >= 0; i--) {
    const p = f.fields[i];
    if ((p.left -= dt) <= 0) { f.fields.splice(i, 1); continue; }
    if ((p.tick -= dt) > 0) continue;
    p.tick = 0.5;
    for (const o of around(targets, p, p.r)) {
      // Standing in two patches at once burns no hotter than in one.
      if (f.scorched.get(bodyOf(o)) > f.clock) continue;
      f.scorched.set(bodyOf(o), f.clock + 0.45);
      smite(emit, 'trail', o, p, f.build.blade.el ?? 'fire');
    }
  }
  f.clock += dt;
  for (let i = f.echoes.length - 1; i >= 0; i--) {
    const e = f.echoes[i];
    if ((e.t -= dt) > 0) continue;
    f.echoes.splice(i, 1);
    const o = targets.find((t) => t.id === e.id);
    if (!o) continue;
    emit('charm', { id: 'echo', x: o.x, z: o.z, dx: e.dx, dz: e.dz, el: f.build.blade.el });
    emit('hit', { foe: o, hit: { by: 'charm', id: 'echo', el: null }, dx: e.dx, dz: e.dz, side: 1 });
  }
  if (f.raven && (f.raven.t -= dt) <= 0) {
    const r = f.raven;
    let o = targets.find((t) => t.id === r.id);
    // Its goal is dead: the next one will do.
    if (!o) { o = around(targets, me, 14).sort((a, b) => away(a, me) - away(b, me))[0]; if (o) r.id = o.id; }
    if (o) { emit('peck', { goal: o.id }); smite(emit, 'raven', o, me); }
    r.t = 0.62;
    if (--r.left <= 0) { f.raven = null; emit('raven', { goal: null }); }
  }
  if (ride && rules.saddle && ride.v > 9) loadRounds(f, dt * 0.6 * rules.saddle, emit);
}

/** Somebody died by this hand. hand: 'blade' | 'gun' | 'charm'. */
export function killed(f, me, { x, z, hand, heavy }, targets, emit) {
  const { rules, curses, perks } = f.traits;
  if (f.doom > 0) { f.doom = 0; f.hp = Math.min(100 - f.scar, 30); f.safe = Math.max(f.safe, 0.6); emit('spared', {}); }
  if (hand === 'blade' && perks.has('meat')) { f.breath = f.traits.breath; f.hp = Math.min(100 - f.scar, f.hp + 5); }
  if (hand === 'blade' && heavy && perks.has('again')) f.cool.blade = 0;
  if (curses.has('dry')) f.hp = Math.min(100 - f.scar, f.hp + 14);
  if (rules.debt && hand === 'blade') { f.free = Math.max(f.free, Math.ceil(f.traits.drum * 0.5 * rules.debt)); emit('free', { n: f.free }); }
  if (rules.bones && hand === 'blade' && heavy) burst(f, targets, 'bones', { x, z }, null, emit);
}

/** What the coming shot is made of and what it costs: { hot: 0 or 1 }, or null when there is nothing to shoot with. */
export function spend(f) {
  const { rules } = f.traits;
  f.lastRound = f.doubled = false;
  if (f.free > 0) { f.free--; return { hot: 1, free: true }; }
  if (!f.drum.length) {
    const price = (3.5 * worth(f.build.gun.type) + 1.5) / (rules.veins ?? 1);
    if (!rules.veins || f.hp <= price + 1) return null;
    f.hp -= price;
    f.calm = 0;
    return { hot: 1, bled: true };
  }
  const hot = f.drum.shift() === 'hot' ? 1 : 0;
  if (rules.twice && f.drum.length) { f.drum.shift(); f.doubled = true; }
  f.lastRound = f.drum.length === 0;
  return { hot };
}
export const canShoot = (f) => f.drum.length > 0 || f.free > 0 || (!!f.traits.rules.veins && f.hp > (3.5 * worth(f.build.gun.type) + 1.5) / f.traits.rules.veins + 1);

/** Damage of a blow that a rule strikes by itself, for the server; null if these weapons have no such rule. */
export function charmPower(build, { id, el }) {
  const r = RULES[id], b = r?.blast, item = r && build[r.hand], k = item?.rules?.find((x) => x.id === id)?.k;
  if (!b || !k) return null;
  const base = b.blade ? BLADES[item.type].dmg * 1.5 * b.blade : b.gun ? GUNS[item.type].dmg * (GUNS[item.type].needsAim ? 0.6 : 1) * b.gun : b.dmg;
  return { dmg: base * k * item.power, poise: b.poise, el: el ?? null, marks: b.marks ?? 1, heavy: false, fling: b.fling };
}

/** The leap out of a swap to the blade. */
export function pounceOf(f) {
  const k = f.traits.rules.leap ?? 0;
  if (k) f.pounce = 0.8;
  return SWAP.leap * (1 + 0.7 * k);
}
