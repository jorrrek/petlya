// The bag: what is in the hands, what is carried, the smith's two services and a trade with another player.
import { GUN_PARTS } from './arms.js';

const SLOTS = 12;
const PRESS_GAP_MS = 350; // a double tap must not pass for two decisions
const ARMED_MS = 4000;
const CHANGED_MS = 1200; // accepting is locked this long after the offer changes
const PRICE_NAMES = { ash: 'пепел', hide: 'шкуры', bone: 'кости', brand: 'клеймо' };
const GOODS = [['ash', 'Пепел'], ['hide', 'Шкуры'], ['bone', 'Кости'], ['brand', 'Клеймо']];
const HANDS = [['blade', 'Клинок'], ['gun', 'Ствол']];

function el(tag, className, parent, text) {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  parent?.append(node);
  return node;
}

// Buttons never keep focus: the game ignores keys pressed on a focused button.
function button(className, parent, text, onClick) {
  const node = el('button', className, parent, text);
  node.type = 'button';
  node.tabIndex = -1;
  node.addEventListener('mousedown', (e) => e.preventDefault());
  node.addEventListener('click', onClick);
  return node;
}

// A price is a ready string or an amount of goods, such as { ash: 5 }.
const priceText = (price) => (typeof price === 'string' ? price
  : Object.entries(price ?? {}).map(([key, n]) => `${PRICE_NAMES[key] ?? key} ${n}`).join(', '));
const affordable = (price, goods) => typeof price === 'string' || Object.entries(price ?? {}).every(([key, n]) => (goods?.[key] ?? 0) >= n);
const isGun = (item) => item.type in GUN_PARTS;

export function createBag({ root, portraits, describe, on }) {
  let state = null;
  let shown = ''; // the state last built
  let picked = null; // id of the item on the card
  let graft = null; // { from, to } while a rule is being moved; `to` is null until chosen
  let armed = null; // { key, at } after the first press of an irreversible button
  let armedTimer = 0;
  let offerKey = '';
  let changedAt = -Infinity;

  const panel = el('section', 'bag');
  panel.setAttribute('role', 'dialog');
  const head = el('header', 'bag-head', panel);
  const title = el('h2', '', head);
  const purse = el('dl', 'bag-goods', head);
  button('bag-close', head, '✕', dismiss).setAttribute('aria-label', 'Закрыть');
  const side = el('div', 'bag-side', panel);
  const hands = el('div', 'bag-hands', side);
  const deal = el('div', 'bag-deal', side);
  const grid = el('div', 'bag-grid', side);
  const accept = el('div', 'bag-accept', side);
  const card = el('div', 'bag-card', panel);

  const everything = () => [state.blade, state.gun, ...state.bag, ...(state.trade?.theirs ?? [])].filter(Boolean);
  const find = (id) => everything().find((item) => item.id === id);
  const inHands = (id) => id === state.blade?.id || id === state.gun?.id;
  const isTheirs = (id) => Boolean(state.trade?.theirs.some((item) => item.id === id));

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
    return node;
  }

  function handTile([slot, label]) {
    const item = state[slot];
    if (!item) return;
    const node = tile(item, hands, label);
    const text = describe(item);
    el('b', '', node, text.name);
    // Shown where there is room, to weigh a find against what is held.
    for (const tone of ['stat', 'rule', 'curse']) {
      for (const line of text.lines.filter((l) => l.tone === tone)) el('span', `line ${tone}`, node, line.text);
    }
  }

  // An irreversible button: the first press arms it, a second one after a moment does the deed.
  function twice(parent, className, key, label, warning, deed) {
    const hot = armed?.key === key;
    button(`${className}${hot ? ' armed' : ''}`, parent, hot ? warning : label, () => {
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
  }

  function words(item, parent, tones) {
    for (const line of describe(item).lines) if (!tones || tones.includes(line.tone)) el('p', line.tone, parent, line.text);
  }

  function actions(item, parent) {
    const id = item.id;
    if (state.trade) {
      if (isTheirs(id) || inHands(id)) return;
      const offered = state.trade.mine.includes(id);
      button(offered ? 'act' : 'act main', parent, offered ? 'Забрать' : 'Предложить', () => {
        // Whatever the server says next, nobody has agreed to the new offer yet.
        state.trade.mineOk = state.trade.theirsOk = false;
        on.offer(id);
        build();
      });
    } else if (state.shop === 'smith') {
      const price = state.price ?? {};
      const reforge = button('act main', parent, 'Перековать', () => on.reforge(id));
      el('small', '', reforge, priceText(price.reforge));
      reforge.disabled = !affordable(price.reforge, state.goods);
      const move = button('act', parent, 'Пересадить', () => {
        graft = { from: id, to: null };
        build();
      });
      el('small', '', move, priceText(price.graft));
      move.disabled = !affordable(price.graft, state.goods);
    } else if (!inHands(id)) {
      button('act main', parent, 'Взять в руки', () => on.equip(id));
      twice(parent, 'act', `drop ${id}`, 'Выбросить', 'Точно выбросить', () => on.drop(id));
    }
  }

  function itemCard(item) {
    const scroll = el('div', 'bag-text', card);
    picture(item, scroll, 960);
    const text = describe(item);
    el('h3', '', scroll, text.name);
    el('div', 'kind', scroll, inHands(item.id) ? `${text.kind} · в руке` : isTheirs(item.id) ? `${text.kind} · чужое` : text.kind);
    words(item, scroll);
    const held = state[isGun(item) ? 'gun' : 'blade'];
    if (held && held.id !== item.id) {
      const rival = el('div', 'held-now', scroll);
      el('h4', '', rival, `В руке: ${describe(held).name}`);
      words(held, rival, ['stat', 'rule', 'curse']);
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
      if (!item) return el('p', 'empty', node, 'Выбери оружие в списке');
      picture(item, node, 480);
      el('b', '', node, describe(item).name);
      words(item, node, ['rule']);
    };
    half(from, 'donor', 'Сломается');
    half(to, 'heir', 'Получит правило');
    el('p', 'story', scroll, 'Сломанное оружие не вернуть. Правило приживётся слабее.');
    const row = el('div', 'bag-actions', card);
    if (to) {
      twice(row, 'act main', `graft ${from.id} ${to.id}`, 'Сломать и пересадить', 'Ещё раз: сломать', () => {
        const { from: a, to: b } = graft;
        graft = null;
        picked = b;
        on.graft(a, b);
      });
      button('act', row, 'Поменять местами', () => {
        graft = { from: to.id, to: from.id };
        armed = null;
        build();
      });
    }
    button('act', row, 'Отмена', () => {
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
    column('Отдаёшь', trade.mine.map(find).filter(Boolean), trade.mineOk);
    column(`Отдаёт ${trade.name}`, trade.theirs, trade.theirsOk);

    const fresh = performance.now() - changedAt < CHANGED_MS;
    const yes = button('act main', accept, fresh ? 'Обмен изменился' : trade.mineOk ? 'Ждём ответа' : 'Согласен', () => on.acceptTrade());
    yes.disabled = fresh || trade.mineOk || (!trade.mine.length && !trade.theirs.length);
    button('act', accept, 'Отказаться', dismiss);
  }

  function build() {
    const scrolled = [grid.scrollTop, card.querySelector('.bag-text')?.scrollTop, card.dataset.id];
    if (picked !== null && !find(picked)) picked = null;
    if (graft && !find(graft.from)) graft = null;
    if (graft && graft.to !== null && !find(graft.to)) graft.to = null;
    if (state.shop !== 'smith') graft = null;
    picked ??= (state.bag[0] ?? state.blade)?.id ?? null;

    const { trade } = state;
    panel.classList.toggle('trading', Boolean(trade));
    title.textContent = trade ? 'Обмен' : state.shop === 'smith' ? 'Кузнец' : 'Сумка';
    purse.replaceChildren();
    for (const [key, label] of GOODS) {
      const cell = el('div', '', purse);
      el('dt', '', cell, label);
      el('dd', '', cell, state.goods?.[key] ?? 0);
    }
    hands.replaceChildren();
    HANDS.forEach(handTile);
    deal.replaceChildren();
    accept.replaceChildren();
    deal.hidden = accept.hidden = !trade;
    if (trade) tradeTable();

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
  return api;
}
