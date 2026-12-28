// Where weapons come from: what drops, how it is named, what the smith may change, how it reads on the card.
import { BLADES, ELEMENTS, GUNS, reactionOf } from './arsenal.js';
import { CURSES, RULES } from './charms.js';
import { DEEDS, ELEMENT_NICKS, KINDS_RU, NICKS, ORIGINS, OWNERS, PASTS } from './names.js';
import { SKILLS } from './skills.js';
import { clamp } from './world.js';

export const BAG = 12;
export const PRICE = { reforge: { ash: 5 }, graft: { ash: 10, brand: 1 } };
export const AURAS = ['embers', 'drip', 'moths', 'whisper', 'frost', 'flies', 'ash', 'chain', 'feathers', 'eyes', 'lantern', 'hair'];
const METALS = ['iron', 'iron', 'iron', 'brass', 'bone', 'black'];
const LIMIT = { power: [0.85, 1.2], rule: [0.4, 1.2] };

const pick = (r, list) => list[Math.floor(r() * list.length)];
const between = (r, a, b) => a + (b - a) * r();
const two = (v) => Math.round(v * 100) / 100;
export const handOf = (item) => (item.type in BLADES ? 'blade' : 'gun');

/**
 * 1 a plain thing, 2 with a rule, 3 rare and often cursed, 4 what people kill each other for.
 * luck shifts the odds: 0 for somebody new (six out of seven finds are plain), about 2 after a long road, more for the big ones.
 * A better thing is a stranger thing, not a stronger one: the damage hardly grows, so nobody ends up killing everything with one blow.
 */
export function rankOf(r, luck = 0) {
  const odds = [86 * 0.68 ** luck, 12.5 * 1.12 ** luck, 1.5 * 1.7 ** luck, 0.12 * 2.1 ** luck];
  let at = r() * odds.reduce((a, b) => a + b);
  return odds.findIndex((w) => (at -= w) < 0) + 1 || 1;
}

const allowed = (type) => Object.keys(RULES).filter((id) => RULES[id].hand === (type in BLADES ? 'blade' : 'gun') && !RULES[id].not?.includes(type));

/**
 * from: which enemy or hiding place gave it (a key of ORIGINS). hand: 'blade', 'gun' or nothing for either.
 * A weak body may carry a splendid rule: power and rules are rolled apart on purpose.
 */
export function makeItem(r, { id, rank = 1, hand = null, type = null, from = 'chest', place = '', day = 1, owner = '' }) {
  type ??= pick(r, Object.keys(hand === 'gun' || (!hand && r() < 0.5) ? GUNS : BLADES));
  const el = rank > 1 || r() < 0.3 ? pick(r, ELEMENTS) : null, rules = [], pool = allowed(type);
  for (let i = [0, 0, 1, 1, 2][rank]; i > 0; i--) rules.push({ id: pool.splice(Math.floor(r() * pool.length), 1)[0], k: two(rank === 2 ? between(r, 0.5, 0.85) : between(r, 0.8, 1.1)) });
  const own = Object.keys(CURSES).filter((c) => !CURSES[c].hand || CURSES[c].hand === (type in BLADES ? 'blade' : 'gun'));
  const pasts = PASTS.filter((p) => !p.types || p.types.includes(type));
  return {
    id, type, el, rank, rules,
    curse: r() < [0, 0, 0.12, 0.55, 1][rank] ? pick(r, own) : null,
    aura: rank > 1 ? pick(r, AURAS) : null,
    power: two(between(r, 0.88, 0.98) + rank * 0.03),
    nick: pick(r, el && r() < 0.3 ? ELEMENT_NICKS[el] : NICKS[type]),
    make: pick(r, KINDS_RU[type]),
    parts: Object.fromEntries(['barrel', 'drum', 'grip', 'hammer', 'extra', 'stock', 'blade', 'guard'].map((p) => [p, Math.floor(r() * 12)])),
    metal: pick(r, METALS), wear: two(rank === 1 ? between(r, 0.55, 1) : between(r, 0.1, 0.8)),
    story: { from: pick(r, ORIGINS[from]).replace('{place}', place).replace('{day}', day), past: rank > 1 ? pick(r, pasts).text : null, kills: 0, owners: owner ? [owner] : [] },
  };
}

/** What is always there, however often one dies. It cannot be sold, lost or given away. */
export const rusty = () => ({
  blade: { id: 'rust-blade', type: 'sabre', el: null, rank: 0, rules: [], curse: null, aura: null, power: 0.85, nick: 'Ничья', make: 'Ржавая сабля', parts: {}, metal: 'iron', wear: 1, story: { from: 'Лежала рядом, когда ты очнулся.', past: null, kills: 0, owners: [] } },
  gun: { id: 'rust-gun', type: 'revolver', el: null, rank: 0, rules: [], curse: null, aura: null, power: 0.85, nick: 'Осечка', make: 'Ржавый револьвер', parts: {}, metal: 'iron', wear: 1, story: { from: 'Лежал рядом, когда ты очнулся.', past: null, kills: 0, owners: [] } },
});
export const isRust = (item) => item.rank === 0;

// ---------- the smith ----------

/** A little up or a little down: the risk is the point. */
export function reforge(r, item) {
  const next = structuredClone(item);
  next.power = two(clamp(item.power + between(r, -0.03, 0.045), ...LIMIT.power));
  for (const rule of next.rules) rule.k = two(clamp(rule.k + between(r, -0.04, 0.06), ...LIMIT.rule));
  return next;
}

/** Why a rule cannot be moved, in words, or null. */
export function graftTrouble(from, to) {
  if (!from.rules.length) return 'В этом оружии нечего пересаживать.';
  if (handOf(from) !== handOf(to)) return 'Правило клинка не приживётся на стволе, и наоборот.';
  if (isRust(to)) return 'Ржавчина ничего не держит.';
  if (to.rules.length > 1) return 'Два правила уже есть, третье не войдёт.';
  if (RULES[from.rules[0].id].not?.includes(to.type)) return 'На этом стволе такое правило не работает.';
  if (to.rules.some((x) => x.id === from.rules[0].id)) return 'Такое правило здесь уже есть.';
  return null;
}

/** Breaks one weapon; its first rule moves into another and is weaker there. */
export function graft(r, from, to) {
  const next = structuredClone(to), { id, k } = from.rules[0];
  next.rules.push({ id, k: two(Math.max(LIMIT.rule[0], k * between(r, 0.6, 0.8))), graft: true });
  next.rank = Math.max(2, next.rank);
  next.aura ??= from.aura;
  return next;
}

// ---------- the card ----------

const TYPES = {
  knife: 'Частые короткие удары. В спину бьёт в полтора раза сильнее.',
  sabre: 'Ровный клинок: и по толпе, и один на один.',
  axe: 'Медленно и тяжело. Ломает стойку.',
  greatsword: 'Размашистый и длинный. Каждый удар готовь заранее.',
  revolver: 'Барабан на шесть. Держи кнопку: точный выстрел сильнее почти вдвое.',
  pistols: 'Две обоймы по пять. Держи кнопку и беги.',
  sawnoff: 'Два ствола, два выстрела. Чем ближе, тем страшнее, и толкает тебя назад.',
  musket: 'Одна пуля, зато насквозь. Чтобы зарядить, нужно четыре попадания клинком.',
};
const EL = { fire: 'Огонь', rot: 'Гниль', storm: 'Буря', blood: 'Кровь' };
const MARKS = { fire: 'жжёт', rot: 'травит и замедляет', storm: 'расшатывает стойку', blood: 'открывает кровь' };
const KIND = { explosion: 'взрыв', spread: 'пожар на соседей', cauterize: 'лечит тебя', collapse: 'валит с ног', wither: 'враг слабеет', rupture: 'вся кровь разом' };

/** { name, kind, lines: [{ tone: 'stat' | 'rule' | 'curse' | 'story', text }] } */
export function describe(item) {
  const lines = [], add = (tone, text) => text && lines.push({ tone, text }), off = Math.round((item.power - 1) * 100);
  add('stat', TYPES[item.type]);
  if (off) add('stat', `${off > 0 ? '+' : '−'}${Math.abs(off)}% к урону`);
  if (item.el && handOf(item) === 'blade') add('stat', `Метка ${MARKS[item.el]}. Стволом другой стихии её можно взорвать.`);
  if (item.el && handOf(item) === 'gun') {
    add('stat', `Метка ${MARKS[item.el]}. Клинком другой стихии её можно взорвать.`);
    // What this barrel does to marks of the other elements.
    add('stat', `Чужая метка даёт: ${ELEMENTS.filter((e) => e !== item.el).map((e) => `${EL[e].toLowerCase()} — ${KIND[reactionOf(e, item.el).kind]}`).join(', ')}.`);
  }
  add('stat', `Приём: ${SKILLS[item.type].name.toLowerCase()}`);
  for (const { id, k, graft: moved } of item.rules) add('rule', RULES[id].text(k) + (moved ? ' Пересажено.' : ''));
  if (item.curse) add('curse', CURSES[item.curse].text);
  add('story', item.story.from);
  add('story', item.story.past);
  add('story', DEEDS(item.story.kills));
  if (item.story.owners.length) add('story', OWNERS(item.story.owners));
  return { name: item.nick, kind: item.el ? `${item.make} · ${EL[item.el].toLowerCase()}` : item.make, lines };
}
