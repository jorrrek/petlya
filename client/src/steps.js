// The first evening of a newcomer: one short word at a time, said when it is needed and gone when it is done.
// Whoever has any experience never sees it.
const KEY = 'petlya-steps';

/** Each step: when it is worth saying, when it is done, and how long it may stay. The first one that fits is on the screen. */
const STEPS = [
  { id: 'heal', keys: '1: перевязать рану', touch: 'Кнопка с бинтом: перевязать рану', when: (s) => s.hp < 55, done: (s, at) => s.hp > at.hp + 5, most: 9 },
  { id: 'gun', keys: 'Удары клинком дали патроны. Q: взять ствол', touch: 'Удары клинком дали патроны. Кнопка со стрелками: взять ствол', when: (s) => s.foe < 25 && s.rounds > 1 && s.hand === 'blade', done: (s) => s.hand === 'gun', most: 10 },
  { id: 'hit', keys: 'Мышь: удар. Зажми, чтобы ударить сильнее', touch: 'Большая кнопка: удар. Зажми, чтобы ударить сильнее', when: (s) => s.foe < 22 && !s.riding, done: (s) => s.rounds > 0, most: 12 },
  { id: 'parry', keys: 'Правая кнопка в миг удара: парировать. Пробел: уклон', touch: 'Щит в миг удара: парировать. Стрелки: уклон', when: (s) => s.foe < 14 && !s.riding, done: () => false, most: 9 },
  { id: 'walk', keys: 'WASD: идти', touch: 'Веди пальцем слева: идти', when: () => true, done: (s, at) => Math.hypot(s.x - at.x, s.z - at.z) > 4, most: 30 },
  { id: 'board', keys: 'У лавки висит доска. Подойди, нажми F и возьми заказ', touch: 'У лавки висит доска. Подойди и возьми заказ', when: (s) => s.town && !s.job, done: (s) => !!s.job, most: 90 },
  { id: 'horse', keys: 'H: позвать коня. F: сесть в седло', touch: 'Свисток: позвать коня. Подойди и сядь в седло', when: (s) => s.job && !s.riding, done: (s) => s.riding, most: 45 },
  { id: 'ride', keys: 'Держись метки на компасе. F: слезть', touch: 'Держись метки на компасе', when: (s) => s.job && s.riding, done: (s) => s.gap < 70 || s.foe < 30, most: 25 },
];

/** say(text or null) puts the line on the screen; touch() is true on a phone. */
export function createSteps({ say, touch, fresh }) {
  let past;
  try { past = new Set(JSON.parse(localStorage.getItem(KEY) ?? '[]')); } catch { past = new Set(); }
  if (!fresh) for (const s of STEPS) past.add(s.id);
  let now = null, left = 0, start = null, wait = 0;
  function finish() {
    past.add(now.id);
    localStorage.setItem(KEY, JSON.stringify([...past]));
    now = null;
    say(null);
  }
  return {
    get over() { return past.size >= STEPS.length; },
    /** s: { x, z, hp, rounds, hand, riding, town, job, gap: way to the mark, foe: way to the nearest enemy, busy } */
    update(dt, s) {
      if ((wait -= dt) > 0 || past.size >= STEPS.length) return;
      wait = 0.2;
      if (s.busy) { if (now) { now = null; say(null); } return; }
      if (now && (now.done(s, start) || (left -= 0.2) <= 0)) finish();
      const next = STEPS.find((o) => !past.has(o.id) && o.when(s));
      if (next === now || (!next && !now)) return;
      now = next ?? null;
      if (now) { left = now.most; start = { ...s }; }
      say(now && (touch() ? now.touch : now.keys));
    },
  };
}
