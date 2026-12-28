// The bag: what is in the hands, what is carried, the smith's two services and a trade with another player.
import { GUN_PARTS } from './arms.js';
import { graftTrouble, isRust } from '../../shared/forge.js';
import { button, el, menuHead, opened, register } from './menu.js';
import './menu-bag.css';

const SLOTS = 12;
const PRESS_GAP_MS = 350; // a double tap must not pass for two decisions
const ARMED_MS = 4000;
const CHANGED_MS = 1200; // accepting is locked this long after the offer changes
const PRICE_NAMES = { ash: 'пепел', hide: 'шкуры', bone: 'кости', brand: 'клеймо' };
const GOODS = [['ash', 'Пепел', 'кузнецу'], ['brand', 'Клеймо', 'кузнецу'], ['hide', 'Шкуры', 'лавочнику'], ['bone', 'Кости', 'лавочнику']];
const HANDS = [['blade', 'Клинок в руке'], ['gun', 'Ствол в руке']];

// A price is a ready string or an amount of goods, such as { ash: 5 }.
const priceText = (price, goods) => (typeof price === 'string' ? price
  : Object.entries(price ?? {}).map(([key, n]) => `${PRICE_NAMES[key] ?? key} ${n} (есть ${goods?.[key] ?? 0})`).join(', '));
const affordable = (price, goods) => typeof price === 'string' || Object.entries(price ?? {}).every(([key, n]) => (goods?.[key] ?? 0) >= n);
const isGun = (item) => item.type in GUN_PARTS;

const percent = (item) => Math.round((item.power - 1) * 100);
const signed = (n) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n)}%`;

// The card's lines under headings, so that the eye finds the rule without reading everything.
const SECTIONS = [
  ['Особое правило', (l) => l.tone === 'rule'],
  ['Проклятие', (l) => l.tone === 'curse'],
  ['Как бьёт', (l) => l.tone === 'stat' && !/^(Метка|Чужая метка|Приём:|[+−]\d)/.test(l.text)],
  ['Метка стихии', (l) => l.tone === 'stat' && /^(Метка|Чужая метка)/.test(l.text)],
  ['История', (l) => l.tone === 'story'],
];
export function words(says, parent) {
  for (const [name, mine] of SECTIONS) {
    const lines = says.lines.filter(mine);
    if (!lines.length) continue;
    el('h4', '', parent, name);
    for (const line of lines) el('p', line.tone, parent, line.text);
  }
}

/** Better or worse than what is held, row by row. */
export function compare(item, held, describe, parent) {
  const table = el('dl', 'compare', parent), says = describe(item), mine = describe(held);
  const skill = (s) => s.lines.find((l) => l.text.startsWith('Приём:'))?.text.slice(7) ?? 'нет';
  const element = (s) => s.kind.split(' · ')[1] ?? 'нет';
  const row = (label, now, then, tone) => {
    el('dt', '', table, label);
    el('dd', tone ?? '', table, now);
    el('dd', 'then', table, then);
  };
  el('dt', '', table);
  el('dd', 'cap', table, 'Это');
  el('dd', 'cap then', table, `В руке: ${mine.name}`);
  const by = percent(item) - percent(held);
  row('Качество', `${signed(percent(item))} ${by > 0 ? `▲ выше на ${by}` : by < 0 ? `▼ ниже на ${-by}` : '= так же'}`, signed(percent(held)), by > 0 ? 'better' : by < 0 ? 'worse' : '');
  row('Приём', skill(says), skill(mine));
  row('Стихия', element(says), element(mine));
  const special = (i) => (i.rules.length ? `есть${i.curse ? ', с проклятием' : ''}` : i.curse ? 'только проклятие' : 'нет');
  row('Правило', special(item), special(held));
}

export function createBag({ root, portraits, describe, on }) {
  let state = null;
  let shown = ''; // the state last built
  let picked = null; // id of the item on the card
  let graft = null; // { from, to } while a rule is being moved; `to` is null until chosen
  let armed = null; // { key, at } after the first press of an irreversible button
  let armedTimer = 0;
  let offerKey = '';
  let changedAt = -Infinity;

  const panel = el('section', 'menu bag');
  panel.setAttribute('role', 'dialog');
  const head = menuHead(panel, 'bag', dismiss);
  const body = el('div', 'menu-body bag-body', panel);
  const side = el('div', 'bag-side', body);
  const hands = el('div', 'bag-hands', side);
  const deal = el('div', 'bag-deal', side);
  const caption = el('h4', 'bag-caption', side);
  const grid = el('div', 'bag-grid', side);
  const purse = el('dl', 'bag-goods', side);
  const accept = el('div', 'bag-accept', side);
  const card = el('div', 'bag-card', body);

  const everything = () => [state.blade, state.gun, ...state.bag, ...(state.trade?.theirs ?? [])].filter(Boolean);
  const find = (id) => everything().find((item) => item.id === id);
  const inHands = (id) => id === state.blade?.id || id === state.gun?.id;
  const isTheirs = (id) => Boolean(state.trade?.theirs.some((item) => item.id === id));
  const heldFor = (item) => state[isGun(item) ? 'gun' : 'blade'];

  function dismiss() {
    const trading = Boolean(state?.trade);
    api.close();
    if (trading) on.closeTrade();
    on.close();
  }

  function onKey(e) {
    if (e.code !== 'Escape') return;
    e.preventDefault();
    if (!graft) return dismiss();
    graft = null; // the first Escape only steps back
    build();
  }

  function picture(item, parent, width) {
    const canvas = el('canvas', '', parent);
    canvas.width = width;
    canvas.height = width / 2;
    portraits.draw(item, canvas);
    return canvas;
  }

  function choose(id) {
    armed = null;
    if (!graft) picked = id;
    else if (id !== graft.from && !isTheirs(id)) graft.to = id;
    else return;
    build();
  }

  function tile(item, parent, label) {
    const node = button('bag-tile', parent, undefined, () => choose(item.id));
    const text = describe(item);
    node.setAttribute('aria-label', text.name);
    node.setAttribute('aria-pressed', item.id === picked);
    if (item.el) node.classList.add(item.el);
    if (graft?.from === item.id) node.classList.add('donor');
    if (graft?.to === item.id) node.classList.add('heir');
    if (state.trade?.mine.includes(item.id)) node.classList.add('offered');
    if (label) el('small', '', node, label);
    picture(item, node, 320);
    el('b', '', node, text.name);
    const held = heldFor(item);
    if (held && held.id !== item.id && !inHands(item.id)) {
      const by = percent(item) - percent(held);
      if (by) el('em', by > 0 ? 'better' : 'worse', node, `${by > 0 ? '▲' : '▼'}${Math.abs(by)}%`);
    }
    return node;
  }

  // An irreversible button: the first press arms it, a second one after a moment does the deed.
  function twice(parent, className, key, label, note, warning, deed) {
    const hot = armed?.key === key;
    const node = button(`${className}${hot ? ' armed' : ''}`, parent, hot ? warning : label, () => {
      if (armed?.key === key) {
        if (performance.now() - armed.at < PRESS_GAP_MS) return;
        armed = null;
        deed();
      } else {
        armed = { key, at: performance.now() };
        clearTimeout(armedTimer);
        armedTimer = setTimeout(() => {
          armed = null;
          if (state) build();
        }, ARMED_MS);
      }
      build();
    });
    el('small', '', node, hot ? 'нажми ещё раз' : note);
    return node;
  }

  function service(parent, label, note, off, run, main) {
    const node = button(main ? 'act main' : 'act', parent, label, run);
    el('small', '', node, note);
    node.disabled = off;
  }

  function smithWork(item, parent) {
    const price = state.price ?? {}, rust = isRust(item);
    const tell = el('div', 'smith-tell', parent.parentNode);
    parent.before(tell);
    el('p', '', tell, 'Перековать: урон и сила правила чуть сдвинутся, могут и упасть.');
    el('p', '', tell, 'Пересадить: оружие сломается, правило уйдёт в другое и ослабнет.');
    const poor = (p) => (affordable(p, state.goods) ? '' : 'не хватает: ');
    service(parent, 'Перековать', rust ? 'ржавое не перековать' : poor(price.reforge) + priceText(price.reforge, state.goods),
      rust || !affordable(price.reforge, state.goods), () => on.reforge(item.id), true);
    const empty = !item.rules.length;
    service(parent, 'Пересадить', empty ? 'здесь нет правила' : poor(price.graft) + priceText(price.graft, state.goods),
      empty || !affordable(price.graft, state.goods), () => { graft = { from: item.id, to: null }; build(); });
  }

  function actions(item, parent) {
    const id = item.id;
    if (state.trade) {
      if (isTheirs(id)) return void el('p', 'note', parent, 'Это предлагает другой игрок.');
      if (inHands(id)) return void el('p', 'note', parent, 'То, что в руках, не обменять.');
      const offered = state.trade.mine.includes(id);
      service(parent, offered ? 'Забрать' : 'Предложить', offered ? 'убрать из обмена' : 'положить в обмен', false, () => {
        // Whatever the server says next, nobody has agreed to the new offer yet.
        state.trade.mineOk = state.trade.theirsOk = false;
        on.offer(id);
        build();
      }, !offered);
    } else if (state.shop === 'smith') {
      smithWork(item, parent);
    } else if (inHands(id)) {
      el('p', 'note', parent, 'Уже в руке. Выбери что-нибудь из сумки, чтобы сравнить.');
    } else {
      const held = heldFor(item);
      service(parent, 'Взять в руки', held ? `вместо «${describe(held).name}»` : 'в руку', false, () => on.equip(id), true);
      twice(parent, 'act danger', `drop ${id}`, 'Выбросить', 'останется на земле', 'Точно?', () => on.drop(id));
    }
  }

  function itemCard(item) {
    const scroll = el('div', 'bag-text', card);
    picture(item, scroll, 960);
    const text = describe(item);
    el('h3', '', scroll, text.name);
    el('div', 'kind', scroll, inHands(item.id) ? `${text.kind} · в руке` : isTheirs(item.id) ? `${text.kind} · чужое` : text.kind);
    const held = heldFor(item);
    if (held && held.id !== item.id) compare(item, held, describe, scroll);
    else el('p', 'stat', scroll, `Урон ${signed(percent(item))} · ${text.lines.find((l) => l.text.startsWith('Приём:'))?.text ?? ''}`);
    words(text, scroll);
    if (held && held.id !== item.id && (held.rules.length || held.curse)) {
      const rival = el('div', 'held-now', scroll);
      el('h4', '', rival, `Сейчас в руке: ${describe(held).name}`);
      for (const line of describe(held).lines) if (line.tone === 'rule' || line.tone === 'curse') el('p', line.tone, rival, line.text);
    }
    const row = el('div', 'bag-actions', card);
    actions(item, row);
  }

  function graftCard(from, to) {
    const scroll = el('div', 'bag-text', card);
    const pair = el('div', 'graft', scroll);
    const half = (item, className, label) => {
      const node = el('figure', className, pair);
      el('figcaption', '', node, label);
      if (!item) return void el('p', 'empty', node, 'Выбери слева оружие, которое получит правило');
      picture(item, node, 480);
      el('b', '', node, describe(item).name);
      for (const line of describe(item).lines) if (line.tone === 'rule') el('p', 'rule', node, line.text);
    };
    half(from, 'donor', 'Сломается');
    half(to, 'heir', 'Получит правило');
    const no = to && graftTrouble(from, to);
    el('p', no ? 'curse' : 'stat', scroll, no || 'Сломанное оружие не вернуть. Правило приживётся слабее, чем было.');
    el('p', 'stat', scroll, `Нужно: ${priceText(state.price?.graft, state.goods)}.`);
    const row = el('div', 'bag-actions', card);
    if (to) {
      const deed = twice(row, 'act main danger', `graft ${from.id} ${to.id}`, 'Сломать и пересадить', 'навсегда', 'Ломаем?', () => {
        const { from: a, to: b } = graft;
        graft = null;
        picked = b;
        on.graft(a, b);
      });
      deed.disabled = Boolean(no);
      service(row, 'Поменять', 'ломать другое', false, () => {
        graft = { from: to.id, to: from.id };
        armed = null;
        build();
      });
    }
    service(row, 'Отмена', 'ничего не менять', false, () => {
      graft = null;
      armed = null;
      build();
    });
  }

  function tradeTable() {
    const { trade } = state;
    const column = (label, items, ok) => {
      const node = el('div', ok ? 'deal-side agreed' : 'deal-side', deal);
      el('h4', '', node, label);
      const list = el('div', 'deal-list', node);
      for (const item of items) tile(item, list);
      if (!items.length) el('p', 'empty', list, 'Пусто');
      el('p', 'deal-state', node, ok ? 'Согласен' : 'Думает');
    };
    column('Отдаёшь ты', trade.mine.map(find).filter(Boolean), trade.mineOk);
    column(`Отдаёт ${trade.name}`, trade.theirs, trade.theirsOk);

    const fresh = performance.now() - changedAt < CHANGED_MS;
    const empty = !trade.mine.length && !trade.theirs.length;
    service(accept, fresh ? 'Обмен изменился' : trade.mineOk ? 'Ждём ответа' : 'Согласен',
      empty ? 'сначала предложи что-нибудь' : fresh ? 'посмотри ещё раз' : 'обмен пройдёт, когда согласны оба', fresh || trade.mineOk || empty, () => on.acceptTrade(), true);
    service(accept, 'Отказаться', 'вещи останутся у вас', false, dismiss);
  }

  function goods() {
    purse.replaceChildren();
    for (const [key, label, use] of GOODS) {
      const cell = el('div', '', purse);
      el('dt', '', cell, label);
      el('dd', '', cell, state.goods?.[key] ?? 0);
      el('small', '', cell, use);
    }
  }

  function build() {
    const scrolled = [grid.scrollTop, card.querySelector('.bag-text')?.scrollTop, card.dataset.id];
    if (picked !== null && !find(picked)) picked = null;
    if (graft && !find(graft.from)) graft = null;
    if (graft && graft.to !== null && !find(graft.to)) graft.to = null;
    if (state.shop !== 'smith') graft = null;
    picked ??= (state.bag[0] ?? state.blade)?.id ?? null;

    const { trade } = state;
    const smith = state.shop === 'smith';
    panel.classList.toggle('trading', Boolean(trade));
    panel.classList.toggle('smithing', smith);
    head.title(trade ? 'Обмен' : smith ? 'Кузнец' : null);
    head.info.textContent = trade ? `игрок: ${trade.name}` : smith ? 'Выбери оружие, потом работу' : '';
    goods();
    hands.replaceChildren();
    for (const [slot, label] of HANDS) if (state[slot]) tile(state[slot], hands, label);
    deal.replaceChildren();
    accept.replaceChildren();
    deal.hidden = accept.hidden = !trade;
    if (trade) tradeTable();

    caption.textContent = state.bag.length ? `В сумке ${state.bag.length} из ${SLOTS}` : 'Сумка пуста. Оружие лежит на земле, в тайниках и у торговцев.';
    grid.replaceChildren();
    for (const item of state.bag) tile(item, grid);
    for (let i = state.bag.length; i < SLOTS; i++) el('i', 'bag-slot', grid);
    grid.scrollTop = scrolled[0];

    card.replaceChildren();
    const item = picked === null ? null : find(picked);
    if (graft) graftCard(find(graft.from), graft.to === null ? null : find(graft.to));
    else if (item) itemCard(item);
    card.dataset.id = graft ? 'graft' : picked;
    if (scrolled[2] === card.dataset.id && scrolled[1]) card.querySelector('.bag-text').scrollTop = scrolled[1];
  }

  const api = {
    open(next) {
      if (!panel.isConnected) {
        picked = graft = armed = null;
        shown = offerKey = '';
        changedAt = -Infinity;
        opened('bag');
        root.append(panel);
        addEventListener('keydown', onKey);
      }
      api.update(next);
    },
    update(next) {
      if (!panel.isConnected) return;
      const key = JSON.stringify(next);
      if (key === shown) return;
      shown = key;
      // A copy, so the optimistic reset of the accepts never writes into the caller's object.
      state = structuredClone(next);
      const offer = state.trade ? JSON.stringify([state.trade.mine, state.trade.theirs.map((i) => i.id)]) : '';
      if (offerKey && offer && offer !== offerKey) {
        changedAt = performance.now();
        setTimeout(() => {
          if (panel.isConnected && state.trade) build();
        }, CHANGED_MS + 20);
      }
      offerKey = offer;
      build();
    },
    close() {
      removeEventListener('keydown', onKey);
      clearTimeout(armedTimer);
      panel.remove();
      state = null;
    },
    get isOpen() {
      return panel.isConnected;
    },
  };
  register('bag', { isOpen: () => api.isOpen, close: dismiss, fixed: () => Boolean(state?.trade || state?.shop === 'smith') });
  return api;
}
