// What the hanged one learns: thirty knots, three branches. Every knot changes how one fights, none is a bare number.
// A knot can be tied once any knot under it is tied. There are fewer points than knots, so everybody ends up different.

export const BRANCHES = {
  gunman: { name: 'Стрелок', text: 'Патроны, прицел, последний миг' },
  butcher: { name: 'Мясник', text: 'Тяжёлые удары и сломанные кости' },
  hanged: { name: 'Висельник', text: 'Чем ближе смерть, тем ты опаснее' },
};

/** row 0 is the bottom of the rope; col is only for the picture, -1 to 1. from: any one of these must be tied before. */
export const TREE = {
  warm: { branch: 'gunman', row: 0, col: 0, from: [], name: 'Тёплый ствол', text: 'После удара клинком рука помнит ствол вдвое дольше: быстрый выхват успевает чаще.' },
  moment: { branch: 'gunman', row: 1, col: -0.5, from: ['warm'], name: 'Последний миг', text: 'Уклон в последний миг кладёт патрон в ствол.' },
  steady: { branch: 'gunman', row: 1, col: 0.5, from: ['warm'], name: 'Твёрдая рука', text: 'Прицел сходится на треть быстрее.' },
  lungs: { branch: 'gunman', row: 2, col: -1, from: ['moment'], name: 'Третий вдох', text: 'Дыхания хватает на три уклона подряд.' },
  seventh: { branch: 'gunman', row: 2, col: 0, from: ['moment', 'steady'], name: 'Седьмой', text: 'В любой ствол входит на патрон больше.' },
  stroll: { branch: 'gunman', row: 2, col: 1, from: ['steady'], name: 'На ходу', text: 'Целишься, не сбавляя шага.' },
  smoke: { branch: 'gunman', row: 3, col: -1, from: ['lungs', 'seventh'], name: 'Дымный след', text: 'Каждый выстрел приближает приём клинка на секунду.' },
  alloy: { branch: 'gunman', row: 3, col: 0, from: ['seventh'], name: 'Чужая кровь', text: 'Столкнул две стихии: в стволе два новых патрона.' },
  brow: { branch: 'gunman', row: 3, col: 1, from: ['stroll', 'seventh'], name: 'Между глаз', text: 'Прицельный выстрел по тому, кто ранен больше чем наполовину, бьёт на 45% сильнее.' },
  draw: { branch: 'gunman', row: 4, col: 0, from: ['smoke', 'alloy', 'brow'], name: 'Быстрее верёвки', text: 'Быстрый выхват не тратит патрон.' },

  weight: { branch: 'butcher', row: 0, col: 0, from: [], name: 'Тяжёлая рука', text: 'Сильный удар набирает полную силу на треть быстрее.' },
  rooted: { branch: 'butcher', row: 1, col: -0.5, from: ['weight'], name: 'Вкопанный', text: 'Пока замахиваешься сильным ударом, тебя не сбить, и раны на треть мельче.' },
  handful: { branch: 'butcher', row: 1, col: 0.5, from: ['weight'], name: 'Полная горсть', text: 'Сильный удар даёт ещё один патрон.' },
  span: { branch: 'butcher', row: 2, col: -1, from: ['rooted'], name: 'Размах', text: 'Клинок достаёт на полшага дальше.' },
  breaker: { branch: 'butcher', row: 2, col: 0, from: ['rooted', 'handful'], name: 'Костолом', text: 'Стойка и части тела ломаются на треть быстрее.' },
  swing: { branch: 'butcher', row: 2, col: 1, from: ['handful'], name: 'С разворота', text: 'После уклона цепь начинается сразу с последнего удара.' },
  prone: { branch: 'butcher', row: 3, col: -1, from: ['span', 'breaker'], name: 'Лежачего бьют', text: 'По тому, кто сбит, урон на 40% больше.' },
  meat: { branch: 'butcher', row: 3, col: 0, from: ['breaker'], name: 'Мясной ряд', text: 'Убил клинком: дыхание полное, и 5 здоровья вернулись.' },
  again: { branch: 'butcher', row: 3, col: 1, from: ['swing', 'breaker'], name: 'Ещё раз', text: 'Убил сильным ударом: приём клинка снова готов.' },
  axe: { branch: 'butcher', row: 4, col: 0, from: ['prone', 'meat', 'again'], name: 'Казнь', text: 'Сильный удар в полную силу убивает того, у кого осталась пятая часть здоровья. Больших только ломает.' },

  hide: { branch: 'hanged', row: 0, col: 0, from: [], name: 'Дублёная кожа', text: 'Чем глубже шрамы, тем мельче новые раны. До трети.' },
  heat: { branch: 'hanged', row: 1, col: -0.5, from: ['hide'], name: 'Шрамы греют', text: 'Чем глубже шрамы, тем сильнее бьёшь. До +35%.' },
  edge: { branch: 'hanged', row: 1, col: 0.5, from: ['hide'], name: 'На краю', text: 'Пока здоровья меньше трети, приёмы готовятся вдвое быстрее.' },
  spite: { branch: 'hanged', row: 2, col: -1, from: ['heat'], name: 'Злоба', text: 'Тяжёлая рана даёт три патрона.' },
  toll: { branch: 'hanged', row: 2, col: 0, from: ['heat', 'edge'], name: 'Кровь за кровь', text: 'Пять секунд после тяжёлой раны каждый удар клинком возвращает 4 здоровья.' },
  slack: { branch: 'hanged', row: 2, col: 1, from: ['edge'], name: 'Слабый узел', text: 'Пока здоровья меньше трети, уклоны не тратят дыхание.' },
  stitch: { branch: 'hanged', row: 3, col: -1, from: ['spite', 'toll'], name: 'Грубый шов', text: 'Перевязка затягивает и часть шрама.' },
  dark: { branch: 'hanged', row: 3, col: 0, from: ['toll'], name: 'Ночной', text: 'Ночью раны затягиваются прямо в бою.' },
  digger: { branch: 'hanged', row: 3, col: 1, from: ['slack', 'toll'], name: 'Свой могильщик', text: 'После смерти теряешь на ступень меньше.' },
  doom: { branch: 'hanged', row: 4, col: 0, from: ['stitch', 'dark', 'digger'], name: 'Отсрочка', text: 'Смертельный удар даёт пять секунд. Успел убить: живёшь дальше. Раз в две минуты.' },
};

export const MOST_LEVEL = 18;
/** Experience for the next level after `level`. */
export const toNext = (level) => 60 + level * 38;
export const WORTH = { coyote: 7, gunman: 13, cutter: 13, dead: 10, brute: 60, hangman: 520, rider: 20, raider: 20 };

/** { level, left: experience towards the next one, next } for a total of experience. */
export function levelOf(xp) {
  let level = 0, left = xp;
  while (level < MOST_LEVEL && left >= toNext(level)) left -= toNext(level++);
  return { level, left: level === MOST_LEVEL ? 0 : left, next: toNext(level) };
}

export const canTie = (perks, id, points) => Object.hasOwn(TREE, id) && !perks.includes(id) && points > 0 && (!TREE[id].from.length || TREE[id].from.some((k) => perks.includes(k)));
/** Only what could honestly have been tied, in the order it was. */
export function honest(perks, points) {
  const out = [];
  for (const id of Array.isArray(perks) ? perks : []) if (canTie(out, id, points - out.length)) out.push(id);
  return out;
}
