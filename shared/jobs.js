// Work from the notice board: three sheets for every game day, the same for everybody. A sheet says whom to look for
// and where they are usually met, but any of them counts wherever he falls: a cleared camp must never leave somebody stuck.
import { POIS, SPAWNS } from './layout.js';
import { PLACES, rng } from './world.js';
import { NOTICE } from './yard.js';

export const BOARD = { x: NOTICE.x, z: NOTICE.z, r: 3 };

/** kinds: who counts; need: how many; pay in coins, xp on top of what the fight itself gave. */
export const WORK = {
  bandits: { kinds: ['gunman', 'cutter', 'rider', 'raider'], need: 4, pay: 3, xp: 40, name: 'Бандиты', title: 'Шайка на дороге', when: 'Днём', lines: ['Останавливают обозы. Возницу нашли без сапог.', 'Забрали лошадей и сына хозяина. Сына вернули мёртвым.', 'Просят за проезд. Потом стреляют в спину.'] },
  coyotes: { kinds: ['coyote'], need: 5, pay: 2, xp: 30, name: 'Койоты', title: 'Койоты у стада', when: 'Днём', lines: ['Режут скот и не едят. Просто режут.', 'Стая больше не боится огня.', 'Утащили собаку вместе с цепью.'] },
  dead: { kinds: ['dead'], need: 6, pay: 3, xp: 45, name: 'Мертвецы', title: 'Мёртвые встают', when: 'Ночью', lines: ['Закопали в среду. В пятницу видели у колодца.', 'Гроб нашли пустым, крышку выбили изнутри.', 'Священник ушёл их успокоить. Теперь он с ними.'] },
  brute: { kinds: ['brute'], need: 1, pay: 4, xp: 60, name: 'Загонщик', title: 'Загонщик', when: 'В любое время', lines: ['Ходит один. Больше ему никто не нужен.', 'Дверь он не открывал. Он через неё прошёл.', 'Четверо пошли за ним. Вернулась одна шляпа.'] },
};

const NAMED = POIS.filter((p) => p.name);
/** The named place a camp belongs to. */
const by = (s) => NAMED.reduce((a, p) => { const d = Math.hypot(p.x - s.x, p.z - s.z); return d < a.d ? { d, p } : a; }, { d: 70, p: null }).p;
const CAMPS = SPAWNS.filter((s) => WORK[s.kind]).map((s) => ({ kind: s.kind, x: s.x, z: s.z, far: Math.hypot(s.x - PLACES.town.x, s.z - PLACES.town.z), place: by(s)?.name })).filter((s) => s.place);

/** The three sheets of a day. The first is always near the town, so that a newcomer has where to begin. */
export function jobsOf(day) {
  const r = rng(day * 6271 + 97), pick = (list) => list[Math.floor(r() * list.length)];
  return [[['bandits', 'coyotes'], 190], [['dead', 'coyotes', 'bandits'], 330], [['brute'], Infinity]].reduce((jobs, [kinds, far]) => {
    const kind = pick(kinds.filter((k) => !jobs.some((j) => j.kind === k))), { x, z, place } = pick(CAMPS.filter((c) => c.kind === kind && c.far < far));
    const { need, pay, xp, title, name, when, lines } = WORK[kind];
    return [...jobs, { i: jobs.length, kind, x, z, place, need, pay, xp, title, name, when, text: pick(lines) }];
  }, []);
}
/** The sheet somebody carries: { day, i, done } from the save, or null when it makes no sense. */
export function jobOf(held) {
  if (!held || !Number.isInteger(held.day) || held.day < 1 || ![0, 1, 2].includes(held.i)) return null;
  const job = jobsOf(held.day)[held.i], done = Math.min(job.need, Math.max(0, Math.floor(Number(held.done)) || 0));
  return { ...job, day: held.day, done, ready: done >= job.need };
}
