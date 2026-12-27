import test from 'node:test';
import assert from 'node:assert/strict';
import { BLADES, GUNS, ELEMENTS } from './arsenal.js';
import { PLACES } from './world.js';
import { NICKS, ELEMENT_NICKS, KINDS_RU, ORIGINS, PASTS, DEEDS, OWNERS } from './names.js';

const types = Object.keys({ ...BLADES, ...GUNS });
const sources = ['coyote', 'gunman', 'cutter', 'dead', 'brute', 'hangman', 'chest', 'satchel', 'grave', 'cart', 'smith'];
const all = groups => Object.values(groups).flat();
const names = [...all(NICKS), ...all(ELEMENT_NICKS)];
const normalize = text => text.toLowerCase().replaceAll('ё', 'е');

function russian(text) {
  assert.match(text, /^[А-ЯЁ][а-яёА-ЯЁ0-9 ,.—-]*$/u);
  assert.equal(text, text.trim());
  assert.doesNotMatch(text, /  /);
}

function groups(data, keys, count, minimum = false) {
  assert.deepEqual(Object.keys(data).sort(), [...keys].sort());
  for (const [key, lines] of Object.entries(data)) {
    assert.ok(Array.isArray(lines));
    assert.ok(minimum ? lines.length >= count : lines.length === count, key);
  }
}

test('Прозвища и названия по типам и стихиям', () => {
  groups(NICKS, types, 60, true);
  groups(ELEMENT_NICKS, ELEMENTS, 25);
  groups(KINDS_RU, types, 6);
  for (const name of names) assert.match(name, /^[А-ЯЁ][а-яё]*(?: [а-яё]+){0,2}$/u);
  for (const kind of all(KINDS_RU)) assert.match(kind, /^[А-ЯЁ][а-яё]+ [а-яё]+$/u);
});

test('Место находки и день указаны один раз', () => {
  groups(ORIGINS, sources, 12);
  for (const line of all(ORIGINS)) {
    assert.ok(line.length <= 70, line);
    assert.match(line, /^[^{}]+\. \{place\}, день \{day\}\.$/u);
    for (const { name } of Object.values(PLACES)) {
      const filled = line.replace('{place}', name).replace('{day}', '9999');
      russian(filled);
      assert.ok(filled.length <= 70, filled);
    }
  }
});

test('Предыстории подходят указанным типам', () => {
  assert.equal(PASTS.length, 120);
  for (const story of PASTS) {
    assert.ok(story.text.length <= 90, story.text);
    assert.match(story.text, /^[^.]+\.$/u);
    if ('types' in story) {
      assert.ok(Array.isArray(story.types) && story.types.length);
      assert.equal(new Set(story.types).size, story.types.length);
      for (const type of story.types) assert.ok(types.includes(type), type);
    }
  }
});

test('Нет повторов, лишних подстановок и посторонних знаков', () => {
  const seen = new Set();
  const origins = new Set(all(ORIGINS));
  for (const line of [...names, ...all(KINDS_RU), ...all(ORIGINS), ...PASTS.map(s => s.text)]) {
    if (!origins.has(line)) russian(line);
    const key = normalize(line);
    assert.ok(!seen.has(key), line);
    seen.add(key);
  }
});

// Частые корни с приставками и чередованиями. Для прочих слов сравниваем начало основы.
const families = [
  /^(?:с|раз|в|вы|про|у)?бит/, /^(?:за|об|с|про|вы|кость|косто)?лом/,
  /^(?:за|с|вы|раз|лесо)?руб/, /^(?:пере|с|об|вы)?рез/,
  /^(?:дву)?ру(к|чн)/, /^дв(?:а|е$|о(?!р)|у)/, /^од(?:ин|н)/,
  /^(?:вы)?стрел/, /^(?:ското)?могил/, /^(?:с|про|вы|рас)?ход/,
  /^(?:про|пере|на|раз|с)?бо[йяе]/, /^кост[ьеия]/, /^кров/,
  /^пул[яиеью]/, /^вдов/, /^плеч/, /^голов/, /^брат/, /^долг/,
];
const skip = new Set('без в во за из к между на над от перед по под при сквозь с со у через и до вдоль для против'.split(' '));

test('У каждого корня не более семи прозвищ', () => {
  const byRoot = new Map();
  for (const name of names) {
    for (const word of normalize(name).split(' ')) {
      if (skip.has(word)) continue;
      const keys = [word.slice(0, 4), ...families.filter(pattern => pattern.test(word))];
      for (const key of keys) {
        if (!byRoot.has(key)) byRoot.set(key, new Set());
        byRoot.get(key).add(name);
      }
    }
  }
  for (const [root, group] of byRoot) assert.ok(group.size <= 7, [root, ...group].join(' — '));
});

test('Счёт убийств от нуля до 9999', () => {
  assert.equal(DEEDS(0), 'В этих руках оружие ещё никого не убило.');
  const forms = { one: 'убийство', few: 'убийства', many: 'убийств' };
  const rules = new Intl.PluralRules('ru');
  for (let n = 1; n <= 9999; n++) {
    const line = DEEDS(n);
    russian(line);
    assert.equal(line, `В этих руках — ${n} ${forms[rules.select(n)]}.`);
  }
});

test('Имена владельцев остаются без изменений', () => {
  const names = ['Анна', 'Пётр', 'Илья', 'Фома', 'Вера', 'Семён'];
  assert.equal(OWNERS([]), 'Прежние владельцы неизвестны.');
  for (let n = 1; n <= 6; n++) {
    const sample = names.slice(0, n);
    const line = OWNERS([...sample]);
    russian(line);
    assert.equal(line, (n === 1 ? 'Прежний владелец — ' : 'Прежние владельцы — ') + sample.join(', ') + '.');
  }
});
